// Pure policy shared by the web app and the Node runner. The ranking source
// supplies products only. Seller identities always require a separate offer.
import {validate,compare,source} from './daily.mjs';

const DAY=86400000;
export const windowStart=day=>new Date(Date.parse(day)-29*DAY).toISOString().slice(0,10);

// Accept only snapshots from the same archive. A missing date is not evidence
// of absence, and snapshots newer than the selected chart never contribute.
export function planChart(market,category,current,baseline,expand=true,history=[],firstOnly=false) {
 const read=s=>{
  if(s?.market!==market||s.category!==category)throw Error('scope');
  return validate(s,market,category);
 };
 const chart=read(current),prior=baseline?read(baseline):null;
 const {rows}=compare(chart,prior);
 if(!expand&&!prior)throw Error('A comparison date is required.');
 const start=windowStart(chart.day);
 const days=new Map();
 for(const s of [...history,...(prior?[prior]:[])]){
  if(s.day<start||s.day>=chart.day)continue;
  const snap=read(s);
  if(days.has(s.day)&&JSON.stringify(days.get(s.day).items)!==JSON.stringify(snap.items))throw Error('mismatch');
  days.set(s.day,snap);
 }
 const dates=[...days.keys()].sort();
 if(firstOnly&&(!prior||expand||!dates.length))throw Error('baseline');
 const seen=new Map();
 for(const day of dates)for(const {asin} of days.get(day).items){
  if(!seen.has(asin))seen.set(asin,[]);
  seen.get(asin).push(day);
 }
 const entered=rows.filter(r=>r.status==='entered');
 const fresh=entered.filter(r=>!seen.has(r.asin)&&dates.length);
 const known=entered.filter(r=>seen.has(r.asin));
 const rising=rows.filter(r=>r.status==='up').sort((a,b)=>b.change-a.change||a.rank-b.rank);
 const remaining=rows.filter(r=>!['entered','up'].includes(r.status));
 const entrants=dates.length?[...fresh,...known]:entered;
 const ordered=firstOnly?fresh:expand?[...entrants,...rising,...remaining]:entrants;
 return {
  meta:{market,category,day:chart.day,base:prior?.day||'',expand,firstOnly,entered:entered.length,rising:rising.length,
   firstSeen:fresh.length,seenBefore:known.length,observedDates:[...dates,chart.day],windowStart:start,
   gap:prior?(Date.parse(chart.day)-Date.parse(prior.day))/DAY:null},
  queue:ordered.map(r=>{
   const previous=seen.get(r.asin)||[];
   const discovery=r.status!=='entered'?'':!dates.length?'unknown':!previous.length?'first_seen':
    previous.at(-1)===dates.at(-1)?'seen_before':'returning';
   return {asin:r.asin,title:r.title,rank:r.rank,rank_source:chart.url,discovery,
    firstObserved:previous[0]||chart.day,lastPrior:previous.at(-1)||'',appearances:previous.length+1,
    cohort:r.status==='entered'?'entered':r.status==='up'?'rising':'remaining'};
  })
 };
}

export function researchCSV(meta,queue,C){
 const {site}=source(meta.market,meta.category);
 return C.csv([['marketplace','category','ranking_date','compared_to','priority','rank','asin','title','cohort','discovery','first_seen_in_window','last_prior_appearance','times_ranked','observed_dates','product_url','chart_source','offer_status','title_filter','matched_words'],
 ...queue.map((p,i)=>[site,meta.category,meta.day,meta.base,i+1,p.rank,p.asin,p.title,p.cohort,p.discovery,
  p.firstObserved,p.lastPrior,p.appearances,meta.observedDates.join(' | '),C.item(site,p.asin),p.rank_source,'not_checked',meta.focus||'',p.phrase||''])]);
}

