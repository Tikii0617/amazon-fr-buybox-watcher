// Seller Scout. One lead per marketplace and seller ID. Accept the original watcher's CSV.
const Scout=(()=>{
 const markets=['amazon.fr','amazon.de','amazon.es','amazon.it','amazon.co.uk','amazon.com'];
 const norm=s=>String(s??'').normalize('NFKC').trim().toLowerCase().replace(/\s+/g,' ');
 const validSid=id=>/^[A-Z0-9]{3,30}$/i.test(id)&&!/^(null|undefined|none|unknown|amazon|0+)$/i.test(id);
 const domain=s=>norm(s).replace(/^www\./,'');
 const home=site=>'https://www.'+site;
 const item=(site,asin)=>home(site)+'/dp/'+asin;
 const store=(site,sid)=>home(site)+'/sp?seller='+encodeURIComponent(sid);
 function urlInfo(s){
  try{
   const u=new URL(s);const site=domain(u.hostname);
   if(u.protocol==='https:'&&!u.port&&!u.username&&!u.password&&markets.includes(site))return {u,site};
  }catch{}
 }
 function chart(s){
  const r=urlInfo(s);if(!r)return null;
  const path=r.u.pathname.replace(/^\/-\/[a-z]{2}(?:-[a-z]{2})?(?=\/)/i,'');
  if(!/^\/(?:gp\/bestsellers|[^/]+\/zgbs|zgbs)(?:\/|$)/i.test(path))return null;
  // Category and page only. Discard campaign and session parameters.
  const pg=r.u.searchParams.get('pg');
  return {site:r.site,url:home(r.site)+path+(/^[12]$/.test(pg)?'?pg='+pg:'')};
 }
 function firstParty(s){
  return /^(?:amazon(?:\.(?:fr|com|co\.uk|de|it|es))?(?: eu(?: s\.?\s*a\.?\s*r\.?\s*l\.?)?)?|amazon (?:warehouse|resale|seconde main|segunda mano|seconda mano|retourenkauf|uk|us|global store))$/i.test(norm(s).normalize('NFKD').replace(/\p{M}/gu,''));
 }
  function readCSV(text,allowSellerList=false) {
    if(typeof text!=='string'||text.length>8000000)throw Error('csvError');
    text=text.replace(/^\uFEFF/,'').replace(/^\s*[\r\n]/,'');
    if(text.includes('\ufffd')||text.includes('\0'))throw Error('csvError');
    const first=text.split(/\r?\n/,1)[0];
    const sep=[',',';','\t'].sort((a,b)=>first.split(b).length-first.split(a).length)[0];
    const rows=[];let row=[],cell='',q=false;
    for(let i=0;i<=text.length;i++){
      const c=i===text.length?'\n':text[i];
      if(q){
        if(c==='"'&&text[i+1]==='"'){cell+='"';i++}
        else if(c==='"')q=false;
        else cell+=c;
      }else if(c==='"'&&!cell){q=true}
      else if(c===sep||c==='\n'||c==='\r'){
        row.push(cell.trim());cell='';
        if(row.length>300)throw Error('csvError');
        if(c!==sep){if(row.some(Boolean))rows.push(row);row=[]}
      }else cell+=c;
      if(rows.length>20001)throw Error('csvError');
    }
    if(q||rows.length<2)throw Error('csvError');
    const cols=rows.shift().map(h=>norm(h).replace(/[\s-]+/g,'_'));
    if(new Set(cols.filter(Boolean)).size!==cols.filter(Boolean).length)throw Error('csvError');
    if(!cols.some(c=>['asin','product_id'].includes(c)||allowSellerList&&c==='rank_asin_title')||!cols.some(c=>['sold_by','seller','seller_name','seller_url','seller_id'].includes(c)))throw Error('csvError');
    return rows.map((cells,index)=>{
      if(cells.length!==cols.length)throw Error('csvError');
      const r=Object.fromEntries(cols.map((c,i)=>[c,cells[i]]));
      return {...r,source_row:index+2};
    });
 }
 const cell=v=>'"'+String(v??'').replace(/^[\s]*[=+@-]/,"'$&").replaceAll('"','""')+'"';
 const csv=rows=>'\ufeff'+rows.map(r=>r.map(cell).join(',')).join('\r\n');
 const uniq=l=>[...new Set(l.filter(Boolean))];
 const key=r=>r.site+'/'+r.sid;
 const who=r=>r.sold_by||r.seller||r.seller_name||'';
 const field=(r,k)=>String(r[k]??'').trim();
 function classify(raw,skipped=[]){
   const fallback=raw.run_started_at!==undefined&&raw.sold_by!==undefined?'amazon.fr':'';
   const product=urlInfo(raw.url||raw.product_url),shop=urlInfo(raw.seller_url);
   const site=domain(raw.marketplace||raw.site||product?.site||shop?.site||fallback);
   const asin=field(raw,'asin').toUpperCase()||field(raw,'product_id').toUpperCase();
   const linked=(shop?.u.searchParams.get('seller')||shop?.u.searchParams.get('me')||'').toUpperCase();
   const sid=(field(raw,'seller_id')||linked).toUpperCase();
   const name=who(raw).trim(),channel=field(raw,'fulfillment').toUpperCase();
   const rank=Number(String(raw.rank??'').replace(/^#/,''));
   const r={...raw,site,asin,sid,name,channel,rank:Number.isSafeInteger(rank)&&rank>0?rank:0,
     email:/^[a-z\d._%+'-]+@[a-z\d.-]+\.[a-z]{2,}$/i.test(raw.email)&&!/^no[-_.]?reply@|@(?:[a-z.]+\.)?(?:marketplace\.amazon\.|amazon\.)(?:com|fr|de|it|es|co\.uk)$/i.test(raw.email)?raw.email:'',
     phone:/^\+?[\d /().-]{6,30}$/.test(raw.phone)&&/^(?!0+$)\d{7,15}$/.test(String(raw.phone).replace(/\D/g,''))?raw.phone:'',
     business_name:field(raw,'business_name'),country:field(raw,'business_country')||field(raw,'registration_country'),
     legal:field(raw,'business_type'),seen:field(raw,'scraped_at')||field(raw,'run_started_at')};
   const tag=reason=>({...r,reason});
   if(!markets.includes(site)||[product,shop].some(x=>x&&x.site!==site))return tag('siteError');
   if(!/^[A-Z0-9]{10}$/.test(asin))return tag('badAsin');
   if(raw.status&&!/^(ok|success|valid)$/i.test(raw.status))return tag('failed');
   if(firstParty(name)||/^(AMZ|AMZ USED|1P|VENDOR|AMAZON)$/.test(channel)||raw.seller_type==='first_party')return tag('retail');
   if(!validSid(sid)||!name||/^(?:[-—]|null|none|n\/a|unknown)$/i.test(name)||raw.seller_type==='unverified')return tag('noSeller');
   if(linked&&linked!==sid)return tag('inconsistent');
   if(skipped.some(s=>s&&(s===norm(sid)||s===norm(name)||s===norm(key(r)))))return tag('excluded');
   return tag('');
 }
 function compile(rows,skip=''){
   const omitted=skip.split(/[,，;\n]+/).map(norm).filter(Boolean);
   const groups=new Map(),blocked=[],retail=[],excluded=[],all=rows.map(x=>classify(x,omitted));
   const owners=new Map();
   for(const r of all){
    if(r.reason&&!['retail','excluded'].includes(r.reason))continue;
    const id=r.site+'/'+r.asin;
    if(!owners.has(id))owners.set(id,new Set());
    owners.get(id).add(r.reason==='retail'?'(Amazon)':r.sid);
   }
   for(const r of all){
    if(owners.get(r.site+'/'+r.asin)?.size>1)r.reason='mixed';
    if(r.reason){
      (r.reason==='retail'?retail:r.reason==='excluded'?excluded:blocked).push(r);continue;
    }
    if(!groups.has(key(r)))groups.set(key(r),[]);
    groups.get(key(r)).push(r);
   }
   const leads=[];
   for(const [id,g] of groups){
     const merge=k=>uniq(g.map(x=>x[k]));
     if(['business_name','email','phone','country'].some(k=>uniq(merge(k).map(v=>k==='phone'?v.replace(/\D/g,''):norm(v))).length>1)){
       for(const r of g)blocked.push({...r,reason:'inconsistent'});continue
     }
     g.sort((a,b)=>(a.rank||Infinity)-(b.rank||Infinity));
     const items=[...new Map([...g].reverse().map(x=>[x.asin,x])).values()].sort((a,b)=>(a.rank||Infinity)-(b.rank||Infinity));
     const one=k=>merge(k)[0]||'';
     const seller={id,site:g[0].site,sid:g[0].sid,name:g[0].name,items,best:items[0].rank,
       company:one('business_name'),country:one('country'),email:one('email'),phone:one('phone'),
       fulfillment:merge('channel').join(' / '),legal:one('legal'),reg:one('reg_number'),vat:one('vat_number'),
       categories:merge('run_label').concat(merge('category')).join(' · '),date:merge('seen').sort().at(-1)||'',
       charts:uniq(g.map(r=>chart(r.chart_url)?.url)).join(' | '),profile:one('profile_status'),provider:one('provider')||'CSV',profileDate:one('profile_asof')};
     // Never accept nested claims from a CSV. External and marketplace contacts remain distinct.
     seller.web=g.find(r=>r.contactRecord&&typeof r.contactRecord==='object')?.contactRecord||null;
     seller.webDirect=!!(seller.web?.state==='matched'&&['general','business'].includes(seller.web.role)&&seller.web.email);
     seller.direct=!!(seller.email||seller.phone||seller.webDirect);
     seller.route=!!(seller.web?.role==='business'&&['matched','brandRef'].includes(seller.web.state)&&(seller.web.email||seller.web.route));
     leads.push(seller);
   }
   leads.sort((a,b)=>b.items.length-a.items.length||(a.best||Infinity)-(b.best||Infinity)||a.name.localeCompare(b.name));
   return {leads,blocked,retail,excluded,total:rows.length};
 }
 function exportLeads(leads,demo=false,recommend){
  return csv([['source','marketplace','seller_id','sold_by','business_name','business_country','public_email','public_phone','seller_url','unique_asins','best_rank','fulfillment','rank_asin_title','product_urls','business_type','reg_number','vat_number','list','best_sellers_url','last_observed','profile_status','category_id','ranking_asof','buy_box_asof_by_asin','profile_asof','contact_status','contact_type','website_email','website_url','identity_evidence','identity_url','website_reviewed','referenced_entity','review_urls','chart_source','directory_source','item_data_url','notes','counts_as_direct','business_route','recommended_email'],
   ...leads.map(x=>[demo?'DEMO':x.provider,x.site,x.sid,x.name,x.company,x.country,x.email,x.phone,demo?'':store(x.site,x.sid),x.items.length,x.best||'',x.fulfillment,
    x.items.map(r=>'#'+(r.rank||'?')+' '+r.asin+' '+(r.title||'')).join(' | '),demo?'':x.items.map(r=>item(x.site,r.asin)).join(' | '),x.legal,x.reg,x.vat,x.categories,x.charts,x.date,x.profile,uniq(x.items.map(r=>r.category_id)).join(' | '),uniq(x.items.map(r=>r.chart_asof)).join(' | '),x.items.map(r=>r.offer_asof?r.asin+' '+r.offer_asof:'').filter(Boolean).join(' | '),x.profileDate,
    x.web?.state||'',x.web?.role||'',x.web?.email||'',x.web?.url||'',x.web?.basis||'',x.web?.proofUrl||'',x.web?.asof||'',x.web?.org||'',
    (x.web?.alternatives||[]).join(' | '),x.items[0].rank_source,x.items[0].offer_source,uniq(x.items.map(y=>y.source_item)).join(' | '),x.web?.note||'',x.direct?'yes':'no',x.route?'yes':'no',recommend?recommend(x):x.email||(x.webDirect?x.web.email:'')])]);
 }
 return {markets,chart,urlInfo,home,item,store,validSid,firstParty,readCSV,compile,classify,exportLeads,csv,norm,key};
})();
if(typeof module!=='undefined')module.exports=Scout;
