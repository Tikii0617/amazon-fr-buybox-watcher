import test from 'node:test';
import assert from 'node:assert/strict';
import {source,localDay,validate,parsePage,compare,exportCSV,withOffers} from './daily.mjs';
const now=new Date('2026-04-10T12:00:00Z');
const {url}=source('FR','garden');
const seed={url,day:'2026-04-01',items:Array.from({length:50},(_,i)=>({rank:i+1,asin:'B'+String(100000000+i),title:'Test '+i}))};
const snap=validate(seed,'FR','garden',now);
test('reject incomplete, duplicate, wrong category and future charts',()=>{
 for(const raw of [{day:'2026-04-11'},{day:'2026-02-29'},{url:url+'x'},{items:seed.items.slice(1)},{items:[seed.items[0],...seed.items.slice(0,49)]},{items:seed.items.map(x=>({...x,asin:'B100000000'}))}])
  assert.throws(()=>validate({...seed,...raw},'FR','garden',now));
 assert.equal(localDay('2026-03-30T22:15:00Z','FR'),'2026-03-31');
 assert.equal(localDay('2026-03-30T22:15:00Z','US'),'2026-03-30');
});
test('read a date and all 50 ranks from matching source metadata',()=>{
 const graph=[{'@type':'WebPage','@id':url,dateModified:seed.day},{'@type':'ItemList',numberOfItems:50,itemListElement:seed.items.map(x=>({position:x.rank,name:x.title,url:'https://plainselling.com/products/FR/'+x.asin}))}];
 const html='<script type="application/ld+json">'+JSON.stringify({'@graph':graph})+'</script>';
 assert.deepEqual(parsePage(html,'FR','garden',now),snap);
 assert.throws(()=>parsePage(html.replace('products/FR','products/DE'),'FR','garden',now));
});
test('compare by ASIN across gaps and export real observations only',()=>{
 const later=structuredClone(snap);later.day='2026-04-04';
 later.items[0].asin='B999999999';later.items[0].title='=CMD';
 [later.items[1].asin,later.items[2].asin]=[later.items[2].asin,later.items[1].asin];
 const {rows,exits}=compare(later,snap);
 assert.equal(rows[0].status,'entered');assert.equal(exits.length,1);
 assert.equal(rows[1].change,1);assert.equal(rows[2].change,-1);
 assert.equal(compare(snap).rows[0].status,'baseline');
 assert.throws(()=>compare(snap,later));
 const csv=exportCSV([snap,later]);assert.equal(csv.trim().split('\n').length,101);
 assert.ok(csv.includes("'=CMD"));assert.ok(csv.includes('"2026-04-01",3,3,1,"up"'));
 assert.ok(!csv.includes('2026-04-02'));assert.equal(exportCSV([later],snap,true).trim().split('\n').length,52);
});
test('same market, same local day, latest valid seller only',()=>{
 const row={asin:snap.items[0].asin,marketplace:'amazon.fr',seller_id:'ASAMPLE',offer_asof:'2026-03-31T22:15:00Z'};
 assert.equal(withOffers([snap],[row])[0].items[0].seller_id,row.seller_id);
 for(const invalid of [{offer_asof:'2026-03-31T16:15:00Z'},{marketplace:'amazon.it'},{offer_asof:''},{offer_asof:'2026-04-01'}])
  assert.ok(!withOffers([snap],[{...row,...invalid}])[0].items[0].seller_id);
});
