import fs from 'node:fs';
import path from 'node:path';
import {parseArgs} from 'node:util';
import {randomUUID} from 'node:crypto';
import {source,validate,fetchChart,withOffers,exportCSV,dateValid} from './daily.mjs';
import C from './core.js';

const {values:args}=parseArgs({options:{
 market:{type:'string',default:'FR'},category:{type:'string',default:'garden'},
 dir:{type:'string',default:'rankings'},offline:{type:'boolean'},offers:{type:'string',multiple:true},
 from:{type:'string'},to:{type:'string'},exits:{type:'boolean'}
}});
const {market,category,from,to}=args;
const {site}=source(market,category);
if(from&&!dateValid(from)||to&&!dateValid(to)||from&&to&&from>to)throw Error('Use an ordered YYYY-MM-DD range.');
const folder=path.resolve(args.dir,market,category);
fs.mkdirSync(folder,{recursive:true,mode:0o700});
function save(name,body,once=false){
 const file=path.join(folder,name),temp=file+'.'+randomUUID()+'.tmp';
 fs.writeFileSync(temp,body,{flag:'wx',mode:0o600});
 try{
  if(once)fs.linkSync(temp,file);
  else fs.renameSync(temp,file);
  return true;
 }catch(e){if(once&&e.code==='EEXIST')return false;throw e}
 finally{fs.rmSync(temp,{force:true})}
}
if(!args.offline){
 const snapshot=await fetchChart(market,category);
 snapshot.observed=new Date().toISOString();
 const saved=save(snapshot.day+'.json',JSON.stringify(snapshot)+'\n',true);
 console.log(snapshot.day,saved?'Saved 50 products':'Already saved');
}
const observations=[];
for(const file of args.offers||[]){
 for(const row of C.readCSV(fs.readFileSync(file,'utf8'))){
  const info=C.urlInfo(row.url||row.product_url);
  if(row.status!=='ok'||info?.site!==site||info.u.pathname.split('/dp/')[1]?.split('/')[0]!==row.asin)continue;
  if(!C.validSid(row.seller_id||'')&&!(row.sold_by==='Amazon'&&row.fulfillment==='AMZ'))continue;
  observations.push({...row,marketplace:site,offer_asof:row.offer_asof||row.scraped_at,provider:'Local watcher'});
 }
}
const snapshots=[];
for(const name of fs.readdirSync(folder).sort()){
 const day=name.replace(/\.json$/,'');
 if(name!==day+'.json'||!dateValid(day)||from&&day<from||to&&day>to)continue;
 const raw=JSON.parse(fs.readFileSync(path.join(folder,name),'utf8'));
 const s=validate(raw,market,category);
 if(s.day!==day)throw Error('Archive filename differs from chart date.');
 snapshots.push({...s,observed:raw.observed});
}
if(!snapshots.length)throw Error('No archived rankings for this selection.');
const name=(args.exits?'changes':'daily')+'_'+(from||'first')+'_'+(to||'latest')+'.csv';
save(name,exportCSV(withOffers(snapshots,observations),undefined,args.exits));
console.log(snapshots.length,'ranking dates,',snapshots.length*50,'ranked products,',path.join(folder,name));
