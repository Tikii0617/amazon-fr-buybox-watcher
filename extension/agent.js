// Bounded read-only search. No account actions. Targets refer to distinct sellers, not products.
const Runner=(()=>{
 const C=typeof module!=='undefined'?require('./core'):Scout;
 async function run({url,target,limit,skip='',contactOnly=false,enrich},read,progress=()=>{},stop=()=>false){
  const D=typeof module!=='undefined'?require('./discover'):Discover;
  let start=C.chart(url);
  const chartPath=D.path(url);
  if(!start||!Number.isInteger(target)||target<1||target>100||!Number.isInteger(limit)||limit<1||limit>100)throw Error('urlError');
  const site=start.site,rows=[],seen=new Set(),profiles=new Map(),pages=new Set();
  const count=()=>C.compile(rows,skip).leads.filter(s=>!contactOnly||s.direct).length;
  const done=reason=>({rows,reason,count:count(),profiles:profiles.size});
  const visit=async(kind,page,context={})=>{
    if(stop())throw Error('stopped');
    progress(rows,kind,count(),context);
    const result=await read(kind,page,{site,...context});
    if(stop())throw Error('stopped');
    if(result.error)throw Error(result.error);
    return result;
  };
  try{
   while(start&&start.site===site&&pages.size<2&&!pages.has(start.url)){
    pages.add(start.url);
    const page=await visit('chart',start.url,{remaining:limit-seen.size,chartPath});
    if(!page.items.length)return done('noChart');
    const chart_asof=new Date().toISOString();
    for(const raw of page.items){
     if(seen.has(raw.asin)||!/^[A-Z0-9]{10}$/.test(raw.asin))continue;
     if(seen.size>=limit)return done('cap');
     seen.add(raw.asin);
     const link=C.item(site,raw.asin);
     const response=await visit('item',link,raw);
     const row={...raw,...response,title:response.title||raw.title,provider:'Amazon',marketplace:site,url:link,category:page.label,chart_asof,offer_asof:new Date().toISOString(),chart_url:start.url,scraped_at:new Date().toISOString()};
     rows.push(row);
     const seller=C.classify(row,skip.split(/[,，;\n]+/).map(C.norm));
     if(!seller.reason){
      if(!profiles.has(seller.sid)){
        row.profile_status='pending';
        const info=await visit('seller',C.store(site,seller.sid),{sid:seller.sid,name:seller.name});
        profiles.set(seller.sid,{...info,profile_asof:new Date().toISOString()});
      }
      Object.assign(row,profiles.get(seller.sid));
      if(enrich)await enrich.apply(rows,skip,row,s=>progress(rows,'searching',count(),{name:s.name}));
      if(stop())return done('stopped');
     }
     progress(rows,'progress',count(),raw);
     if(count()>=target)return done('met');
     if(seen.size>=limit)return done('cap');
    }
    start=page.next&&D.path(page.next)===chartPath?C.chart(page.next):null;
   }
   return done('end');
  }catch(err){return done(err.message||'interrupted')}
 }
 async function discover({market,category,...options},read,progress=()=>{},stop=()=>false){
   const D=typeof module!=='undefined'?require('./discover'):Discover;
   const cfg=D.config(market,category);
   if(stop())return {reason:'stopped',rows:[],count:0};
   progress([],'index',0,{name:cfg.category});
   const chart=await D.resolve(cfg,read);
   return run({...options,url:chart.url},read,progress,stop);
 }
 return {run,discover};
})();
if(typeof module!=='undefined')module.exports=Runner;
