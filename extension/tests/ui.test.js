// Test the packaged UI scripts in a clean JS context without a browser or network.
const {test}=require('node:test'),A=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const read=name=>fs.readFileSync(path.resolve(__dirname,'..',name),'utf8');
function setup(){
 const markup=read('index.html');
 const ids={},i18n=[],files=[],grants=[];
 class Element{
  constructor(tag){
   this.tagName=tag;this.children=[];this.textContent='';this.value='';this.selectedIndex=0;this.style={};this.hidden=false;this.dataset={};
  }
  append(...nodes){this.children.push(...nodes)}
  replaceChildren(...nodes){this.children=nodes;this.value=nodes[0]?.value||''}
  setAttribute(k,v){this[k]=v}
  click(){return this.onclick?.()}
  showModal(){} close(){}
 }
 for(const [,name,attrs] of markup.matchAll(/<([a-z]+)([^>]*)>/g)){
   const obj=new Element(name),id=attrs.match(/id="([^"]+)"/)?.[1],key=attrs.match(/data-k="([^"]+)"/)?.[1];
   obj.value=attrs.match(/value="([^"]+)"/)?.[1]||'';obj.hidden=/\bhidden\b/.test(attrs);obj.checked=/\bchecked\b/.test(attrs);
   if(id)ids[id]=obj;if(key){obj.dataset.k=key;i18n.push(obj)}
 }
 ids.mode.value='amazon';
 class FakeURL extends URL{static createObjectURL(blob){files.push(blob);return 'blob:test'}static revokeObjectURL(){}}
 const ctx=vm.createContext({globalThis:null,document:{documentElement:{},createElement:t=>new Element(t),getElementById:k=>ids[k],querySelectorAll:()=>i18n},
  location:{protocol:'chrome-extension:'},chrome:{scripting:{},permissions:{request:async options=>{grants.push(options.origins[0]);return true}}},
  Option:class extends Element{constructor(title,value){super('option');this.value=value;this.textContent=title}},
  URL:FakeURL,URLSearchParams,Blob,AbortController,setTimeout:()=>0,clearTimeout(){},console});
 ctx.globalThis=ctx;
 for(const [,src] of markup.matchAll(/<script src="(.*?)"/g))vm.runInContext(read(src),ctx,{filename:src});
 return {ctx,ids,i18n,grants,files,eval:s=>vm.runInContext(s,ctx)};
}
test('packaged UI opens with English controls, demo and public job run independently',async()=>{
 const u=setup(),q=u.ids;
 A.equal(q.live.hidden,false);A.equal(q.need.checked,true);A.equal(q.market.value,'FR');A.equal(q.category.value,'Garden');
 {
  for(const elem of u.i18n)A.ok(elem.textContent&&elem.textContent!==elem.dataset.k,elem.dataset.k);
 }
 q.demo.click();A.ok(u.eval('isDemo&&rows.length>0'));
 u.eval(`BrowserReader.session=()=>async(kind,url,x)=>{
  if(kind==='index')return {links:[{name:'Jardin',url:'https://www.amazon.fr/gp/bestsellers/lawn-garden/'}]};
  if(kind==='chart')return {items:[{asin:'B000000001',rank:1},{asin:'B000000002',rank:2}],label:'Jardin'};
  if(kind==='seller')return x.sid==='SELLER1'?{}:{email:'team@example.org'};
  return {sold_by:'Shop '+x.rank,seller_id:'SELLER'+x.rank,status:'ok'};
 }`);
 q.target.value='1';await q.run.click();A.equal(q.status.textContent,'Goal reached · 1 / 1');
 A.equal(u.eval('filtered.length'),1);A.equal(u.eval('rows.length'),2);A.equal(q.fill.style.width,'100%');
 q.export.click();const out=await u.files[0].text();
 A.match(out,/SELLER2/);A.doesNotMatch(out,/SELLER1/);A.deepEqual(u.grants,['https://www.amazon.fr/*']);
});
test('optional provider asks for only its own host, reports shortfalls, never puts key in results',async()=>{
 const u=setup(),q=u.ids;
 q.mode.value='keepa';q.mode.onchange();A.equal(q.keybox.hidden,false);
 await q.run.click();A.equal(u.grants.length,0);
 q.key.value='fixture-key';q.target.value='2';
 u.ctx.fetch=async raw=>{
  let url=new URL(raw);let d={'/category':{categories:{123:{catId:123,name:'Jardin'}}},'/bestsellers':{bestSellersList:{domainId:4,categoryId:123,asinList:['B000000001']}},'/product':{products:[{asin:'B000000001',domainId:4,stats:{buyBoxSellerId:'ASAMPLE4'}}]},'/seller':{sellers:{ASAMPLE4:{domainId:4,sellerId:'ASAMPLE4',sellerName:'Test',email:'mail@test.example'}}}};
  return {ok:true,status:200,json:async()=>d[url.pathname]};
 };
 await q.run.click();A.deepEqual(u.grants,['https://api.keepa.com/*']);A.match(q.status.textContent,/1 \/ 2/);A.equal(q.fill.style.width,'50%');
 q.export.click();const csv=await u.files[0].text();A.ok(csv.includes('mail@test.example'));A.ok(!csv.includes(q.key.value));
});
test('historical selection uses separate seller, brand and review fields and does not request host access',async()=>{
 const u=setup(),q=u.ids;await q.history.click();
 A.equal(u.eval('filtered.length'),10);
 A.equal(u.eval('filtered.filter(x=>x.web).length'),6);
 q.reach.selectedIndex=3;q.reach.onchange();A.equal(u.eval('filtered.length'),3);
 q.export.click();const out=await u.files[0].text();
 A.match(out,/salesinternational@superninja.eco/);A.doesNotMatch(out,/office@fortproducts/);
 q.reach.selectedIndex=1;q.reach.onchange();A.equal(u.eval('filtered.length'),1);
 A.equal(u.eval('filtered[0].name'),'SLSK Ventures GmbH (FR)');
 A.equal(u.grants.length,0);A.equal(u.eval('archived'),true)
});
test('explicit web lookup for imported data, single-permission scope, safe status and CSV',async()=>{
 const u=setup(),q=u.ids;
 u.eval("replaceData([{marketplace:'amazon.fr',asin:'B000000001',rank:1,sold_by:'Blue Pot',seller_id:'BLUE01',business_name:'Blue Pot GmbH',vat_number:'DE111111111'}],'CSV')");
 q.tkey.value='fake-token';q.webOn.checked=true;
 u.ctx.fetch=async url=>{A.equal(url,'https://api.tavily.com/search');return {ok:true,status:200,json:async()=>({results:[{url:'https://bluepot.de/contact',raw_content:'Blue Pot GmbH VAT DE111111111 sales@bluepot.de'}]})}};
 await q.enrich.click();
 A.equal(u.eval('filtered[0].webDirect'),true);A.deepEqual(u.grants,['https://api.tavily.com/*']);
 q.export.click();const out=await u.files[0].text();A.match(out,/sales@bluepot.de/);A.doesNotMatch(out,/fake-token/);
});
