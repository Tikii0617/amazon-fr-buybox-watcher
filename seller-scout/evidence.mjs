import {checkLead,reasons,documented,profileEvidence} from './strategy.mjs';

// Report why the seller passed or failed using observed facts. No probabilistic
// score and no inference from product titles, names or storefront language.
export const decisions={
 seller:'Third-party seller identified',
 sellerBusiness:'Business email on seller profile',
 sellerEmail:'Email on seller profile',
 sellerPhone:'Phone on seller profile',
 reviewed:'Historical operator review without an identifier match',
 verifiedForm:'Business form matched to the store operator',
 verifiedMail:'Business email matched to the store operator',
 matchedEmail:'Email matched to the store operator',
 brandForm:'Brand partnership form allowed by this search',
 brandEmail:'Brand email allowed by this search',
 ...reasons
};
export function explain(s,q,category){
 const failed=s.reviewReason||checkLead(s,q,category);
 if(failed)return failed;
 if(q.channel==='any')return 'seller';
 if(category(s.email||'')==='business'&&(!q.proof||profileEvidence(s)))return 'sellerBusiness';
 if(q.channel==='business'||q.channel==='mail'){
  if(s.web?.state==='brandRef')return s.web.email?'brandEmail':'brandForm';
  if(!documented(s))return 'reviewed';
  return s.web?.email?'verifiedMail':'verifiedForm';
 }
 if(s.email)return 'sellerEmail';
 if(s.webDirect)return s.web.role==='business'?'verifiedMail':'matchedEmail';
 return 'sellerPhone';
}
export function safeLink(link){
 try{const u=new URL(link);return u.protocol==='https:'&&!u.username&&!u.password?u.href:''}catch{return ''}
}
export function evidence(s,q,category,C){
 const code=explain(s,q,category),accepted=!Object.hasOwn(reasons,code);
 const w=s.web;
 const viaWeb=['reviewed','verifiedMail','verifiedForm','matchedEmail','brandEmail','brandForm'].includes(code);
 const onProfile=['sellerEmail','sellerBusiness','sellerPhone'].includes(code);
 const store=C.store(s.site,s.sid);
 return {seller_id:s.sid,name:s.name,store,country:s.country||null,qualified:accepted,code,reason:decisions[code],
  channel_owner:code==='reviewed'?'reviewed_operator':viaWeb?(w.state==='brandRef'?'brand':'operator'):onProfile?'seller':null,
  business_route:viaWeb?safeLink(w.url):onProfile?store:null,
  contact_basis:onProfile?'profile':w?.basis||null,identity_source:onProfile?store:safeLink(w?.proofUrl)||null,contact_date:onProfile?s.profileDate||null:w?.asof||null,
  business_email:code==='sellerBusiness'?s.email:code==='verifiedMail'?w.email:null,
  products:s.items.map(i=>({rank:i.rank,asin:i.asin,ranking_date:i.chart_asof||null,
   rank_source:safeLink(i.rank_source||i.chart_url)||null,offer_date:i.offer_asof||null,
   offer_source:safeLink(i.offer_source)||C.item(s.site,i.asin),source:i.provider||s.provider}))};
}
export function decisionCSV(sum,q,category,C){
 const columns=['seller_id','seller','decision','reason','business_country','seller_url','channel_owner','contact_page','contact_basis','identity_source','contact_date','ASIN','rank','ranking_date','chart_source','offer_date','offer_source','source'];
 const rows=[...sum.valid,...sum.review].flatMap(s=>{
  const r=evidence(s,q,category,C);
  return r.products.map(p=>[r.seller_id,r.name,r.qualified?'qualified':'review',r.reason,r.country,r.store,r.channel_owner,r.business_route,r.contact_basis,r.identity_source,r.contact_date,p.asin,p.rank,p.ranking_date,p.rank_source,p.offer_date,p.offer_source,p.source]);
 });
 return C.csv([columns,...rows]);
}
