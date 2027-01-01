'use strict';
const {decisionCSV}=require('./evidence.mjs');
const C=require('./core'),D=require('./discover'),W=require('./contacts'),K=require('./keepa'),index=require('./directory');
const fs=require('node:fs'),path=require('node:path');
const {checkLead,reviewLeads,reasons,track,recommendEmail,byPriority}=require('./strategy.mjs');
const {planFiles}=require('./observations.mjs');
const {focusPlan,resolveFocus}=require('./focus.mjs');
const {englishGoal,chartIntent}=require('./goal.mjs');
function task(text){
 const parsed=englishGoal(text);
 if(parsed.error)throw Error(parsed.error.includes('seller count')?'qty':'scope');
 const {market,category,target,cn,channel,direct}=parsed;
 return {market,category,target,cn,mode:channel==='mail'?'businessEmail':channel,strict:direct,...(parsed.proof?{proof:true}:{})};
}
function filters(q){
 return {target:q.target,cn:q.cn,direct:q.strict,proof:q.proof,channel:q.mode==='businessEmail'?'mail':q.mode};
}
function check(s,q){
 return reasons[checkLead(s,filters(q),W.category)]||'';
}
function loadPlan(env,q){
 for(const flag of [env.ENTRANTS_ONLY,env.FIRST_SEEN_ONLY])
  if(flag&&!['true','false'].includes(flag))throw Error('archive');
 if(!env.RANKING_FILE&&!env.COMPARE_FILE&&env.ENTRANTS_ONLY!=='true'&&env.FIRST_SEEN_ONLY!=='true'&&!env.FOCUS)return null;
 if(!env.RANKING_FILE||env.SOURCE!=='keepa')throw Error('archive');
 try{
  const plan=planFiles(env.RANKING_FILE,env.COMPARE_FILE,env.ENTRANTS_ONLY==='true',env.FIRST_SEEN_ONLY==='true',q);
  return focusPlan(plan.meta,plan.queue,env.FOCUS);
 }catch{throw Error('archive')}
}
function exclusions(env,q){
 if(!env.EXCLUDE_FILE)return new Set();
 try{
  if(env.SOURCE!=='keepa'||fs.statSync(env.EXCLUDE_FILE).size>8000000)throw Error();
  const site=D.config(q.market,q.category).site;
  const rows=C.readCSV(fs.readFileSync(env.EXCLUDE_FILE,'utf8'),true);
  if(!rows.length||rows.some(r=>r.marketplace!==site||!C.validSid(r.seller_id||'')||
    !['Keepa','Amazon'].includes(r.source)||!r.rank_asin_title))throw Error();
  return new Set(rows.map(r=>r.seller_id.toUpperCase()));
 }catch{throw Error('exclusions')}
}
async function execute(env,request=globalThis.fetch){
 const q=task(env.GOAL),history=(env.SOURCE||'history')==='history';
 if(!history&&env.SOURCE!=='keepa')throw Error('scope');
 const intent=chartIntent(env.GOAL);
 const focus=resolveFocus(env.GOAL,env.FOCUS);
 if(focus&&!env.RANKING_FILE)throw Error('focus');
 env={...env,FOCUS:focus};
 const previousIds=exclusions(env,q);
 if(intent.chart&&!env.RANKING_FILE)throw Error('archive');
 const plan=loadPlan(intent.entrants?{...env,ENTRANTS_ONLY:'true'}:env,q),actions=[];
 const search=env.WEB==='true'&&!history;
 const webLimit=search?Number(env.SEARCH_LIMIT||10):0;
 if(!Number.isInteger(webLimit)||webLimit<0||webLimit>100)throw Error('qty');
 if(search&&!env.TAVILY_API_KEY)throw Error('tavily');
 const ctl=new AbortController();
 const web=W.create({preferSeller:q.strict,requireProof:q.proof,key:search?env.TAVILY_API_KEY:'',signal:ctl.signal,budget:webLimit,request});
 let out;
 if(history){
  if(q.market!=='FR'||q.category!=='garden')throw Error('history');
  const rows=index.historicalRows();await web.apply(rows);
  track(actions,'sample',rows.length,C.compile(rows).leads.filter(s=>!check(s,q)).length);
  out={rows,reason:'history',spent:0,chartDate:'2026-12-19'};
 }else{
  if(!env.KEEPA_API_KEY)throw Error('noKey');
  const cancel=()=>ctl.abort(),timeout=setTimeout(cancel,22*60*1000);
  process.once('SIGINT',cancel);process.once('SIGTERM',cancel);
  try{
   out=await K.run({...q,plan,previousIds,key:env.KEEPA_API_KEY,limit:100,signal:ctl.signal,
    eligible:s=>!check(s,q),enrich:web,shouldSearch:r=>{
     const s=C.compile([r]).leads[0];if(!s)return false;
     if(q.cn&&s.country!=='CN')return false;
     return q.mode==='any'?!s.direct:!!check(s,q);
    }},(rows,phase,count,extra)=>{
     if(phase!=='progress')track(actions,phase,rows.length,count,extra?.cohort||'');
    },request);
  }finally{clearTimeout(timeout);process.off('SIGINT',cancel);process.off('SIGTERM',cancel)}
 }
 const result=C.compile(out.rows),leads=result.leads.sort(byPriority);
 const {valid:accepted,review,counts}=reviewLeads(leads,filters(q),W.category);
 track(actions,accepted.length>=q.target?'met':out.reason,out.rows.length,accepted.length);
 const stats=web.stats();
 const recommend=s=>recommendEmail(s,filters(q),W.category);
 const summary={source:history?'history':'keepa',plan:plan?.meta||null,reviewReasons:counts,...q,categoryLabel:({garden:'Garden',diy:'DIY & Tools',home:'Home & Kitchen'})[q.category],rankingDate:out.chartDate,
  inspected:result.total,uniqueSellers:leads.length,qualified:accepted.length,missing:q.target-accepted.length,
  amazonRetail:result.retail.length,unconfirmedItems:result.blocked.length,keepaTokens:out.spent||0,
  webSearches:stats.searches,webWarning:stats.warning,stop:accepted.length>=q.target?'met':out.reason};
 return {summary,files:{
  'decisions.csv':decisionCSV({valid:accepted,review},filters(q),W.category,C),
  'activity.json':JSON.stringify(actions,null,2)+'\n',
  'qualified.csv':C.exportLeads(accepted,false,recommend),
  'candidates.csv':C.exportLeads(leads,false,recommend),
  'review.csv':C.csv([['seller_id','seller','ASIN','reason','public_source'],
   ...review.map(s=>[s.sid,s.name,s.items.map(r=>r.asin).join(' | '),reasons[s.reviewReason],C.store(s.site,s.sid)]),
   ...result.blocked.map(r=>[r.sid,r.name,r.asin,r.status||r.reason,C.item(r.site,r.asin)])]),
  'summary.json':JSON.stringify(summary,null,2)+'\n'
 }};
}
const errors={
 focus:'Choose one supported product segment on a saved France Garden chart. Remove conflicting filters or unsupported terms.',
 exclusions:'Use a previous qualified.csv from live Amazon or Keepa on this marketplace.',
 archive:'Use Keepa with a valid dated chart and, for entrants only, an earlier chart for this market and category.',
 scope:'Enter a supported Amazon market, category and seller location. See the README for examples.',
 qty:'Choose a seller count from 1 to 100 and check the search budget.',
 history:'The historical sample only covers Garden on Amazon France.',
 noKey:'Set KEEPA_API_KEY and confirm your API access.',
 tavily:'Set TAVILY_API_KEY or turn off website research.',
 EEXIST:'Move or rename the existing results directory before running again.'
};
if(require.main===module)(async()=>{
 const folder=path.join(__dirname,'results');
 if(fs.existsSync(folder))throw Error('EEXIST');
 const {summary:s,files}=await execute(process.env);fs.mkdirSync(folder,{mode:0o700});
 for(const [name,content]of Object.entries(files))fs.writeFileSync(path.join(folder,name),content,{flag:'wx',mode:0o600});
 const summary=['### Seller Scout · '+(s.source==='history'?'Historical sample':'Keepa'),'',s.market+' · '+s.category+' · Target of '+s.target,'',
 'Products checked '+s.inspected+' · Unique sellers '+s.uniqueSellers+' · Qualified '+s.qualified+' · Shortfall '+s.missing,'',
 'Stop reason '+s.stop+' · Website searches '+s.webSearches+' · Keepa usage '+s.keepaTokens+' tokens.',s.webWarning?'Search warning '+s.webWarning:''].join('\n');
 console.log(summary);if(process.env.GITHUB_STEP_SUMMARY)fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,summary);
 if(!['history','end','met','cap'].includes(s.stop)||['searchLimit','searchError'].includes(s.webWarning))process.exitCode=2;
})().catch(e=>{console.error(errors[e.message]||'Run incomplete. Check the data source and settings.');process.exitCode=1});
module.exports={task,check,execute};
