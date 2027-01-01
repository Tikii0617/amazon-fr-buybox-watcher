import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execute} from './task.js';
import {planChart,byPriority,recommendEmail} from './strategy.mjs';
import {source} from './daily.mjs';
import W from './contacts.js';
import C from './core.js';
import directory from './directory.js';

const id=i=>'B'+String(100000000+i);
const base={market:'FR',category:'garden',day:'2026-04-03',url:source('FR','garden').url,
 items:Array.from({length:50},(_,i)=>({rank:i+1,asin:id(i),title:'Test '+i}))};
const current=structuredClone(base);
current.day='2026-04-05';current.items[37].asin=id(77);
[current.items[1].asin,current.items[11].asin]=[id(11),id(1)];
const goal='Find 1 seller with business contacts in Garden on Amazon France. Exclude brands.';
function setup(t){
 const folder=mkdtempSync(join(tmpdir(),'seller-scout-'));
 t.after(()=>rmSync(folder,{recursive:true,force:true}));
 const save=data=>{
  const file=join(folder,data.day+'.json');
  writeFileSync(file,JSON.stringify(data));return file;
 };
 const env={GOAL:goal,SOURCE:'keepa',KEEPA_API_KEY:'dummy-test',RANKING_FILE:save(current),COMPARE_FILE:save(base)};
 const seen=[];
 async function request(url){
  const u=new URL(url),asin=u.searchParams.get('asin');
  seen.push(asin||u.pathname);
  if(u.pathname==='/product')return Response.json({products:[{asin,domainId:4,stats:asin===id(77)?{buyBoxIsAmazon:true}:{buyBoxSellerId:'SHOP001'}}]});
  if(u.pathname==='/seller')return Response.json({sellers:{SHOP001:{sellerId:'SHOP001',domainId:4,sellerName:'Tools',email:'sales@test.fr'}}});
  throw Error('unexpected call');
 }
 return {env,request,seen};
}
test('saved chart uses original ranks, tries a riser only after an entrant fails, stops on target',async t=>{
 const {env,request,seen}=setup(t);
 const {files,summary}=await execute(env,request);
 assert.deepEqual(seen,[id(77),id(11),'/seller']);
 assert.equal(summary.plan.gap,2);assert.equal(summary.plan.entered,1);assert.equal(summary.plan.rising,1);
 assert.equal(summary.stop,'met');assert.equal(summary.amazonRetail,1);assert.equal(summary.webSearches,0);
 // This is a seller-level export, not a row-per-product watcher import.
 const [cols,values]=files['qualified.csv'].slice(1).split('\r\n').map(line=>line.slice(1,-1).split('","'));
 assert.equal(cols.length,values.length);
 const row=Object.fromEntries(cols.map((k,i)=>[k,values[i]]));
 assert.equal(row.best_rank,'2');assert.equal(row.ranking_asof,current.day);assert.equal(row.chart_source,current.url);
 assert.equal(row.recommended_email,'sales@test.fr');assert.doesNotMatch(JSON.stringify(files),/dummy-test/);
 assert.deepEqual(JSON.parse(files['activity.json']).filter(a=>a.action==='item').map(a=>a.detail),['entered','rising']);
});
test('new only must stop below target without expanding',async t=>{
 const {env,request,seen}=setup(t);
 const {summary}=await execute({...env,ENTRANTS_ONLY:'true'},request);
 assert.deepEqual(seen,[id(77)]);assert.equal(summary.stop,'end');assert.equal(summary.missing,1);
});
test('invalid selections and malformed opt-ins fail before an API lookup',async t=>{
 const {env,request,seen}=setup(t);
 for(const override of [{COMPARE_FILE:env.RANKING_FILE},{SOURCE:'history'},{GOAL:goal.replace('France','Germany')},
  {ENTRANTS_ONLY:'true',COMPARE_FILE:''},{ENTRANTS_ONLY:'yes'},{RANKING_FILE:env.COMPARE_FILE,COMPARE_FILE:env.RANKING_FILE}]){
  await assert.rejects(execute({...env,...override},request),/archive/);
 }
 assert.deepEqual(seen,[]);
 assert.throws(()=>planChart('FR','garden',current,{...base,category:'home'}));
 assert.equal(planChart('FR','garden',current,null).queue[0].rank,1);
});
test('a later batch cannot bump a qualified entrant out of a capped list',()=>{
 const list=[{best:5,items:[{cohort:'remaining'}]},{best:2,items:[{cohort:'rising'}]},{best:38,items:[{cohort:'entered'}]}];
 assert.deepEqual(list.sort(byPriority).map(s=>s.best),[38,2,5]);
});
test('brand-only evidence triggers a single opt-in lookup and requires more than a name match',async()=>{
 const s=C.compile(directory.historicalRows()).leads.find(x=>x.sid==='A3UQJX90JEWY8S');
 assert.equal(W.local(s).state,'brandRef');
 for(const [preferSeller,budget,proof,state,calls] of [[false,1,true,'brandRef',0],[true,0,true,'brandRef',0],[true,1,false,'brandRef',1],[true,1,true,'matched',1]]){
  let used=0;
  const web=W.create({preferSeller,budget,key:'fake',request:async()=>{
   used++;return Response.json({results:[{url:'https://shopgarden.fr/contact',raw_content:s.name+' '+(proof?C.store(s.site,s.sid):'')+' sales@shopgarden.fr'}]});
  }});
  const rows=directory.historicalRows().filter(r=>r.seller_id===s.sid);
  await web.apply(rows);await web.apply(rows);
  assert.equal(rows[0].contactRecord.state,state);assert.equal(used,calls);assert.equal(web.stats().searches,calls);
 }
});
test('business recommendations prefer verified sales contacts and never suggest a support or brand address',()=>{
 const s={email:'support@store.fr',webDirect:true,web:{email:'sales@store.fr',role:'business',state:'matched'}};
 const q={channel:'business'};
 assert.equal(recommendEmail(s,q,W.category),'sales@store.fr');
 assert.equal(recommendEmail({...s,webDirect:false},q,W.category),'');
});
test('offline planning lists the ASIN order without an offer lookup',async t=>{
 const {env}=setup(t);
 const {spawnSync}=await import('node:child_process');
 const {fileURLToPath}=await import('node:url');
 const tool=fileURLToPath(new URL('plan.mjs',import.meta.url));
 const run=(...files)=>spawnSync(process.execPath,[tool,...files],{encoding:'utf8',env:{}});
 const full=run(env.RANKING_FILE,env.COMPARE_FILE);
 assert.equal(full.status,0);
 const {queue}=JSON.parse(full.stdout);assert.equal(queue.length,50);assert.deepEqual(queue.slice(0,2).map(r=>r.rank),[38,2]);
 assert.equal(JSON.parse(run(env.RANKING_FILE,env.COMPARE_FILE,'--entrants-only').stdout).productsToCheck,1);
 assert.equal(run(env.RANKING_FILE,'--entrants-only').status,1);
});

