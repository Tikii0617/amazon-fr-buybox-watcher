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
