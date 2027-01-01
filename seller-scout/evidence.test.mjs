import assert from 'node:assert/strict';
import test from 'node:test';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {execute} from './task.js';
import {source} from './daily.mjs';
import C from './core.js';
const offline=()=>{throw Error('unexpected network')};
test('history distinguishes contact owner, ID proof and missing offer dates',async()=>{
 for(const [level,n] of [['business',3],['direct business',1],['verified business',0]]){
  const {summary,files}=await execute({SOURCE:'history',GOAL:'Find 3 sellers with '+level+' contacts in Garden on Amazon France'},offline);
  assert.equal(summary.qualified,n);assert.equal(summary.missing,3-n);assert.equal(summary.webSearches,0);
  const rows=C.readCSV(files['decisions.csv']);
  assert.equal(rows.length,11);assert.equal(new Set(rows.map(r=>r.seller_id)).size,10);
  assert.ok(rows.every(x=>!x.offer_date&&x.ranking_date==='2026-12-19'));
  const accepted=rows.filter(r=>r.decision==='qualified');
  assert.equal(new Set(accepted.map(r=>r.seller_id)).size,n);
  if(n===0)assert.equal(summary.reviewReasons.noProof,1);
 }
});
test('an explicit chart request cannot silently become a history run',async()=>{
 for(const suffix of ['Top 50','new entries only'])await assert.rejects(execute({GOAL:'France Garden find 3 sellers '+suffix},offline),/archive/);
});
test('local read-only MCP server handles a complete offline conversation',t=>{
 const folder=fs.mkdtempSync(join(tmpdir(),'scout-tools-'));
 t.after(()=>fs.rmSync(folder,{force:true,recursive:true}));
 const archive=join(folder,'FR','garden');fs.mkdirSync(archive,{recursive:true});
 for(const day of ['2026-04-03','2026-04-05']){
  const data={market:'FR',category:'garden',day,url:source('FR','garden').url,items:Array.from({length:50},(_,i)=>({rank:i+1,asin:'B'+(100000000+i),title:'Product '+i}))};
  if(day.endsWith('05'))data.items[41].asin='B999999999';
  fs.writeFileSync(join(archive,day+'.json'),JSON.stringify(data));
 }
 const query={target:3,market:'FR',category:'garden',entrants_only:true};
 const call=(name,args)=>({method:'tools/call',params:{name,arguments:args}});
 const messages=[{method:'initialize'},{method:'tools/list'},call('plan_seller_search',query),
  call('plan_seller_search',{...query,day:'2026-04-04'}),call('plan_seller_search',{...query,market:'../'}),
  ...['business','seller_business','verified_business'].map(mode=>call('review_seller_sample',{target:3,mode})),
  call('send_email',{}),call('review_seller_sample',{target:1,mode:'business',api_key:'DO_NOT_ECHO'})];
 const input=messages.map((m,id)=>JSON.stringify({jsonrpc:'2.0',id,...m})).join('\n')+'\n';
 const res=spawnSync(process.execPath,[fileURLToPath(new URL('agent-tools.mjs',import.meta.url)),folder],{env:{},encoding:'utf8',input});
 assert.equal(res.status,0);assert.doesNotMatch(res.stdout,/DO_NOT_ECHO/);
 const results=res.stdout.trim().split('\n').map(x=>JSON.parse(x).result);
 const value=i=>JSON.parse(results[i].content[0].text);
 assert.equal(results[1].tools.length,2);assert.ok(results[1].tools.every(t=>t.annotations.readOnlyHint));
 assert.equal(value(2).queue[0].rank,42);assert.equal(value(2).minimum_shortfall,2);
 assert.deepEqual([5,6,7].map(i=>value(i).qualified),[3,1,0]);
 for(const i of [3,4,8,9])assert.equal(results[i].isError,true);
});