// A batch cannot use the next group until the current group's offers and
// seller evidence have been counted. Preserve the original rank throughout.
export function nextBatch(queue,seen,desired) {
 const first=queue[seen];
 if(!first)return [];
 const group=[];
 for(const item of queue.slice(seen,seen+desired)){
  if(item.cohort!==first.cohort||(item.discovery==='first_seen')!==(first.discovery==='first_seen'))break;
  group.push(item);
 }
 return group;
}
export function isMainland(s){
 return /^(?:cn|chn|china|chine|cina|\u4e2d\u56fd|\u4e2d\u56fd\u5927\u9646|\u4e2d\u534e\u4eba\u6c11\u5171\u548c\u56fd|people['\u2019]?s republic of china|china mainland|mainland china)$/i.test(String(s.country||'').trim());
}
// A curated judgment is useful for discovery but cannot establish an ID match.
export function documented(s){
 return s.web?.state==='matched'&&['sellerMatch','vatMatch','regMatch'].includes(s.web.basis)&&
   /^https:\/\//.test(s.web.proofUrl||'')&&/^https:\/\//.test(s.web.url||'');
}
export function profileEvidence(s){
 return s.items?.some(i=>['Amazon','Keepa'].includes(i.provider)&&i.profile_status==='read'&&i.email&&i.email===s.email);
}
export const reasons={
 previous:'Already qualified in an earlier search',
 noProof:'No seller profile email or linked company identifier',
 locationUnknown:'No verified business location',outside:'Outside mainland China',
 brand:'Brand contact only',support:'Customer support only',conflict:'Conflicting website identities',
 unverified:'Unconfirmed company match',restricted:'Contact restrictions',
 mail:'No eligible business email',business:'No eligible business contact',email:'No direct seller email',
 direct:'No direct seller contact',surplus:'Target already reached'
};
export function checkLead(s,q,category) {
 if(s.items?.some(r=>r.previouslyQualified===true))return 'previous';
 if(q.cn&&!isMainland(s))return s.country?'outside':'locationUnknown';
 const role=category(s.email||'');
 const sellerBusiness=role==='business'&&!!s.email&&(!q.proof||profileEvidence(s));
 const matched=s.web?.state==='matched';
 const eligibleRoute=s.route&&(!q.direct||matched)&&(!q.proof||documented(s));
 const businessMail=sellerBusiness?s.email:eligibleRoute&&s.web?.email||'';
 const ok={any:true,business:sellerBusiness||eligibleRoute,mail:!!businessMail,
  email:!!(s.email||s.webDirect),direct:s.direct};
 if(ok[q.channel])return '';
 if(s.web?.state==='brandRef'&&q.direct)return 'brand';
 if(s.web?.state==='conflict')return 'conflict';
 if(s.web?.state==='candidate')return 'unverified';
 if(s.web?.state==='restricted')return 'restricted';
 if(q.proof&&(role==='business'||s.route))return 'noProof';
 if(s.web?.role==='support'||role==='support')return 'support';
 return q.channel;
}

export function reviewLeads(leads,q,category) {
 const valid=[],review=[],counts={};
 for(const s of leads){
  const reason=checkLead(s,q,category)||(valid.length>=q.target?'surplus':'');
  if(!reason)valid.push(s);
  else {review.push({...s,reviewReason:reason});counts[reason]=(counts[reason]||0)+1}
 }
 return {valid,review,counts,missing:q.target-valid.length,met:valid.length>=q.target};
}

// Log observable actions only, with no URLs, API credentials or personal data.
export function track(log,action,processed,qualified,detail=''){
 const last=log.at(-1);
 if(last&&last.action===action&&last.detail===detail){
  last.calls++;last.processed=processed;last.qualified=qualified;return;
 }
 log.push({action,detail,calls:1,processed,qualified});
 if(log.length>120)log.shift();
}

// Keep contact evidence in the original fields. Business search exports
// never recommend support, brand-only or unverified addresses.
export function recommendEmail(s,q,category){
 const business=['business','mail'].includes(q.channel);
 if(s.email&&category(s.email)==='business'&&(!q.proof||profileEvidence(s)))return s.email;
 if(s.webDirect&&s.web?.role==='business'&&(!q.proof||documented(s)))return s.web.email;
 if(business)return '';
 return s.email||(s.webDirect?s.web.email:'');
}
export function byPriority(a,b){
 const order=s=>Math.min(...s.items.map(r=>r.discovery==='first_seen'?-1:r.cohort==='entered'?0:r.cohort==='rising'?1:2));
 return order(a)-order(b)||a.best-b.best;
}
