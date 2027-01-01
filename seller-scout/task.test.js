'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {task,execute}=require('./task');
const base='Find 30 Chinese sellers on Amazon France’s Garden Best Sellers list with public business contacts. Exclude Amazon and duplicate stores.';
const sample='Find 3 sellers with business contacts in Garden on Amazon France';
const no=()=>{throw Error('offline')};
test('scope and count constraints',()=>{
 assert.deepEqual(task(base),{market:'FR',category:'garden',target:30,mode:'business',cn:true,strict:false});
 for(const t of ['France Garden 0','US Germany Tools 3','UK 5','France Tools 5 to 10','France Garden 8 local sellers'])assert.throws(()=>task(t));
});
test('offline sample has three routes, no verified mainland address',async()=>{
 const h=await execute({GOAL:sample},no);assert.equal(h.summary.qualified,3);assert.equal(h.summary.uniqueSellers,10);assert.equal(h.summary.inspected,11);
 assert.equal((await execute({GOAL:base},no)).summary.missing,30);
 assert.equal((await execute({GOAL:'3 sellers on Amazon.fr Garden with seller-only business contacts'},no)).summary.qualified,1);
 assert.equal((await execute({GOAL:'3 sellers with business email in France Garden'},no)).summary.qualified,1);
});
test('no credential, no paid call',async()=>{
 await assert.rejects(execute({GOAL:base,SOURCE:'keepa'},no),/noKey/);
 await assert.rejects(execute({GOAL:base,SOURCE:'keepa',WEB:'true',KEEPA_API_KEY:'DUMMY'},no),/tavily/);
});
const env={GOAL:base.replace('30','1'),SOURCE:'keepa',KEEPA_API_KEY:'dummy-keepa-fixture',TAVILY_API_KEY:'dummy-search-fixture',WEB:'true'};
function mock(opts={}){
 const calls=[];
 const request=async (url,o)=>{
  const u=new URL(url);calls.push(u.pathname);
  if(u.host==='api.tavily.com'){
   const src=opts.unverified?'': 'TVA FR998877665';
   return Response.json({results:[{raw_content:'Example Home SAS\n'+src+'\nsales@samplehome.fr',url:'https://samplehome.fr/contact'}]});
  }
  assert.equal(u.host,'api.keepa.com');
  switch(u.pathname){
   case '/category':return Response.json({categories:{a:{catId:125,name:'Jardin',domainId:4}}});
   case '/bestsellers':return Response.json({bestSellersList:{categoryId:125,domainId:opts.other?3:4,asinList:['B000000001','B000000002','B000000003','B000000004','B000000005']}});
   case '/product':{
    const asin=u.searchParams.get('asin');
    const stats={buyBoxIsAmazon:asin.endsWith('1'),buyBoxIsFBA:true,buyBoxSellerId:asin.endsWith('2')?'TEMPDE1':'TEMPFR1'};
    return Response.json({products:[{asin,domainId:4,stats}]});
   }
   case '/seller':{
    const sellerId=u.searchParams.get('seller');
    return Response.json({sellers:{[sellerId]:{sellerId,domainId:4,sellerName:sellerId,businessName:'Example Home SAS',vatID:'FR998877665',address:[sellerId==='TEMPDE1'?'DE':'CN']}}});
   }
  }throw Error('unexpected');
 };
 return {calls,request};
}
test('skip Amazon and non-CN seller, enrich one seller, stop on goal, no secrets',async()=>{
 const {calls,request}=mock();const r=await execute(env,request);
 assert.equal(r.summary.qualified,1);assert.equal(r.summary.inspected,3);assert.equal(r.summary.amazonRetail,1);
 assert.equal(calls.filter(x=>x==='/search').length,1);assert.match(r.files['qualified.csv'],/sales@samplehome.fr/);
 assert.doesNotMatch(JSON.stringify(r),/dummy-/);
});
test('never count a name-only match; no duplicate web lookups',async()=>{
 const {calls,request}=mock({unverified:true});const r=await execute(env,request);
 assert.equal(r.summary.qualified,0);assert.equal(r.summary.inspected,5);assert.equal(r.summary.uniqueSellers,2);assert.equal(calls.filter(x=>x==='/search').length,1);
});
test('mismatched source IDs stop collection without historical fallback',async()=>{
 const r=await execute(env,mock({other:true}).request);assert.equal(r.summary.stop,'inconsistent');assert.equal(r.summary.qualified,0);
});
test('English market names, domains, word counts and B2B do not conflict',()=>{
 for(const [goal,site,n] of [
  ['Show us 5 sellers in Garden on Amazon.it with B2B contacts','IT',5],
  ['Find twenty-five sellers in Home & Kitchen on Amazon Spain','ES',25],
  ['Germany DIY & Tools 15 sellers with direct email addresses','DE',15],
  ['Amazon.co.uk Home & Kitchen 12 sellers','UK',12],
  ['US Garden 4 sellers','US',4],
  ['Get 6 third-party sellers with public contacts in Garden on Amazon.fr','FR',6]]){
   const q=task(goal);assert.equal(q.market,site);assert.equal(q.target,n);
 }
 assert.equal(task('France Garden 3 sellers with B2B contacts').mode,'business');
});
