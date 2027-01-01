// Inspect the proposed search order without initializing a live provider.
import {parseArgs} from 'node:util';
import {planFiles} from './observations.mjs';
import {focusPlan,segments} from './focus.mjs';
import {researchCSV} from './strategy.mjs';
import C from './core.js';
try{
 const {values,positionals}=parseArgs({options:{segments:{type:'string'},'entrants-only':{type:'boolean'},'first-seen-only':{type:'boolean'},csv:{type:'boolean'},focus:{type:'string'}},allowPositionals:true});
 if(![1,2].includes(positionals.length))throw Error('usage');
 const plan=planFiles(positionals[0],positionals[1],values['entrants-only'],!!values['first-seen-only']);
 if(values.segments!==undefined){
  if(values.focus!==undefined||values.csv||!/^[1-9]\d{0,2}$/.test(values.segments))throw Error('usage');
  console.log(JSON.stringify(segments(plan.meta,plan.queue,Number(values.segments)),null,2));
 }else{
 const {meta,queue}=focusPlan(plan.meta,plan.queue,values.focus);
 if(values.csv)process.stdout.write(researchCSV(meta,queue,C));
 else console.log(JSON.stringify({meta,productsToCheck:queue.length,queue:queue.map(({title,rank_source,...info})=>info)},null,2));
 }
}catch{
 console.error('Use node seller-scout/plan.mjs CURRENT.json [EARLIER.json] [--entrants-only | --first-seen-only] [--segments TARGET | --focus seeds --csv]. Use snapshots of one chart. Both filters require a comparison date.');
 process.exitCode=1;
}
