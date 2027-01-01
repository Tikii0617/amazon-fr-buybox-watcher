// Both entry points accept the same market, category, quantity and contact requirements.
const markets={
 FR:/\b(?:fr|france|french)\b/i,
 DE:/\b(?:de|germany|deutschland|german)\b/i,
 ES:/\b(?:es|spain|spanish|españa)\b/i,
 UK:/\b(?:uk|great britain|britain|united kingdom|british)\b/i,
 IT:/\b(?:italy|italian|italia|amazon[. ]it)\b/i,
 US:/\b(?:united states|usa|amazon[. ](?:com|us)|u\.s\.a?)\b/i
};
const ranges={
 garden:/\b(?:gardens?|gardening|outdoors?|garten|jard[ií]n|giardino|giardinaggio)\b/i,
 diy:/\b(?:diy|tools?|hardware|home improvement|bricolage|bricolaje|baumarkt|fai da te)\b/i,
 home:/\b(?:home(?! improvement)|kitchen|cuisine et maison|casa e cucina|hogar y cocina|küche)\b/i
};
function one(entries,input){
 const matches=Object.keys(entries).filter(k=>entries[k].test(input));
 return matches.length===1?matches[0]:'';
}
const units='zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ');
const tens='zero ten twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');
// A chart size must never supply the seller target.
export function chartIntent(text){
 const v=String(text||'').normalize('NFKC');
 const entrants=/\b(?:only (?:new (?:entries|entrants|arrivals|products|listings)|newly ranked products)|(?:new (?:entries|entrants|arrivals|products|listings)|newly ranked products) only)\b|(?:仅查|只要|只查|只看|仅限|只找|仅找)(?:本次|今天|今日)?新(?:上榜|进榜|入榜)/i.test(v);
 const clean=v.replace(/\btop[\s-]*50(?!\d)(?!\s+(?:sellers?|merchants?)\b)|前\s*(?:50(?!\d)|五十)\s*(?:名|位)?/gi,' ');
 return {clean,entrants,chart:entrants||clean!==v};
}
function count(input){
 const str=input.replace(/\bb2b\b/gi,'business');
 const numbers=str.match(/\d+(?:\.\d+)?/g)||[];
 if(numbers.length)return numbers.length===1&&!/[-−]\s*\d|\d\s*%/.test(str)?Number(numbers[0]):NaN;
 const tokens=str.toLowerCase().replace(/\bone hundred\b/g,'hundred').split(/[\s,-]+/);
 const qty=[];
 for(let i=0;i<tokens.length;i++){
  const token=tokens[i];
  if(token==='hundred')qty.push(100);
  else if(units.includes(token))qty.push(units.indexOf(token));
  else if(tens.includes(token)){
   let n=tens.indexOf(token)*10;
   const rest=units.indexOf(tokens[i+1]);
   if(rest>0&&rest<10){n+=rest;i++}
   qty.push(n);
  }
 }
 return qty.length===1?qty[0]:NaN;
}
export function englishGoal(value){
 const raw=String(value||'').normalize('NFKC').trim();
 // Avoid reading "show us" or "make it" as a second marketplace.
 const t=raw.replace(/\b(?:show|give|find|get|send|help|for|tell) us\b/gi,m=>m.endsWith(' us')?'':m);
 const dict={...markets};
 if(/\bus\b/i.test(t))dict.US=/./;
 if(/\bIT\b/.test(t)||/^it\b/.test(t))dict.IT=/./;
 const market=one(dict,t),category=one(ranges,t.replace(/\bgarden(?:ing)? tools?\b/gi,"garden")),target=count(chartIntent(raw).clean);
 const cn=/\b(?:chinese|china|cn)\b/i.test(t);
 // Parse negative clauses first. A forbidden brand mailbox is not a request
 // to restrict the result to email. Keep explicit seller requirements intact.
 const normalized=t.replace(/[’‘]/g,"'").replace(/\bdon't\b/gi,'do not');
 const excluded=/\b(?:no|without|except|excluding|exclude|skip|ignore|not|(?:do not|never)\s+(?:use|include|accept|count|return|list|show))\s+(?:(?:the|all|any|generic|only|a)\s+)*(?:brands?|manufacturers?)(?:'s|')?(?:[- ](?:business |sales )?(?:contacts?|e-?mails?|mailboxes|forms?|websites?|addresses?)(?: (?:or|and) (?:forms?|e-?mails?|addresses?))?)?\b/gi;
 const positive=normalized.replace(excluded,' ').replace(/\b(?:(?:brand|manufacturer)[ -](?:business )?(?:contacts?|emails?|forms?) (?:are |is )?(?:excluded|not allowed|not accepted|not permitted)|no (?:contacts?|emails?) from (?:the )?(?:brands?|manufacturers?))\b/gi,' ');
 const direct=positive!==normalized||/\b(?:direct(?:ly)?|seller[- ]only|seller[- ]owned|only contacts (?:belonging to|from) (?:the )?seller|only (?:include |count |accept |use |return |show )?(?:the )?sellers?(?:'s|')? (?:business |sales )?(?:contacts?|e-?mails?|addresses?|forms?)|sellers?(?:'s|')? (?:business |sales )?(?:contacts?|e-?mails?|addresses?|forms?) only|only the seller)\b/i.test(positive);
 const business=/\b(?:business|wholesale|partnerships?|b2b|sales|distribution|distributor|commercial|trade|reseller|corporate)\b/i.test(positive.replace(/\bbusiness (?:address|location|registration)\b/gi,''));
 const mail=/\be-?mails?\b/i.test(positive);
 const channel=/\b(?:no contact (?:required|needed)|regardless of contact|contacts? optional|with or without contact)\b/i.test(t)?'any':
  business?(mail?'mail':'business'):mail?'email':/\b(?:contacts?|phone|reachable|contactable|direct)\b/i.test(t)?'direct':'any';
 let error='';
 if(raw.length>240||/https?:|@|tvly-|\b[a-z\d]{35,}\b/i.test(t))error='Enter a search goal only. Leave out links, email addresses and keys.';
 else if(!market||/amazon\.(?:ca|co\.jp|com\.au|com\.br|in|nl|se|pl|com\.mx)\b/i.test(t))error='Choose one Amazon market: France, Germany, Spain, Italy, the UK or the US.';
 else if(!category)error='Choose one category: Garden, DIY & Tools, or Home & Kitchen.';
 else if(!Number.isInteger(target)||target<1||target>100)error='Choose one seller count from 1 to 100.';
 else if(/\b(?:hong kong|taiwan|macau|non[- ]chinese|local sellers?|phone[- ]only|only (?:with )?(?:a )?phone|(?:excluding|except|exclude|no|without) (?:mainland )?(?:china|chinese)|(?:german|french|british|italian|spanish|japanese|american|indian|european|uk|us|eu) (?:third[- ]party )?sellers?|(?:based|registered|headquartered) (?:in|outside) (?!mainland china\b|china\b)|(?:france|germany|uk|us|eu|italy|spain)[- ]based)\b/i.test(t))error='Seller location can be mainland China or unrestricted. Phone-only searches are unavailable.';
 const proof=business&&/\b(?:verified|verified by id|id[- ]verified|documented|proof required)\b/i.test(positive);
 return {market,category,target,cn,direct:direct||proof,channel,error,...(proof?{proof:true}:{})};
}
