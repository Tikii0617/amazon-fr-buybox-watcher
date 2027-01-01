// Conservative product-title matches within a saved French Garden chart.
// These are sourcing filters, never official subcategory ranks.
const rules=[
 ['seeds','Seeds for planting','播种用种子',/\b(?:graines?|semences?)\b/,/\b(?:oiseaux?|nourriture|animaux|mangeoires?|rongeurs?|aliments?|hamsters?|perroquets?|poules?|pigeons?)\b/],
 ['birds','Bird food','鸟食',/\b(?:graines?|nourriture|boules? de graisse|aliments?)\b.*\boiseaux?\b/],
 ['saws','Chainsaws','链锯整机',/\btronconneuses?\b/,/\b(?:chaines?|guides?|lames?|pieces?|accessoires?|affuteurs?|housses?|huiles?) (?:de |pour |pour la |pour les )?(?:mini )?tronconneuses?\b|\b(?:chaines?|guides?|affuteurs?)\b.*\bmaillons?\b/],
 ['chains','Chainsaw chains','链锯替换链条',/\bchaines? (?:de |pour |pour la |pour les )?(?:mini )?tronconneuses?\b/],
 ['covers','Garden furniture covers','户外家具罩',/\b(?:housses?|baches?)\b.*\b(?:salon|table|meubles?|mobilier|chaises?|canape)\b/],
 ['pests','Pest control','虫鼠防治',/\b(?:raticide|anti (?:moucherons?|moustiques?|rats?|souris|cafards?)|pieges? (?:a |anti )?(?:souris|rats?|moucherons?))\b/],
 ['weather','Weather & humidity','气象与湿度监测',/\b(?:hygrometres?|station meteo|temperature et d humidite|thermometre.*(?:ambiance|exterieur))\b/,/\b(?:cuisine|frigo|cuisson)\b/],
 ['fire','Fire starters','引火用品',/\ballume feux?\b/],
 ['bbq','Barbecue accessories','烧烤配件',/\b(?:barbecue|grill)\b/],
 ['tools','Garden hand tools','园艺手工具',/\b(?:secateurs?|beches?|rateaux?|binettes?|transplantoirs?|cisailles?|outils de jardinage)\b/]
];
export const focuses=Object.fromEntries(rules.map(([id,en,zh])=>[id,{en,zh}]));
export function hit(title,id){
 const entry=rules.find(x=>x[0]===id);
 if(!entry)throw Error('scope');
 const text=title.normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
 return entry[4]?.test(text)?'':text.match(entry[3])?.[0]||'';
}
export function focusPlan(meta,queue,focus=''){
 if(focus==='')return {meta,queue};
 if(typeof focus!=='string')throw Error('scope');
 if(meta.market!=='FR'||meta.category!=='garden'||!Object.hasOwn(focuses,focus))throw Error('scope');
 const matches=queue.flatMap(p=>{
  const phrase=hit(p.title,focus);
  return phrase?[{...p,phrase}]:[];
 });
 return {meta:{...meta,focus,matching:matches.length},queue:matches};
}
export const needsCategory=text=>/园艺工具|庭院工具|花园工具|链锯|电锯|链条|播种|种子|鸟食|除草机|割草机|园艺剪|家具罩|烧烤配件|\b(?:garden(?:ing)? tools?|chain ?saws?|seeds?|bird food|patio furniture covers?|lawn ?mowers?|pruning shears?|secateurs?|outils de jardinage|pest control)\b/i.test(text);

// Guard the paid runner against known conflicts. Keep multi-segment requests
// explicit until each segment has its own budget and target.
export function resolveFocus(goal,chosen=''){
 const text=goal.toLowerCase().replace(/[-‐‑]/g,' ');
 const simplified=text.replace(/\b(?:replacement )?chain ?saw chains?\b|\b(?:chains?|replacement chains?) for chain ?saws?\b/g,' replacementchain ')
  .replace(/\bbird seeds?\b/g,' birdseed ');
 const names={
  chains:/\breplacementchain\b/,saws:/\bchain ?saws?\b/,
  birds:/\b(?:birdseed|bird food|bird feed)\b/,seeds:/\bseeds?\b/,
  covers:/\b(?:patio|garden|outdoor) furniture covers?\b/,
  pests:/\bpest control\b/,weather:/\b(?:weather stations?|hygrometers?)\b/,
  fire:/\bfire ?starters?\b/,bbq:/\b(?:bbq|barbecue) accessories\b/,
  tools:/\bgarden(?:ing)? hand tools?\b/
 };
 const hits=Object.keys(names).filter(k=>names[k].test(simplified));
 if(/\b(?:lawn ?mowers?|pruning shears?|secateurs?|chainsaw (?:oil|blades?|accessories|parts?)|garden(?:ing)? tools?)\b/.test(text)||
   hits.length>1||hits.length&&chosen&&chosen!==hits[0]||
   hits.length&&/\b(?:no|without|excluding|exclude|skip|not)\s+(?:any |all |the )?(?:\w+ ){0,2}(?:replacementchain|birdseed|seeds?|chain ?saws?|bird food|bird feed|covers?|pest control|weather stations?|hygrometers?|starters?|accessories|tools?)\b/.test(simplified)||
   !hits.length&&needsCategory(text))throw Error('focus');
 return chosen||hits[0]||'';
}

// One featured offer can identify at most one seller. Real yield may be
// lower due to repeated stores, retail offers and missing identity evidence.
export function segments(meta,queue,target){
 if(meta.market!=='FR'||meta.category!=='garden'||!Number.isInteger(target)||target<1||target>100)throw Error('scope');
 const covered=new Set(),overlap=new Set();
 const rows=Object.entries(focuses).map(([id,{en}])=>{
  const matches=focusPlan(meta,queue,id).queue;
  for(const p of matches){
   if(covered.has(p.asin))overlap.add(p.asin);
   covered.add(p.asin);
  }
  return {id,label:en,products:matches.length,
   first_seen:meta.base&&meta.observedDates.length>1?matches.filter(p=>p.discovery==='first_seen').length:null,
   returning:meta.base&&meta.observedDates.length>1?matches.filter(p=>p.discovery==='returning').length:null,
   minimum_shortfall:Math.max(0,target-matches.length),
   evidence:matches.map(({rank,asin,phrase})=>({rank,asin,phrase}))};
 });
 return {market:meta.market,category:meta.category,day:meta.day,comparison:meta.base||null,
  observed_dates:meta.observedDates,target,products:queue.length,matched:covered.size,
  multiple_matches:overlap.size,unmatched:queue.length-covered.size,offers_checked:0,
  note:'Title matches within the selected chart. Counts can overlap. Each ASIN can yield at most one seller. No offer has been verified.',
  segments:rows.sort((a,b)=>b.products-a.products||a.id.localeCompare(b.id))};
}
