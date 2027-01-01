// Always resolve against the selected marketplace's own category list.
const Discover=(()=>{
 const C=typeof module!=='undefined'?require('./core'):Scout;
 const markets={
  FR:['amazon.fr',4,['Jardin','Jardin et plein air','Jardin et extérieur'],['Bricolage','Bricolage et outils'],['Cuisine et Maison','Cuisine & Maison']],
  DE:['amazon.de',3,['Garten','Garten & Terrasse'],['Baumarkt'],['Küche, Haushalt & Wohnen','Küche & Haushalt']],
  ES:['amazon.es',9,['Jardín','Jardín y aire libre'],['Bricolaje y herramientas'],['Hogar y cocina']],
  IT:['amazon.it',8,['Giardino e giardinaggio','Giardino'],['Fai da te'],['Casa e cucina']],
  UK:['amazon.co.uk',2,['Garden & Outdoors','Garden & Outdoor','Garden'],['DIY & Tools','DIY and Tools'],['Home & Kitchen','Home and Kitchen']],
  US:['amazon.com',1,['Patio, Lawn & Garden','Patio Lawn and Garden'],['Tools & Home Improvement'],['Home & Kitchen','Home and Kitchen']]
 };
 const presets=['garden','diy','home'];
 const strings=[['Gardening','Jardin','Garden'],['DIY & Tools','Tools','Bricolage','DIY'],['Home and Kitchen','Cuisine et Maison','Home & Kitchen']];
 const norm=x=>C.norm(x).normalize('NFKD').replace(/\p{M}/gu,'').replace(/&|\b(and|et|und|y|e)\b/g,' ').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
 function config(market,category){
   const key=String(market||'').toUpperCase(), text=String(category||'').trim();
   if(!Object.hasOwn(markets,key)||!norm(text)||text.length>150)throw Error('badCategory');
   const [site,domain,...lists]=markets[key];
   let n=presets.indexOf(text);
   if(n<0)n=strings.findIndex((list,i)=>[...list,...lists[i]].some(x=>norm(x)===norm(text)));
   const aliases=n<0?[text]:lists[n];
   return {site,domain,market:key,aliases,preset:n>=0,category:aliases[0],root:C.home(site)+'/gp/bestsellers/'};
 }
 function choose(cfg,entries){
   const wanted=cfg.aliases.map(norm);
   const exact=entries.filter(x=>wanted.includes(norm(x.name)));
   const distinct=[...new Map(exact.map(x=>[x.id,x])).values()];
   if(distinct.length!==1)throw Error(distinct.length?'ambiguous':'badCategory');
   return distinct[0];
 }
 function path(url){
   const x=C.chart(url);if(!x)return '';
   const suffix=new URL(x.url).pathname.split(/\/(?:gp\/bestsellers|zgbs)\/?/i)[1]||'';
   return suffix.split('/').filter(y=>y&&!/^ref[=_]/.test(y)).join('/');
 }
 async function resolve(cfg,read){
   const data=await read('index',cfg.root,{site:cfg.site});
   if(data.error)throw Error(data.error);
   return choose(cfg,(data.links||[]).flatMap(({url,name})=>{
    const x=C.chart(url);const id=path(url);
    return x?.site===cfg.site&&id?[{id,name,url:x.url}]:[];
   }));
 }
 return {markets,presets,config,choose,norm,path,resolve};
})();
if(typeof module!=='undefined')module.exports=Discover;
