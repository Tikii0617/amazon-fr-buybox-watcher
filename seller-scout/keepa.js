// Optional provider. Only the fixed HTTPS origin below receives the API key.
// https://keepa.com/api-docs/{category-lookup,best-sellers,product,seller}.html
const KeepaSource=(()=>{
 const node=typeof module!=='undefined', C=node?require('./core'):Scout,D=node?require('./discover'):Discover;
 const str=v=>typeof v==='string'?v.trim():'';
 const iso=v=>Number.isSafeInteger(v)&&v>0&&v<1e9?new Date((v+21564000)*60000).toISOString():'';
 const stamp=() => new Date().toISOString();
 function profile(d,sid,domain){
  const s=d.sellers?.[sid];
  if(!s||s.sellerId!==sid||s.domainId!==domain||!str(s.sellerName))return null;
  const country=Array.isArray(s.address)?str(s.address.at(-1)).toUpperCase():'';
  return {sold_by:str(s.sellerName),business_name:str(s.businessName),business_country:/^[A-Z]{2}$/.test(country)?country:'',
   email:str(s.email),phone:str(s.phoneNumber),business_type:str(s.businessType),reg_number:str(s.tradeNumber),
   vat_number:str(s.vatID),profile_status:'read',profile_asof:iso(s.lastUpdate)};
 }
 async function run({market,category,target,limit=100,plan=null,previousIds=new Set(),skip='',contactOnly=true,eligible,shouldSearch,key,signal,enrich},
    progress=()=>{},request=globalThis.fetch){
   const cfg=D.config(market,category),{domain,site}=cfg;
   if(![target,limit].every(n=>Number.isInteger(n)&&n>=1&&n<=100)||target>limit)throw Error('urlError');
   if(!str(key))throw Error('noKey');
   const rows=[],seen=new Set(),profiles=new Map();
   let spent=0,left=null,categoryId='',label=cfg.category,chartDate='',waited=0;
   const count=()=>C.compile(rows,skip).leads.filter(x=>eligible?eligible(x):!contactOnly||x.direct).length;
   const done=reason=>({reason,rows,count:count(),spent,left,profiles:profiles.size,categoryId,label,chartDate});
   const show=(phase,x={})=>progress(rows,phase,count(),{...x,spent,left});
   function check(){if(signal?.aborted)throw Error('stopped')}
   const pause=ms=>new Promise((resolve,reject)=>{
     function cancel(){clearTimeout(t);reject(Error('stopped'))}
     const t=setTimeout(()=>{signal?.removeEventListener('abort',cancel);resolve()},ms);
     signal?.addEventListener('abort',cancel,{once:true});
   });
   async function get(endpoint,params,phase,x={}){
     const uri=new URL('https://api.keepa.com/'+endpoint);
     uri.search=new URLSearchParams({key:str(key),domain,...params}).toString();
     for(;;){
      check();show(phase,x);check();
      const controller=new AbortController(),cancel=()=>controller.abort();
      signal?.addEventListener('abort',cancel,{once:true});
      const timer=setTimeout(cancel,60000);
      let r,d;
      try{
       r=await request(uri.href,{signal:controller.signal,credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store',redirect:'error'});
       d=await r.json().catch(()=>null);
      }catch{check();throw Error(controller.signal.aborted?'timeout':'apiUnavailable')}
      finally{clearTimeout(timer);signal?.removeEventListener('abort',cancel)}
      check();
      if(Number.isFinite(d?.tokensConsumed))spent+=Math.max(0,d.tokensConsumed);
      if(Number.isFinite(d?.tokensLeft))left=d.tokensLeft;
      if([401,402,403].includes(r.status))throw Error('noKey');
      if(r.status===429){
        const delay=Math.min(65000,Math.max(5000,Number(d?.refillIn)||60000)+1000);
        if(waited+delay>300000)throw Error('tokens');
        waited+=delay;show('refill');check();await pause(delay);continue;
      }
      if(!r.ok||!d||d.error)throw Error('apiUnavailable');
      return d;
     }
   }
   try{
     let pending,more=false;
     if(plan){
       pending=plan.queue;chartDate=plan.meta.day;
     }else{
       const data=cfg.preset?await get('category',{category:0},'index'):await get('search',{type:'category',term:cfg.category},'index');
       const cat=D.choose(cfg,Object.values(data.categories||{}).filter(a=>a&&(!a.domainId||a.domainId===domain)&&
         Number.isSafeInteger(a.catId)&&a.catId>0).map(a=>({id:a.catId,name:str(a.name),parent:a.parent})));
       categoryId=cat.id;label=cat.name;
       const list=(await get('bestsellers',{category:cat.id,range:0,...(cat.parent>0?{sublist:1}:{})},'chart')).bestSellersList;
       if(!list||!Array.isArray(list.asinList)||!list.asinList.length) return done('noChart');
       if(list.categoryId!==cat.id||list.domainId!==domain)return done('inconsistent');
       chartDate=iso(list.lastUpdate);
       pending=list.asinList.slice(0,limit).map((asin,i)=>({asin,rank:i+1}));
       more=list.asinList.length>limit;
     }
     for(const entry of pending){
       const {asin,rank,cohort}=entry;
       check();
       if(!/^[A-Z0-9]{10}$/.test(asin)||seen.has(asin))continue;
       seen.add(asin);
       const data=await get('product',{asin,stats:30,history:0,buybox:1,update:-1},'item',{asin,cohort});
       const p=data.products?.find(x=>x.asin===asin&&x.domainId===domain);
       const st=p?.stats,sid=str(st?.buyBoxSellerId);
       const row={marketplace:site,category:label,category_id:categoryId,...entry,rank,title:str(p?.title)||entry.title||'',
        url:C.item(site,asin),provider:'Keepa',chart_asof:chartDate,offer_asof:iso(st?.lastBuyBoxUpdate),
        scraped_at:stamp(),status:'no_buybox'};
       rows.push(row);
       if(!p)row.status='no_product';
       else if(st?.buyBoxIsUnqualified===true)row.status='no_buybox';
       else if(st?.buyBoxIsAmazon===true)Object.assign(row,{status:'ok',sold_by:'Amazon',fulfillment:'AMZ'});
       else if(C.validSid(sid)){
         Object.assign(row,{seller_id:sid,seller_url:C.store(site,sid),status:'profile_missing',
           fulfillment:st.buyBoxIsFBA===true?'FBA':st.buyBoxIsFBA===false?'FBM':''});
         if(!profiles.has(sid)){
           const record=profile(await get('seller',{seller:sid},'seller',{name:sid}),sid,domain);
           profiles.set(sid,record);
         }
         const business=profiles.get(sid);
         if(business){
            Object.assign(row,business,{status:'ok'});
            if(previousIds.has(sid.toUpperCase()))row.previouslyQualified=true;
            if(enrich&&!row.previouslyQualified&&(!shouldSearch||shouldSearch(row)))await enrich.apply(rows,skip,row,s=>show('searching',{name:s.name}));
            check();
         }
       }
       show('progress',{asin});
       if(count()>=target)return done('met');
     }
     return done(more?'cap':'end');
   }catch(e){return done(['stopped','tokens','timeout','noKey','apiUnavailable','badCategory','ambiguous'].includes(e.message)?e.message:'interrupted')}
 }
 return {run,iso};
})();
if(typeof module!=='undefined')module.exports=KeepaSource;
