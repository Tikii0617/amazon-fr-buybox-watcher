const {test}=require('node:test'),A=require('node:assert/strict'),vm=require('node:vm');
const fn=require('../reader');
const read=(kind,path,selectors={},lists={},extra={})=>{
 const document={title:'Fixture',body:{innerText:'Test'},querySelector:s=>selectors[s]||null,querySelectorAll:s=>lists[s]||[]};
 const reader=vm.runInNewContext('('+fn.toString()+')',{URL,document,location:{href:'https://www.amazon.fr'+path},window:{scrollTo(){}},setTimeout:cb=>cb()});
 return reader(kind,{site:'amazon.fr',remaining:1,sid:'TEST123',asin:'B000000001',...extra});
};
test('read index and extract ranked cards, no wrong chart or variant',async()=>{
 const root='/gp/bestsellers/',sample={href:'https://www.amazon.fr/gp/bestsellers/lawn-garden/ref=abc',innerText:'Jardin'};
 const list=new Proxy({},{get:()=>[sample]});
 const links=await read('index',root,{},list);A.equal(links.links[0].name,'Jardin');
 const card={dataset:{asin:'B000000001'},querySelector:s=>s.includes('zg-bdg')?{innerText:'#1'}:s.includes('/dp/')?{href:'https://www.amazon.fr/dp/B000000001'}:null};
 const cards=new Proxy({},{get:()=>[card]});
 const chart=await read('chart',root+'lawn-garden/',{},cards,{chartPath:'lawn-garden'});A.equal(chart.items[0].rank,1);
 A.equal((await read('chart',root+'other/',{},cards,{chartPath:'lawn-garden'})).error,'redirect');
 const variant=await read('item','/dp/B000000001',{'#ASIN,input[name="ASIN"]':{value:'B000000002'}});
 A.equal(variant.status,'variant');
});
test('seller source remains separate from shipper and bad page or brand alone is not a lead',async()=>{
 const s=new Proxy({},{get:(_,name)=>name==='#sellerProfileTriggerId'?{href:'/sp?seller=TEST123',innerText:'Garden Shop'}:name.includes('#fulfillerInfo')?{innerText:'Amazon'}:null});
 const out=await read('item','/dp/B000000001',s);
 A.equal(out.seller_id,'TEST123');A.equal(out.fulfillment,'FBA');A.equal(out.sold_by,'Garden Shop');
 A.equal((await read('item','/dp/B000000001',{'#bylineInfo':{innerText:'Garden'}})).status,'no_buybox');
 A.equal((await read('seller','/sp?seller=WRONG',{})).error,'redirect');
 A.equal((await read('item','/dp/B000000001',{'#merchant-info':{innerText:'Expédié et vendu par Amazon.fr'}})).fulfillment,'AMZ');
});
test('seller profile parses only labelled data and handles French labels',async()=>{
 const fixture=new Proxy({},{get:(_,name)=>name.includes('#seller-business-info')?{innerText:'not-a-contact@outside.example\nNom commercial : Garden SAS\nAdresse e-mail :\nsales@fixture.example\nTéléphone : +33 1 23 45 67 89'}:null});
 const out=await read('seller','/sp?seller=TEST123',fixture);A.equal(out.business_name,'Garden SAS');A.equal(out.email,'sales@fixture.example');A.equal(out.phone,'+33 1 23 45 67 89');
});
