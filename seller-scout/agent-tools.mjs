// A local, read-only demo for MCP clients. No cloud credentials, accounts or network.
// Only the launching user can select a chart directory.
import {createInterface} from 'node:readline';
import {readdirSync,readFileSync,realpathSync,statSync} from 'node:fs';
import {resolve,join,relative,isAbsolute,sep} from 'node:path';
import {dateValid,sources,categories} from './daily.mjs';
import {focusPlan,focuses,segments} from './focus.mjs';
import {planChart,windowStart,reviewLeads,byPriority} from './strategy.mjs';
import {evidence} from './evidence.mjs';
import C from './core.js';
import Contacts from './contacts.js';
import directory from './directory.js';

const directoryPath=resolve(process.argv[2]||'rankings');
const target={type:'integer',minimum:1,maximum:100};
const day={type:'string',description:'YYYY-MM-DD'};
const schema=(properties,required)=>({type:'object',properties,required,additionalProperties:false});
const annotations={readOnlyHint:true,destructiveHint:false,openWorldHint:false};
const tools=[
 {name:'plan_seller_search',description:'Plan an ordered ASIN list from saved charts only. No seller or contact claim. The default is the latest available pair.',
  annotations,inputSchema:schema({market:{type:'string',enum:Object.keys(sources)},category:{type:'string',enum:categories},target,day,base:day,compare_segments:{type:'boolean',description:'Compare title segments in France Garden before selecting one focus. Cannot combine with focus.'},entrants_only:{type:'boolean'},first_seen_only:{type:'boolean'},focus:{type:'string',enum:Object.keys(focuses),description:'Filter French Garden titles within a department chart.'}},['market','category','target'])},
 {name:'review_seller_sample',description:'Review the fixed historical France Garden sample. Compare brand-permitted, seller-only and identifier-backed business contacts. Never contact sellers.',
  annotations,inputSchema:schema({target,mode:{type:'string',enum:['business','seller_business','verified_business']}},['target','mode'])}
];
function check(spec,args){
 if(!spec||!args||typeof args!=='object'||Array.isArray(args))throw Error('invalid');
 const {properties,required}=spec.inputSchema;
 for(const k of required)if(!Object.hasOwn(args,k))throw Error('missing');
 for(const [k,v] of Object.entries(args)){
  if(!Object.hasOwn(properties,k))throw Error('unexpected');
  const p=properties[k];
  if(p.type==='integer'?(!Number.isSafeInteger(v)||v<1||v>100):typeof v!==p.type)throw Error('type');
  if(p.enum&&!p.enum.includes(v)||p===day&&!dateValid(v))throw Error('scope');
 }
}
function plan(a){
 const {market,category}=a;
 const root=realpathSync(directoryPath);
 const inside=p=>{
  const resolved=realpathSync(p),rel=relative(root,resolved);
  if(!rel||rel==='..'||rel.startsWith('..'+sep)||isAbsolute(rel))throw Error('scope');
  return resolved;
 };
 const dir=inside(join(root,market,category));
 const dates=readdirSync(dir).filter(f=>f.endsWith('.json')).map(f=>f.slice(0,-5)).filter(dateValid).sort();
 const current=a.day??dates.at(-1),base=a.base??dates.filter(d=>d<current).at(-1);
 function load(d){
  if(!dates.includes(d))throw Error('missing');
  const path=inside(join(dir,d+'.json'));
  if(!statSync(path).isFile()||statSync(path).size>180000)throw Error('size');
  const data=JSON.parse(readFileSync(path,'utf8'));
  if(data.day!==d)throw Error('mismatch');
  return data;
 }
 const history=dates.filter(d=>d<current&&d>=windowStart(current)).map(load);
 const plan=planChart(market,category,load(current),base?load(base):null,!a.entrants_only&&!a.first_seen_only,history,!!a.first_seen_only);
 if(a.compare_segments){
  if(a.focus!==undefined)throw Error('scope');
  return segments(plan.meta,plan.queue,a.target);
 }
 const {queue,meta}=focusPlan(plan.meta,plan.queue,a.focus);
 return {meta,target:a.target,minimum_shortfall:Math.max(0,a.target-queue.length),offers_checked:0,
  queue:queue.map(({title,rank_source,...info})=>info)};
}
async function review(a){
 const rows=directory.historicalRows();
 await Contacts.create({budget:0}).apply(rows);
 const q={target:a.target,channel:'business',cn:false,direct:a.mode!=='business',proof:a.mode==='verified_business'};
 const leads=C.compile(rows).leads.sort(byPriority);
 const {valid,review,counts,missing}=reviewLeads(leads,q,Contacts.category);
 return {historical:true,mode:a.mode,qualified:valid.length,shortfall:missing,review_reasons:counts,
  records:[...valid,...review].map(s=>evidence(s,q,Contacts.category,C))};
}
const capabilities={tools:{}};
async function handle(r){
 if(r.jsonrpc!=='2.0')throw Error('bad request');
 if(r.method==='initialize')return {protocolVersion:['2025-03-26','2025-06-18','2025-11-25','2026-07-28'].includes(r.params?.protocolVersion)?r.params.protocolVersion:'2025-11-25',capabilities,serverInfo:{name:'seller-scout-offline',version:'2.8.0'}};
 if(r.method==='server/discover')return {supportedVersions:['2026-07-28'],capabilities};
 if(r.method==='tools/list')return {tools};
 if(r.method==='ping')return {};
 if(r.method!=='tools/call')return null;
 try{
  const name=r.params?.name,a=r.params?.arguments;
  check(tools.find(t=>t.name===name),a);
  const out=name==='plan_seller_search'?plan(a):await review(a);
  return {content:[{type:'text',text:JSON.stringify(out)}]};
 }catch{return {isError:true,content:[{type:'text',text:'Check the arguments, saved dates and chart directory. No fallback data used.'}]}}
}
for await(const line of createInterface({input:process.stdin,crlfDelay:Infinity})){
 let id=null;
 try{
  if(line.length>12000)throw Error('size');
  const req=JSON.parse(line);
  if(req.id===undefined)continue;
  id=req.id;
  const result=await handle(req);
  console.log(JSON.stringify({jsonrpc:'2.0',id,...(result===null?{error:{code:-32601,message:'Unknown method'}}:{result})}));
 }catch{console.log(JSON.stringify({jsonrpc:'2.0',id,error:{code:-32700,message:'Invalid input'}}))}
}
