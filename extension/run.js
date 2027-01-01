// Node 20+. Key only via environment. Output files are never overwritten.
const fs = require('node:fs');
const path = require('node:path');
const W=require('./contacts'),C=require('./core'),K=require('./keepa'),D=require('./discover');
async function main(argv,env,request=globalThis.fetch) {
 const [market,category,amount]=argv,target=Number(amount);
 if(market==='--enrich'){
  if(!category||argv.length!==2)throw Error('Usage: node run.js --enrich records.csv');
  if(fs.statSync(category).size>8000000)throw Error('CSV too large');
  const rows=C.readCSV(fs.readFileSync(category,'utf8'));
  const skip=env.SCOUT_EXCLUDE||'',ctl=new AbortController(),cancel=()=>ctl.abort();
  const enrich=W.create({key:env.TAVILY_API_KEY,budget:Number(env.SCOUT_SEARCH_LIMIT||10),signal:ctl.signal,request});
  process.once('SIGINT',cancel);
  try{await enrich.apply(rows,skip)}
  catch(e){if(e.message!=='stopped')throw e}
  finally{process.removeListener('SIGINT',cancel)}
  return report({market:'import',category:'CSV',label:'CSV',rows,skip,target:null,contactOnly:false,limit:rows.length,reason:ctl.signal.aborted?'stopped':'imported',enrich});
 }
 if(argv.length!==3||!Number.isInteger(target)||target<1||target>100){
  throw Error('Usage: node run.js FR garden 10');
 }
 const cfg=D.config(market,category);
 if(!env.KEEPA_API_KEY)throw Error('Missing KEEPA_API_KEY');
 const ctl=new AbortController(),cancel=()=>ctl.abort();
 const enrich=W.create({key:env.TAVILY_API_KEY,budget:Number(env.SCOUT_SEARCH_LIMIT||10),signal:ctl.signal,request});
 process.once('SIGINT',cancel);
 const limit=Number(env.SCOUT_LIMIT||100);
 const contactOnly=env.SCOUT_ALL!=='1';
 const skip=env.SCOUT_EXCLUDE||'';
 let result;
 try{
  result=await K.run({key:env.KEEPA_API_KEY,enrich,market,category,target,contactOnly,skip,signal:ctl.signal,limit},
    (rows,phase,total)=>{if(phase==='progress'||phase==='refill')console.error(phase,rows.length,total+'/'+target)},request);
 }finally{process.removeListener('SIGINT',cancel)}
 return report({...result,market:cfg.market,skip,target,limit,contactOnly,enrich});
}
function report(result){
 const {market,skip,target,contactOnly,limit,enrich}=result;
 const dir=fs.mkdtempSync(path.resolve('seller-scout-'+market+'-'));
 const data=C.compile(result.rows,skip),leads=data.leads.filter(x=>!contactOnly||x.direct);
 const summary={source:market==='import'?'CSV':'Keepa',market,category:result.label,categoryId:result.categoryId,
  listUpdated:result.chartDate,target,contactOnly,limit,checked:result.rows.length,
  delivered:leads.length,remaining:target===null?null:Math.max(0,target-leads.length),allSellers:data.leads.length,review:data.blocked.length,missingContacts:data.leads.filter(x=>!x.direct).length,
  amazon:data.retail.length,excluded:data.excluded.length,stop:result.reason,tokensConsumed:result.spent||0,web:enrich.stats(),websiteEmails:data.leads.filter(x=>x.webDirect).length,businessRoutes:data.leads.filter(x=>x.route).length,unverified:data.leads.filter(x=>['candidate','conflict','brandRef','restricted'].includes(x.web?.state)).length};
 function save(name,value){fs.writeFileSync(path.join(dir,name),value,{mode:0o600,flag:'wx'})}
 save('sellers.csv',C.exportLeads(leads));
 save('review.csv',C.csv([['asin','rank','seller_id','reason','product_url','website','website_email','identity_evidence','website_asof','alternate_sites','contact_type'],
  ...data.blocked.map(x=>[x.asin,x.rank,x.sid,x.status==='ok'?x.reason:x.status,x.url,'','','','','','']),
  ...data.leads.filter(x=>!x.direct).flatMap(x=>x.items.map(y=>[y.asin,y.rank,x.sid,x.web?.state||'no_contact',y.url||C.item(x.site,y.asin),x.web?.url,x.web?.email,x.web?.basis,x.web?.asof,(x.web?.alternatives||[]).join(' | '),x.web?.role]))]));
 save('summary.json',JSON.stringify(summary,null,2)+'\n');
 return {dir,summary};
}
if(require.main===module)main(process.argv.slice(2),process.env).then(({dir,summary})=>{
 console.log(dir);console.log(JSON.stringify(summary));if(!['met','imported'].includes(summary.stop)||summary.web.warning)process.exitCode=2;
}).catch(e=>{console.error(/^(?:Usage:|Missing |urlError|badCategory|badBudget|csvError|CSV too large)/.test(e.message)?e.message:'Could not run or save job.');process.exitCode=1});
module.exports=main;
