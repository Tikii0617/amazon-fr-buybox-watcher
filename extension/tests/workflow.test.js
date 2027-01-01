const {test}=require('node:test'),A=require('node:assert/strict');
const C=require('../core'),D=require('../discover'),R=require('../agent'),K=require('../keepa');
const asin=n=>'B'+String(n).padStart(9,'0'),root='https://www.amazon.fr/gp/bestsellers/';
const fr={market:'FR',category:'Garden',target:2,key:'TEST_KEY_NOT_REAL',limit:10};
const seller=n=>'A0000000'+n;
const response=(data,status=200)=>({status,ok:status===200,json:async()=>data});
function source(adjust=()=>{}){
 let calls=[];
 const fetch=async (url,opts)=>{
  let u=new URL(url),par=Object.fromEntries(u.searchParams);
  calls.push([u.pathname,par]);
  A.equal(u.origin,'https://api.keepa.com');A.equal(opts.credentials,'omit');A.equal(par.domain,'4');
  const data={tokensConsumed:1,tokensLeft:300};
  if(u.pathname==='/category'||u.pathname==='/search')data.categories={101:{catId:101,domainId:4,name:u.pathname==='/category'?'Jardin':'Serres',parent:u.pathname==='/category'?0:1}};
  if(u.pathname==='/bestsellers'){
   data.tokensConsumed=50;
   data.bestSellersList={categoryId:101,domainId:4,lastUpdate:7654321,asinList:[1,2,3,4,5,6,7,8].map(asin)};
  }
  if(u.pathname==='/product'){
   const n=+par.asin.slice(1);
   A.equal(par.buybox,'1');A.equal(par.stats,'30');A.equal(par.history,'0');
   data.tokensConsumed=3;
   data.products=[{asin:par.asin,domainId:4,title:'Fixture',stats:{buyBoxIsAmazon:n===1,buyBoxSellerId:n===2?'-1':seller(n===5?4:n),buyBoxIsFBA:true,lastBuyBoxUpdate:7654311}}]
  }
  if(u.pathname==='/seller'){
   let id=par.seller;
   data.sellers={[id]:{sellerId:id,domainId:4,sellerName:'Shop '+id,businessName:'Test',lastUpdate:7654200,address:['Somewhere','DE'],
    email:id===seller(4)?'sales@test.example':id===seller(3)?'no-reply@test.example':'',phoneNumber:id===seller(6)?'+33 1 23 45 67 89':''}};
  }
  return adjust(u.pathname,data,par)||response(data);
 };
 return {fetch,calls};
}
test('six regions and localized aliases, no other host or partial-name guess',async()=>{
 for(const [market,name] of Object.entries({FR:'Jardin',IT:'Giardino e giardinaggio',ES:'Jardín',DE:'Garten',US:'Patio, Lawn & Garden',UK:'Garden & Outdoors'})){
 const cfg=D.config(market,'Garden'),url=cfg.root+'lawn-garden/ref=zg_bs_nav_1';
 const found=await D.resolve(cfg,async()=>({links:[{name,url},{name,url:'https://example.org/gp/bestsellers/'},{name:name+' Design',url:cfg.root+'other/'},{name,url:C.home(cfg.site)+'/Best-Sellers/zgbs/lawn-garden/'}]}));
 A.equal(found.id,'lawn-garden');
 }
 A.throws(()=>D.config('JP','Garden'),/badCategory/);
 A.throws(()=>D.choose(D.config('FR','garden'),[{name:'Jardinage',id:1}]),/badCategory/);
 A.throws(()=>D.choose(D.config('FR','Serres'),[{name:'Serres',id:1},{name:'Serres',id:9}]),/ambiguous/);
});
test('automatic site path, two pages, one no-contact seller, no repeats',async()=>{
 let calls=[];
 const out=await R.discover({...fr,contactOnly:true},async(k,u,x)=>{
  calls.push(k);
  if(k==='index')return {links:[{name:'Jardin',url:root+'lawn-garden/'}]};
  if(k==='chart')return {label:'Jardin',items:(u.includes('?pg=2')?[2,3,4]:[1,2]).map(rank=>({asin:asin(rank),rank})),next:root+'lawn-garden/?pg=2'};
  if(k==='item')return {seller_id:seller(x.rank),sold_by:'Example'};
  return x.sid===seller(1)?{}:{email:'seller@test.example'};
 });
 A.equal(out.reason,'met');A.equal(out.rows.length,3);A.equal(out.profiles,3);A.equal(calls[0],'index');A.equal(calls.filter(x=>x==='chart').length,2);
});
test('a denied site is not retried or sent to another source',async()=>{
 let n=0;await A.rejects(R.discover(fr,async()=>{n++;return {error:'challenge'}}),/challenge/);A.equal(n,1)
});
test('API pipeline keeps ranks, caches stores, skips retail, counts unique contactable IDs and exports provenance',async()=>{
 const f=source(),out=await K.run(fr,undefined,f.fetch);
 A.deepEqual([out.reason,out.count,out.rows.length,out.profiles,out.spent],['met',2,6,3,72]);
 const compiled=C.compile(out.rows),contact=compiled.leads.filter(l=>l.direct);
 A.equal(compiled.retail.length,1);A.equal(compiled.blocked.length,1);A.equal(contact[0].items.length,2);A.equal(contact[0].country,'DE');
 A.equal(contact[0].best,4);A.equal(contact[0].fulfillment,'FBA');
 const csv=C.exportLeads(contact);A.ok(csv.includes('Keepa'));A.ok(csv.includes('buy_box_asof_by_asin'));A.ok(!csv.includes(fr.key));A.ok(!JSON.stringify(out).includes(fr.key))
});
test('non-root exact lookup uses sub-category rank, stops on excluded seller and reports shortfall',async()=>{
 const f=source(),out=await K.run({...fr,category:'Serres',skip:seller(4),limit:6},undefined,f.fetch);
 A.equal(f.calls[0][0],'/search');A.equal(f.calls[1][1].sublist,'1');A.equal(out.count,1);A.equal(out.reason,'cap')
});
test('ambiguous category, foreign rank, seller ID mismatch, and unavailable buy box do not become leads',async()=>{
 for(const [reason,edit] of [['ambiguous',(k,d)=>{if(d.categories)d.categories[2]={name:'Jardin',catId:2}}],['inconsistent',(k,d)=>{if(d.bestSellersList)d.bestSellersList.domainId=1}],['end',(k,d,p)=>{if(d.sellers)d.sellers[p.seller].sellerId='OTHER'}],['end',(k,d)=>{if(d.products)d.products[0].stats.buyBoxIsUnqualified=true}]]){
 const out=await K.run(fr,undefined,source(edit).fetch);A.equal(out.reason,reason);A.equal(out.count,0);
 }
});
test('API validation, cancellation, bounded error transfer and partial recovery',async()=>{
 await A.rejects(K.run({...fr,key:''}),/noKey/);
 const a=await K.run(fr,undefined,async()=>response({},402));A.equal(a.reason,'noKey');
 const b=await K.run(fr,undefined,async()=>{throw Error(fr.key)});A.equal(b.reason,'apiUnavailable');A.ok(!JSON.stringify(b).includes(fr.key));
 const c=await K.run(fr,undefined,source((k,d,p)=>{if(p.asin===asin(6))return response({},500)}).fetch);
 A.equal(c.count,1);A.equal(c.rows.length,5);
 const ctl=new AbortController();ctl.abort();
 const r=await K.run({...fr,signal:ctl.signal},undefined,source().fetch);A.equal(r.reason,'stopped');
});
test('CLI output files do not include the key or delivery duplicates',async()=>{
 const fs=require('fs'),os=require('os'),path=require('path');
 const cwd=process.cwd(),dir=fs.mkdtempSync(path.join(os.tmpdir(),'scout-check-'));
 try{
 process.chdir(dir);const job=await require('../run')(['FR','Garden','2'],{KEEPA_API_KEY:fr.key},source().fetch);
 A.equal(job.summary.delivered,2);
 const s=fs.readFileSync(path.join(job.dir,'sellers.csv'),'utf8');
 A.equal(s.split('\r\n').length,3);A.ok(!s.includes(fr.key));A.equal(fs.readdirSync(job.dir).length,3);
 }finally{process.chdir(cwd);fs.rmSync(dir,{recursive:true,force:true})}
});
