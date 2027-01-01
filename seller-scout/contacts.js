// Enrichment is separate from storefront facts. It never sends messages or fetches an arbitrary URL.
const ContactSearch=(()=>{
 const node=typeof module!=='undefined';
 const C=node?require('./core'):Scout,book=node?require('./directory'):ScoutDirectory;
 const clean=s=>String(s??'').normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase()
  .replace(/[^\p{L}\p{N}]+/gu,' ').trim();
 const short=s=>clean(s).replaceAll(' ','');
 const named=(text,name)=>short(name).length>=4&&(' '+clean(text)+' ').includes(' '+clean(name)+' ');
 const text=x=>typeof x==='string'?x.trim():'';
 const forbidden=/(?:^|\.)(?:amazon|ebay|facebook|linkedin|instagram|sellerratings|youtube|aliexpress|amazonaws|reddit|tiktok|github|githubusercontent|tavily|google|wikipedia|pappers|societe|companycheck|page[s]?jaunes|medium|trustpilot|zoominfo|rocketreach|crunchbase|europages|trademarkelite|qcc|1688|alibaba|keepa|example|docs|manuals|archive|justia|scribd|companieshouse)\./i;
 function safePage(link){
  try{
   const u=new URL(link),host=u.hostname.toLowerCase();
   if(u.protocol!=='https:'||u.port||u.username||u.password||u.href.length>500||
      !/^(?:[a-z\d-]+\.)+[a-z]{2,}$/i.test(host)||/(?:^|\.)(?:localhost|local|internal|invalid|test|example|onion|lan|home|arpa|corp|nip\.io|sslip\.io)$/.test(host)||
      forbidden.test(host)||/(?:^|\.)xn--/.test(host)||/\.(?:pdf|zip|exe|docx?)(?:$|\/)/i.test(u.pathname))return null;
   u.search='';u.hash='';return {url:u.href,host:host.replace(/^www\./,'')};
  }catch{return null}
 }
 const related=(host,domain)=>domain.includes('.')&&!/^(?:co\.uk|com\.au|com\.cn|co\.jp|com\.br|org\.uk|co\.nz|co\.za|com\.mx|co\.in|gmail\.com|hotmail\.com|outlook\.com|qq\.com|yahoo\..+)$/.test(domain)
   &&(host===domain||host.endsWith('.'+domain));
 function category(email){
  const local=email.toLowerCase().split('@')[0].replace(/[._+-]/g,'');
  if(/(?:noreply|donotreply|safety|privacy|legal|gdpr|gpsr|compliance|dpo|abuse|unsubscribe)/.test(local))return '';
  if(/^(?:sales|business|b2b|wholesale|distribu|partnership|partner|reseller|retail|export|commercial|commerce|vertrieb|vente|vendite|ventas|handel|trade|dealer|collab|cooperation)/.test(local))return 'business';
  if(/^(?:contact|info|office|hello|bonjour|kontakt|enquir|inquir|contacto|mail|general|contacteznous|accueil|reception)(?:us|eu|fr|uk|de|es|it|s|ies)?$/.test(local))return 'general';
  if(/^(?:support|customer|assistance|service|help|sav|kundenservice)/.test(local))return 'support';
  return '';
 }
 const idLabels={
  vat:/(?:\bvat\b|tva|ust[. -]*id|umsatzsteuer[ .-]*(?:identifikationsnummer|id)|partita iva|tax id|nif|i[. ]?v[. ]?a[. ]?\b|btw)/i,
  reg:/(?:company (?:registration|no|number)|registration (?:no|number)|commercial register|register number|handelsregister|handelsregisternummer|siren|siret|rcs|kvk|hrb|hra|immatriculation|registro mercantil|reg[. ]+no|company reg)/i
 };
 function numbered(raw,id,kind){
  const code=short(id);
  if(code.length<7||code.length>35||!/[0-9]{4}/.test(code)||/^0+$/.test(code))return false;
  const digits=new RegExp('(?:^|[^a-z0-9])'+code.split('').join('[ .-]*')+'(?![a-z0-9])','i');
  return raw.split(/[\n|;]/).some(line=>{
    const i=line.search(idLabels[kind]);return i>=0&&digits.test(line.slice(i,i+105))
  });
 }
 function sellerLink(raw,x){
  return (raw.match(/https:\/\/[^\s<>"'\])]+/gi)||[]).some(s=>{
    const a=C.urlInfo(s.replace(/&amp;/gi,'&'));if(a?.site!==x.site)return false;
    if(!/^\/(?:sp|s|gp\/aag\/main|gp\/seller)(?:\/|$)/.test(a.u.pathname))return false;
    return ['seller','me','merchant'].some(k=>a.u.searchParams.get(k)?.toUpperCase()===x.sid);
  });
 }
 const tokenMail=/\b[a-z0-9][a-z0-9._%+-]{0,60}@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,24}\b/gi;
 const contactPath=/\b(?:contact|kontakt|about|impressum|mentions legales|legal notice|coordonnees|vertrieb|wholesale|partners?|resellers?|distributors?|sales|business|b2b|retail|contacto|contatti|vente|distribution|partnerships?)\b/;
 function assess(x,results,now=new Date().toISOString()){
  const pages=[];
  for(const r of (Array.isArray(results)?results:[]).slice(0,5)){
    const p=safePage(r?.url),raw=text(r?.raw_content).slice(0,120000);
    // Search snippets and generated answers are not page evidence.
    if(!raw||!p)continue;
    const co=named(raw,x.company),name=named(raw,x.name);
    const sid=sellerLink(raw,x);
    const vat=co&&numbered(raw,x.vat,'vat'),reg=co&&numbered(raw,x.reg,'reg');
    const proof=vat?'vatMatch':reg?'regMatch':sid&&(co||name)?'sellerMatch':'';
    const landing=clean(new URL(p.url).pathname+' '+text(r.title));
    const emails=[...new Set((raw.match(tokenMail)||[]).map(v=>v.toLowerCase()))]
      .filter(e=>category(e)&&related(p.host,e.split('@')[1]));
    pages.push({...p,proof,co,name,emails,contact:contactPath.test(landing)});
  }
  const picks=[];
  for(const p of pages){
    const same=pages.filter(v=>v.host===p.host);
    const proof=same.find(v=>v.proof),match=proof||same.find(v=>v.co)||same.find(v=>v.name);
    if(!match||(!p.emails.length&&!p.contact))continue;
    for(const email of p.emails.length?p.emails:['']){
      const trade=/\b(?:partnerships?|wholesale|resellers?|sales|distributors?|b2b|partners?|vertrieb)\b/i.test(new URL(p.url).pathname);
      const role=email?category(email):trade?'business':'page';
      const state=proof?'matched':'candidate';
      const score=(proof?50:0)+(match.co?5:0)+({business:20,general:14,support:3,page:1})[role]+(p.contact?2:0);
      picks.push({state,route:!email&&trade,role,email,url:p.url,proofUrl:match.url,basis:match.proof||(match.co?'nameOnly':'storeOnly'),host:p.host,asof:now,score});
    }
  }
  picks.sort((a,b)=>b.score-a.score||a.url.localeCompare(b.url));
  const winner=picks[0];
  if(!winner)return {state:'missing',asof:now};
  if(new Set(picks.filter(t=>t.state===winner.state).map(t=>t.host)).size>1){
    return {state:'conflict',basis:'multipleSites',asof:now,alternatives:[...new Set(picks.map(t=>t.url))].slice(0,4)};
  }
  return winner;
 }
 function local(x){
  const r=book.find(b=>x.site===b.site&&x.sid===b.sid&&clean(x.name)===clean(b.name));
  if(!r||!r.contact||!x.items.some(it=>r.items.some(y=>y.asin===it.asin)))return null;
  if(x.company&&r.contact.org&&short(x.company)!==short(r.contact.org))return null;
  return {...r.contact};
 }
 function searchTerms(x){
   const terms={fr:'site officiel contact professionnel mentions légales',de:'Kontakt Vertrieb Impressum',it:'contatti distribuzione partita IVA',es:'contacto ventas aviso legal'};
   const company=text(x.company)||text(x.name);
   const name=company.replace(/[^\p{L}\p{M}\p{N} &'.-]/gu,' ').replace(/\s+/g,' ').slice(0,120).trim();
   return '"'+name+'" '+(terms[x.site.split('.').pop()]||'official website contact company registration')+' sales wholesale';
 }
 function create({key='',budget=10,preferSeller=false,requireProof=false,signal,request=globalThis.fetch}={}){
   if(!Number.isInteger(budget)||budget<0||budget>100)throw Error('badBudget');
   let used=0,halt='';
   const cache=new Map();
   const needsProof=known=>preferSeller&&known?.state==='brandRef'||requireProof&&known?.state==='matched'&&!['regMatch','vatMatch','sellerMatch'].includes(known.basis);
   async function query(x){
    if(signal?.aborted)throw Error('stopped');
    const known=local(x);
    const seekOperator=needsProof(known)&&text(key)&&used<budget&&!halt;
    if(known&&!seekOperator)return known;
    if(!text(key))return null;
    if(halt)return {state:halt};
    if(used>=budget)return {state:'budget'};
    if(!short(x.company||x.name)||/@|https?:|\d{8}/i.test(x.company||x.name))return {state:'noQuery'};
    const ctrl=new AbortController(),cancel=()=>ctrl.abort(),timer=setTimeout(cancel,25000);
    signal?.addEventListener('abort',cancel,{once:true});
    try{
     used++;
     const res=await request('https://api.tavily.com/search',{
      method:'POST',credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store',redirect:'error',signal:ctrl.signal,
      headers:{Authorization:'Bearer '+text(key),'Content-Type':'application/json'},
      body:JSON.stringify({query:searchTerms(x),max_results:5,topic:'general',search_depth:'basic',
        auto_parameters:false,include_answer:false,include_raw_content:'markdown',include_usage:true})});
     if(!res.ok){
       halt=[401,402,403,429,432,433].includes(res.status)?'searchLimit':'searchError';
       return {state:halt};
     }
     const body=await res.json();
     if(!Array.isArray(body.results)){halt='searchError';return {state:halt}}
     const found=assess(x,body.results);
     if(seekOperator&&found.state!=='matched'&&found.state!=='conflict')return known;
     return found;
    }catch{
     if(signal?.aborted)throw Error('stopped');
     halt='searchError';return {state:halt};
    }finally{clearTimeout(timer);signal?.removeEventListener('abort',cancel)}
   }
   async function apply(rows,skip='',row=null,tick=()=>{}){
     const sellers=C.compile(rows,skip).leads;
     const bySeller=new Map();
     for(const source of rows){
       const r=C.classify(source);
       if(r.reason)continue;
       const id=C.key(r);
       if(!bySeller.has(id))bySeller.set(id,[]);
       bySeller.get(id).push(source);
     }
     for(const s of sellers){
       if(row&&!(s.site===row.marketplace&&s.sid===String(row.seller_id||'').toUpperCase()))continue;
       if(signal?.aborted)throw Error('stopped');
       // A later ASIN may provide additional evidence in the curated directory.
       const known=local(s);
       if(!cache.has(s.id)){
         if((!known||needsProof(known))&&key&&used<budget&&!halt)tick(s);
         cache.set(s.id,await query(s));
       }
       const cached=cache.get(s.id);
       const web=needsProof(known)&&['matched','conflict'].includes(cached?.state)?cached:known||cached;
       if(signal?.aborted)throw Error('stopped');
       if(web)for(const r of bySeller.get(s.id)||[])r.contactRecord=web;
     }
   }
   return {apply,stats:()=>({searches:used,budget,warning:halt||(Array.from(cache.values()).some(x=>x?.state==='budget')?'budget':'')})};
 }
 return {assess,local,create,safePage,category};
})();
if(typeof module!=='undefined')module.exports=ContactSearch;