test('earlier dated snapshots distinguish returns and cannot widen a first-seen search',async t=>{
 const {env,request,seen}=setup(t);
 const earlier=join(env.RANKING_FILE,'..','2026-04-01.json');
 writeFileSync(earlier,JSON.stringify({...current,day:'2026-04-01'}));
 const {summary}=await execute({...env,FIRST_SEEN_ONLY:'true'},request);
 assert.equal(summary.inspected,0);assert.equal(summary.plan.seenBefore,1);
 assert.equal(summary.plan.observedDates.length,3);assert.deepEqual(seen,[]);
 await assert.rejects(execute({...env,FIRST_SEEN_ONLY:'yes'},request),/archive/);
});
test('a prior qualified file prevents repeat leads without blocking a different seller sharing a name',async t=>{
 const {env,request}=setup(t);
 const first=await execute(env,request);
 const file=join(env.RANKING_FILE,'..','qualified.csv');
 writeFileSync(file,first.files['qualified.csv']);
 let currentSeller='',checks=0;
 const ask=async url=>{
  const u=new URL(url),asin=u.searchParams.get('asin');
  if(asin){
   currentSeller=++checks===1?'SHOP001':'SHOP002';
   return Response.json({products:[{asin,domainId:4,stats:{buyBoxSellerId:currentSeller}}]});
  }
  return Response.json({sellers:{[currentSeller]:{sellerId:currentSeller,domainId:4,sellerName:'Tools',email:'sales@test.fr'}}});
 };
 const {files,summary}=await execute({...env,EXCLUDE_FILE:file},ask);
 assert.equal(checks,2);assert.equal(summary.qualified,1);assert.equal(summary.reviewReasons.previous,1);
 assert.match(files['qualified.csv'],/SHOP002/);assert.doesNotMatch(files['qualified.csv'],/SHOP001/);
 writeFileSync(file,first.files['qualified.csv'].replaceAll('amazon.fr','amazon.de'));
 await assert.rejects(execute({...env,EXCLUDE_FILE:file},ask),/exclusions/);
});
test('saved chart filters retain the original rank and exclude bird food from planting seed searches',async t=>{
 const {env,seen,request}=setup(t);
 const today=structuredClone(current);
 today.items[0].title='Graines de tournesol pour oiseaux';
 today.items[1].title='Semences de tomates bio';
 writeFileSync(env.RANKING_FILE,JSON.stringify(today));
 const {summary}=await execute({...env,FOCUS:'seeds'},request);
 assert.equal(summary.plan.matching,1);assert.equal(summary.inspected,1);
 assert.deepEqual(seen,[today.items[1].asin,'/seller']);
 await assert.rejects(execute({...env,FOCUS:'not-a-filter'},request),/archive/);
});

