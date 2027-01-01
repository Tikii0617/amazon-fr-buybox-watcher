// Daily ranking snapshots are keyed by the publisher's date in each marketplace.
export const sources = {
 FR:['fr','amazon.fr','Europe/Paris','3557027031-jardin','590748031-bricolage','57004031-cuisine-et-maison'],
 DE:['de','amazon.de','Europe/Berlin','10925031-garten','80084031-baumarkt','3167641-kuche-haushalt-wohnen'],
 ES:['es','amazon.es','Europe/Madrid','1571259031-jardin','2454133031-bricolaje-y-herramientas','599391031-hogar-y-cocina'],
 IT:['it','amazon.it','Europe/Rome','635016031-giardino-e-giardinaggio','2454160031-fai-da-te','524015031-casa-e-cucina'],
 UK:['gb','amazon.co.uk','Europe/London','11052671-garden','79903031-diy-tools','11052681-home-kitchen'],
 US:['us','amazon.com','America/Los_Angeles','2972638011-patio-lawn-garden','228013-tools-home-improvement','1055398-home-kitchen']
};
export const categories=['garden','diy','home'];
export function source(m,c) {
 if(!Object.hasOwn(sources,m)||!categories.includes(c)) throw Error('Unsupported marketplace or category.');
 const [country,site,timeZone,...slugs]=sources[m];
 const url='https://plainselling.com/categories/'+country+'/'+slugs[categories.indexOf(c)];
 return {country,site,timeZone,url};
}

export function dateValid(s) {
 return typeof s==='string' && /^20\d\d-\d\d-\d\d$/.test(s) && Number.isFinite(Date.parse(s)) && new Date(s).toISOString().slice(0,10)===s;
}
export function localDay(instant,market) {
 return new Intl.DateTimeFormat('sv-SE',{timeZone:sources[market][2],dateStyle:'short'}).format(new Date(instant));
}
export function validate(raw,market,category,now=new Date()) {
 const {url}=source(market,category);
 const {day,items}=raw;
 if(raw.url!==url||!dateValid(day)||day>localDay(now,market)||!Array.isArray(items)||items.length!==50)
  throw Error('The source, ranking date or chart length could not be verified.');
 const unique=new Set();
 const sorted=items.slice().sort((a,b)=>a.rank-b.rank).map(({rank,asin,title},index)=>{
  if(rank!==index+1||typeof asin!=='string'||!/^[A-Z0-9]{10}$/.test(asin)||unique.has(asin)||typeof title!=='string'||!title.trim()||title.length>500)
   throw Error('Expected 50 unique products with consecutive ranks.');
  unique.add(asin);
  return {rank,asin,title:title.replace(/[\u0000-\u001f\s]+/gu,' ').trim()};
 });
 return {market,category,day,url,items:sorted};
}
export function parsePage(html,m,c,now=new Date()) {
 const {country,url}=source(m,c);
 const root='https://plainselling.com/products/'+country.toUpperCase()+'/';
 for(const match of html.matchAll(/<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)){
  let graph;
  try{graph=JSON.parse(match[1])['@graph']}catch{continue}
  if(!Array.isArray(graph))continue;
  const page=graph.find(x=>x['@type']==='WebPage' && x['@id']===url);
  const chart=graph.find(x=>x['@type']==='ItemList' && x.numberOfItems===50);
  if(!page||!chart) continue;
  const items=chart.itemListElement.map(x=>({rank:x.position,title:x.name,asin:x.url?.startsWith(root)?x.url.slice(root.length):''}));
  return validate({day:page.dateModified,url,items},m,c,now);
 }
 throw Error('No dated Top 50 was found on the source page.');
}
export async function fetchChart(m,c,request=fetch){
 const res=await request(source(m,c).url,{redirect:'error',headers:{Accept:'text/html','Cache-Control':'no-cache'},signal:AbortSignal.timeout(20000)});
 if(!res.ok)throw Error('Ranking source returned HTTP '+res.status);
 const text=await res.text();
 if(text.length>3000000)throw Error('Unexpected response size.');
 return parsePage(text,m,c);
}

// Match a real offer only on the local day of observation and in the same market.
export function withOffers(snapshots,rows){
 const byKey=new Map();
 for(const r of rows){
  const pair=Object.entries(sources).find(([,v])=>v[1]===r.marketplace);
  if(!pair||!r.asin||!r.offer_asof||!/(Z|[+-]\d\d:\d\d)$/.test(r.offer_asof)||!Number.isFinite(Date.parse(r.offer_asof)))continue;
  if(!/^[A-Z0-9]{3,30}$/.test(r.seller_id||'')&&!(r.sold_by==='Amazon'&&r.fulfillment==='AMZ')) continue;
  const key=[pair[0],localDay(r.offer_asof,pair[0]),r.asin].join('/');
  const last=byKey.get(key);
  if(!last||Date.parse(last.offer_asof)<Date.parse(r.offer_asof))byKey.set(key,r);
 }
 return snapshots.map(s=>({...s,items:s.items.map(item=>{
  const r=byKey.get([s.market,s.day,item.asin].join('/'));
  return r?{...item,sold_by:r.sold_by||'',seller_id:r.seller_id||'',offer_asof:r.offer_asof,fulfillment:r.fulfillment||'',provider:r.provider||''}:item;
 })}));
}
export function compare(current,base){
 if(base&&(base.market!==current.market||base.category!==current.category||base.day>=current.day))
  throw Error('Comparison requires an earlier chart in the same market and category.');
 const old=new Map(base?.items.map(x=>[x.asin,x.rank]));
 const rows=current.items.map(x=>{
  const previous=old.get(x.asin)??null;
  old.delete(x.asin);
  const change=previous==null?null:previous-x.rank;
  const status=!base?'baseline':previous==null?'entered':change>0?'up':change<0?'down':'same';
  return {...x,previous,change,status};
 });
 const exits=(base?.items||[]).filter(x=>old.has(x.asin)).map(x=>({asin:x.asin,title:x.title,previous:x.rank,rank:null,change:null,status:'exited'}));
 return {rows,exits};
}
const cell=x=>typeof x==='number'?String(x):'"'+String(x??'').replace(/^[\s]*[=+@-]/,"'$&").replaceAll('"','""')+'"';
/** @param {any[]} snapshots @param {any} [base] @param {boolean} [includeExits] */
export function exportCSV(snapshots,base=undefined,includeExits=false) {
 const rows=[['marketplace','category','ranking_date','rank','asin','title','compared_to','days_between','previous_rank','rank_change','status','sold_by','seller_id','fulfillment','offer_asof','offer_source','product_url','chart_url','saved_at_utc']];
 for(const s of snapshots){
  const {rows:products,exits}=compare(s,base);
  const {site}=source(s.market,s.category);
  for(const r of includeExits?products.concat(exits):products) rows.push([site,s.category,s.day,r.rank,r.asin,r.title,base?.day,base?(Date.parse(s.day)-Date.parse(base.day))/86400000:null,r.previous,r.change,r.status,r.sold_by,r.seller_id,r.fulfillment,r.offer_asof,r.provider,'https://www.'+site+'/dp/'+r.asin,s.url,s.observed]);
  base=s;
 }
 return '\ufeff'+rows.map(r=>r.map(cell).join(',')).join('\r\n')+'\r\n';
}
