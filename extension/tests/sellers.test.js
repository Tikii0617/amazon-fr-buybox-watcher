const {test}=require('node:test'),A=require('node:assert/strict'),C=require('../core'),R=require('../agent');
const url='https://www.amazon.fr/gp/bestsellers/garden/';
const asin=n=>'B'+String(n).padStart(9,'0');
const one={marketplace:'amazon.fr',asin:asin(1),seller_id:'ABC123',sold_by:'Shop',fulfillment:'FBA',shipped_by:'Amazon.fr',rank:6,status:'ok'};
test('original csv columns + BOM + quotes with embedded commas and newline',()=>{
 const rows=C.readCSV('\uFEFFrun_started_at,asin,rank,sold_by,seller_id,title\n2026-10-02,B000000001,4,"A, B",AC12,"Deux\npots"');
 A.equal(C.compile(rows).leads[0].name,'A, B');A.equal(rows[0].title,'Deux\npots')
});
test('retain marketplace FBA and remove fulfillment-independent direct retail',()=>{
 const r=C.compile([one,{...one,asin:asin(2),sold_by:'Amazon.fr'},{...one,asin:asin(3),fulfillment:'AMZ'}]);
 A.deepEqual([r.leads.length,r.retail.length],[1,2])
});
test('unique ASIN per seller, rank, profile enrichment',()=>{
 const s=C.compile([one,{...one,email:'hello@a.example'},{...one,asin:asin(3),rank:2}]).leads[0];
 A.equal(s.best,2);A.equal(s.items.length,2);A.equal(s.email,'hello@a.example');
});
test('seller name is not an identity',()=>{
 const r=C.compile([one,{...one,asin:asin(2),seller_id:'ZZZ'},{...one,marketplace:'amazon.it'}]);
 A.equal(r.leads.length,3)
});
test('deduce id only from a matching amazon url',()=>{
 const r=C.compile([{...one,seller_id:'',seller_url:'https://www.amazon.fr/sp?seller=AFR3'}]);
 A.equal(r.leads[0].sid,'AFR3');
 A.equal(C.compile([{...one,seller_id:'',seller_url:'https://shop.example/?seller=BAD'}]).blocked.length,1)
});
test('unresolved, failed, conflicting IDs and conflicting ownership flagged',()=>{
 const r=C.compile([{...one,status:'blocked'},{...one,seller_id:''},{...one,seller_url:'https://www.amazon.fr/sp?seller=ZZZ'}]);
 A.equal(r.blocked.length,3);
 A.equal(C.compile([one,{...one,seller_id:'ZZZ'}]).blocked.length,2)
});
test('ambiguous contact ignored, no outreach address invented',()=>{
 A.equal(C.compile([one]).leads[0].email,'');
 A.equal(C.compile([{...one,email:'a@a.example'},{...one,email:'b@a.example'}]).leads.length,0);
});
test('exclude exact names and exact IDs; no substring matches',()=>{
 A.equal(C.compile([one],'other,abc123').excluded.length,1);
 A.equal(C.compile([one],'shop').excluded.length,1);
 A.equal(C.compile([one],'sho').leads.length,1)
});
test('only HTTPS chart URLs; remove tracking',()=>{
 A.equal(C.chart(url+'?tag=123&pg=2').url,url+'?pg=2');
 for(const u of ['http://www.amazon.fr/gp/bestsellers','https://amazon.fr.fake.org/gp/bestsellers','https://amazon.fr/dp/B000000001','https://evil@amazon.fr/zgbs'])A.equal(C.chart(u),null);
 A.ok(C.chart('https://www.amazon.co.uk/Best-Sellers-DIY/zgbs/diy/'))
});
test('safe spreadsheet columns with seller and product trails',()=>{
 const csv=C.exportLeads(C.compile([{...one,sold_by:'=Q()',title:'"lamp"'}]).leads);
 A.ok(csv.includes("'=Q()"));A.ok(csv.includes('/sp?seller=ABC123'));A.ok(csv.includes('/dp/'+one.asin));A.ok(csv.includes('""lamp""'));
});
function fake(){
 const history=[];
 async function read(k,u,c){
   history.push(k);
   if(k==='chart')return {items:[1,2,3,4,5].map(i=>({asin:asin(i),rank:i})),label:'Garden'};
   if(k==='seller')return c.sid==='XYZ'?{email:'sales@xyz.example',profile_status:'read'}:{profile_status:'not_visible'};
   if(c.rank===1)return {sold_by:'Amazon.fr'};
   if(c.rank===4)return {sold_by:'New',seller_id:'XYZ',status:'ok'};
   return {sold_by:'Shop',seller_id:'ABC',status:'ok'};
 }
 return {read,history}
}
test('reads additional products to reach unique seller goal and avoids duplicate profile calls',async()=>{
 const f=fake(),out=await R.run({url,target:2,limit:5},f.read);
 A.deepEqual([out.rows.length,out.count,out.reason,out.profiles],[4,2,'met',2]);
 A.equal(f.history.filter(x=>x==='seller').length,2)
});
test('goal can require contact information',async()=>{
 const out=await R.run({url,target:1,limit:5,contactOnly:true},fake().read);
 A.equal(out.rows.length,4);A.equal(out.count,1)
});
test('respects product cap and skip list before enrichment',async()=>{
 const out=await R.run({url,target:2,limit:3,skip:'ABC'},fake().read);
 A.equal(out.profiles,0);A.equal(out.reason,'cap');A.equal(out.rows.length,3)
});
test('challenge never triggers retries or invented contacts',async()=>{
 const f=fake();let attempts=0;
 const out=await R.run({url,target:2,limit:5},async(k,...args)=>{if(k==='seller'){attempts++;return {error:'challenge'}}return f.read(k,...args)});
 A.equal(out.reason,'challenge');A.equal(attempts,1);A.equal(out.rows.length,2);A.equal(out.rows[1].profile_status,'pending')
});
test('stop before navigating',async()=>{
 const f=fake();const out=await R.run({url,target:1,limit:5},f.read,()=>{},()=>true);
 A.equal(out.reason,'stopped');A.equal(f.history.length,0)
});
test('ignore sales region for seller registration and reject placeholder IDs',()=>{
 A.equal(C.compile([{...one,country:'FR'}]).leads[0].country,'');
 A.equal(C.compile([{...one,seller_id:'UNKNOWN'}]).blocked.length,1);
 A.equal(C.compile([{...one,sold_by:'Amazon EU S.à r.l.'}]).retail.length,1)
});
test('keeps the chart as evidence without referral or session arguments',()=>{
 const csv=C.exportLeads(C.compile([{...one,chart_url:url+'?session=ignore'}]).leads);
 A.ok(csv.includes(url));A.ok(!csv.includes('session=ignore'));
});
test('never follows a page link to another market',async()=>{
 const out=await R.run({url,target:5,limit:6},async(k,u)=>{
   A.ok(u.startsWith('https://www.amazon.fr/'));
   return k==='chart'?{items:[{asin:one.asin,rank:1}],next:'https://www.amazon.de/gp/bestsellers/home/'}:{sold_by:'Amazon.fr'}
 });
 A.equal(out.rows.length,1);A.equal(out.reason,'end');
});