import {resolveFocus,segments} from './focus.mjs';
test('goal routing distinguishes a tool from replacement parts and seeds from bird food',()=>{
 for(const [phrase,id] of [['chainsaws','saws'],['chainsaw chains','chains'],['replacement chains for chainsaws','chains'],['planting seeds','seeds'],['bird seed','birds'],['garden hand tools','tools']]){
  assert.equal(resolveFocus(goal+' '+phrase),id);
 }
 assert.equal(resolveFocus(goal),'');
});
test('a contradictory or unsupported goal stops before paid work',async t=>{
 const {env,request,seen}=setup(t);
 for(const label of ['chainsaws','chainsaw oil','lawn mowers','bird food and seeds','exclude seeds']){
  await assert.rejects(execute({...env,GOAL:goal+' '+label,FOCUS:'seeds'},request),/focus/);
 }
 assert.deepEqual(seen,[]);
});
test('compare segments without double counting, inventing observations or claiming sellers',()=>{
 const s=structuredClone(current);
 s.items[37].title='Graines de tomates';
 s.items[0].title='Graines pour oiseaux';
 s.items[1].title='Housse de table avec accessoires de barbecue';
 const p=planChart('FR','garden',s,base);
 const report=segments(p.meta,p.queue,5);
 assert.equal(report.matched,3);assert.equal(report.multiple_matches,1);
 assert.equal(report.unmatched,47);assert.equal(report.offers_checked,0);
 const seeds=report.segments.find(r=>r.id==='seeds');
 assert.equal(seeds.first_seen,1);assert.equal(seeds.evidence[0].rank,38);
 assert.equal(seeds.minimum_shortfall,4);
 const single=planChart('FR','garden',s,null);
 assert.equal(segments(single.meta,single.queue,1).segments[0].first_seen,null);
 assert.throws(()=>segments(p.meta,p.queue,0));
 assert.throws(()=>segments({...p.meta,market:'DE'},p.queue,5));
});
