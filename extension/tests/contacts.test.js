const {test}=require('node:test'),A=require('node:assert/strict');
const C=require('../core'),W=require('../contacts'),D=require('../directory'),R=require('../agent'),K=require('../keepa');
const base={marketplace:'amazon.fr',asin:'B000000001',rank:1,seller_id:'ATEMP12345',sold_by:'Cobalt Plants FR',business_name:'Cobalt Plants GmbH',vat_number:'DE221100331',reg_number:'HRB 101555',status:'ok'};
const seller=C.compile([base]).leads[0];
const web=(body,url='https://cobalt-plants.de/contact')=>({url,raw_content:body});
const hit=web('Cobalt Plants GmbH\nVAT: DE 221 100 331\ncontact@cobalt-plants.de sales@cobalt-plants.de');
const accept=data=>({ok:true,status:200,json:async()=>({results:data})});
test('prioritize commercial addresses published alongside verified company data, retain time and URL',()=>{
 const x=W.assess(seller,[hit]);A.equal(x.role,'business');A.equal(x.email,'sales@cobalt-plants.de');A.equal(x.basis,'vatMatch');A.ok(x.asof);
 const y=W.assess(seller,[web('Cobalt Plants GmbH\nHRB 101555\ninfo@cobalt-plants.de')]);A.equal(y.basis,'regMatch');A.equal(y.role,'general');
});
test('company proof and commercial address may be split across two pages of the same host',()=>{
 const r=W.assess(seller,[web('Cobalt Plants GmbH\nUSt-ID: DE221100331','https://www.cobalt-plants.de/impressum'),web('sales@cobalt-plants.de')]);
 A.equal(r.state,'matched');A.match(r.proofUrl,/impressum/);A.match(r.url,/contact/);
});
test('ignore snippets and contacts on look-alike domains, privacy and customer support do not become sales',()=>{
 const s=W.assess(seller,[{url:hit.url,content:hit.raw_content}]);A.equal(s.state,'missing');
 const r=W.assess(seller,[web('Cobalt Plants GmbH\nVAT DE221100331\nsales@cobalt-plants.de.fake.com privacy@cobalt-plants.de admin@cobalt-plants.de GPSR_support@cobalt-plants.de support@cobalt-plants.de')]);
 A.equal(r.role,'support');A.equal(r.email,'support@cobalt-plants.de');
 A.ok(!C.compile([{...base,contactRecord:r}]).leads[0].direct);
});
test('one exact marketplace and seller URL required, a partial ID or a different site cannot pass',()=>{
 const via=url=>W.assess(seller,[web('Cobalt Plants FR [store]('+url+') sales@cobalt-plants.de')]);
 A.equal(via('https://www.amazon.fr/sp?seller=ATEMP12345').basis,'sellerMatch');
 A.equal(via('https://www.amazon.fr/sp?seller=ATEMP123456').state,'candidate');
 A.equal(via('https://www.amazon.de/s?merchant=ATEMP12345').state,'candidate');
 A.equal(via('https://amazon.fr.example.com/s?merchant=ATEMP12345').state,'candidate');
});
test('name-only, conflicting domains, missing or different organization never create an extra direct lead',()=>{
 const a=W.assess(seller,[web('Cobalt Plants GmbH\nVAT DE221100332\ninfo@cobalt-plants.de')]);
 A.equal(a.state,'candidate');A.equal(C.compile([{...base,contactRecord:a}]).leads[0].direct,false);
 const b=W.assess(seller,[hit,web('Cobalt Plants GmbH\nVAT DE221100331\nsales@cobaltplants.com','https://cobaltplants.com/contact')]);
 A.equal(b.state,'conflict');A.ok(!b.email);
 A.equal(W.assess(seller,[web('Other GmbH\nVAT DE221100331\nsales@cobalt-plants.de')]).state,'missing');
});
test('contacts use public HTTPS sources only, no credentials, marketplaces or directories',()=>{
 for(const u of ['https://user:pass@shop.fr/','http://shop.fr','https://127.0.0.1','https://t.local','https://www.amazon.fr/','https://sellerratings.com/amazon/','file:///etc/hosts','https://linkedin.com/company/','https://user.example.com/contact','https://127.0.0.1.nip.io/'])A.equal(W.safePage(u),null,u);
});
test('one query per unique shop, consent and limit, omit other fields including ID, email and VAT',async()=>{
 let n=0;
 const row={...base},rows=[row,{...base,asin:'B000000002'},{...base,asin:'B000000003',seller_id:'ATT2'},{...base,asin:'B000000004',seller_id:'ATT3'}];
 const service=W.create({key:'mock-token',budget:1,request:async(url,options)=>{
  n++;A.equal(url,'https://api.tavily.com/search');A.equal(options.headers.Authorization,'Bearer mock-token');A.equal(options.redirect,'error');
  A.doesNotMatch(options.body,/ATEMP12345|DE221100331|HRB|B000000001|mock-token/);return accept([hit])
 }});
 await service.apply(rows,'ATT3');await service.apply(rows,'ATT3');
 A.equal(n,1);A.equal(service.stats().warning,'budget');A.equal(rows[1].contactRecord.email,'sales@cobalt-plants.de');
 A.equal(rows[2].contactRecord.state,'budget');A.ok(!rows[3].contactRecord);
 const data=C.compile(rows,'ATT3');A.equal(data.leads.filter(x=>x.direct).length,1);A.equal(data.leads[0].email,'');
 const csv=C.exportLeads(data.leads);A.match(csv,/sales@cobalt-plants.de/);A.doesNotMatch(csv,/mock-token/);
});
test('unconfigured provider, excluded sellers, marketplace contacts, no contact search without permission',async()=>{
 let n=0;const request=async()=>{n++;return accept([])};
 await W.create({request}).apply([{...base}]);
 await W.create({key:'x',request}).apply([{...base,email:'already@cobalt-plants.de'}]);
 await W.create({key:'x',request}).apply([{...base}],'ATEMP12345');
 await W.create({key:'x',request}).apply([{...base,sold_by:'Amazon.fr'}]);A.equal(n,0);
});
test('quota error halts external requests only, no leaked response or secrets',async()=>{
 const service=W.create({key:'secret',request:async()=>({ok:false,status:429})});
 const rows=[{...base},{...base,asin:'B000000005',seller_id:'ATT2'}];
 await service.apply(rows);A.equal(service.stats().searches,1);A.equal(rows[1].contactRecord.state,'searchLimit');A.doesNotMatch(JSON.stringify(rows),/secret/);
});
test('goal loop checks web result before moving to next ASIN in page mode',async()=>{
 const enrich=W.create({key:'mock',request:async()=>accept([hit])});
 const result=await R.run({url:'https://www.amazon.fr/gp/bestsellers/lawn-garden/',target:1,limit:2,contactOnly:true,enrich},async kind=>
  kind==='chart'?{items:[{asin:base.asin,rank:1},{asin:'B000000002',rank:2}]}:kind==='item'?{seller_id:base.seller_id,sold_by:base.sold_by,status:'ok'}:{business_name:base.business_name,vat_number:base.vat_number});
 A.equal(result.reason,'met');A.equal(result.rows.length,1);
});
test('Keepa mode also enriches before counting',async()=>{
 const enrich=W.create({key:'mock',request:async()=>accept([hit])});
 const d={'/category':{categories:{1:{name:'Jardin',catId:1}}},'/bestsellers':{bestSellersList:{categoryId:1,domainId:4,asinList:[base.asin]}},'/product':{products:[{asin:base.asin,domainId:4,stats:{buyBoxSellerId:base.seller_id}}]},'/seller':{sellers:{[base.seller_id]:{sellerId:base.seller_id,domainId:4,sellerName:base.sold_by,businessName:base.business_name,vatID:base.vat_number}}}};
 const result=await K.run({key:'k',market:'FR',category:'Jardin',target:1,enrich},undefined,async url=>({ok:true,status:200,json:async()=>d[new URL(url).pathname]}));
 A.equal(result.reason,'met');A.equal(result.count,1);
});
test('historical replay is scoped to seller ID + site + name + matching ASIN; brand channels stay separate',async()=>{
 const rows=D.flatMap(s=>s.items.map(i=>({marketplace:s.site,seller_id:s.sid,sold_by:s.name,asin:i.asin,rank:i.rank})));
 await W.create().apply(rows);
 const leads=C.compile(rows).leads;
 A.equal(rows.length,11);A.equal(leads.length,10);A.equal(leads.filter(x=>x.web).length,6);A.equal(leads.filter(x=>x.route).length,3);
 A.equal(leads.filter(x=>x.direct).length,1);
 for(const v of [{site:'amazon.co.uk'},{sid:'OTHER'},{name:'Test'},{items:[{asin:'B000000001'}]}])A.ok(!W.local({...leads[0],...v}));
});
test('German VAT spelling on a legal notice, generic privacy and compliance addresses excluded',()=>{
 const z=W.assess(seller,[web('Cobalt Plants GmbH · Umsatzsteuer-Identifikationsnummer(n): DE221100331 sales-privacy@cobalt-plants.de info@cobalt-plants.de')]);
 A.equal(z.basis,'vatMatch');A.equal(z.email,'info@cobalt-plants.de');
});
test('no-key import command works with previous rank and seller columns and separates review channel',async()=>{
 const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
 const cwd=process.cwd(),temp=fs.mkdtempSync(path.join(os.tmpdir(),'scout-import-'));
 try{
 process.chdir(temp);
 const header=['marketplace','asin','sold_by','seller_id','rank'];
 fs.writeFileSync('in.csv',C.csv([header,...D.flatMap(d=>d.items.map(p=>[d.site,p.asin,d.name,d.sid,p.rank]))]));
 const job=await require('../run')(['--enrich','in.csv'],{},async()=>{throw Error('unexpected request')});
 A.equal(job.summary.allSellers,10);A.equal(job.summary.businessRoutes,3);A.equal(job.summary.web.searches,0);
 const lines=fs.readFileSync(path.join(job.dir,'sellers.csv'),'utf8').split('\r\n');A.equal(lines.length,11);
 A.ok(lines.some(x=>x.includes('salesinternational@superninja.eco')&&x.includes('brandRef')));
 }finally{process.chdir(cwd);fs.rmSync(temp,{recursive:true,force:true})}
});
