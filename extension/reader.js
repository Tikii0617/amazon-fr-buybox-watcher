// This function runs in an isolated Chrome world. It never submits forms or sends messages.
async function readPublic(kind,expected){
 const plain=s=>String(s||'').replace(/\s+/g,' ').trim();
 const tidy=s=>plain(s).normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase();
 const q=(s,r=document)=>r.querySelector(s),all=(s,r=document)=>[...r.querySelectorAll(s)];
 const txt=n=>plain(n?.innerText||n?.textContent);
 const url=new URL(location.href);
 if(url.hostname!=='www.'+expected.site||url.protocol!=='https:')return {error:'redirect'};
 if(q('form[action*="validateCaptcha" i],input#captchacharacters,#authportal-main-section,form[name="signIn"]')||
   /robot check|verify you are human|enter the characters you see|saisissez les caracteres que vous voyez|sorry, we just need to make sure|acces refuse|access denied|service unavailable|automated access/.test(tidy(document.title+' '+document.body.innerText.slice(0,1200)))||
   /\/(?:ap\/signin|errors\/validateCaptcha|captcha)(?:\/|$)/i.test(url.pathname))return {error:'challenge'};
 if(q('#sp-cc[role="dialog"],#sp-cc-accept:not([disabled])')?.getClientRects().length)return {error:'consent'};
 if(/erreur de systeme interne|internal server error|internal system error|something went wrong|erreur interne du serveur|interner serverfehler/.test(tidy(document.title+' '+(document.body?.innerText||'').slice(0,500))))return {error:'siteDown'};
 if(kind==='index'){
   if(!/\/(?:gp\/bestsellers|zgbs)(?:\/|$)/i.test(url.pathname))return {error:'redirect'};
   const links=all('a[href*="/zgbs/"],a[href*="/gp/bestsellers/"]').map(a=>({url:a.href,name:txt(a).slice(0,150)}));
   return {links};
 }
 if(kind==='chart'){
  if(!/\/(?:gp\/bestsellers|zgbs)(?:\/|$)/i.test(url.pathname))return {error:'redirect'};
  if(expected.chartPath){
    const path=(url.pathname.split(/\/(?:gp\/bestsellers|zgbs)\/?/i)[1]||'').split('/').filter(y=>y&&!/^ref[=_]/.test(y)).join('/');
    if(path!==expected.chartPath)return {error:'redirect'};
  }
  const results=new Map();
  const cards=()=>all('#gridItemRoot, .zg-grid-general-faceout, #zg-ordered-list >li, [id^="p13n-asin-index-"], .zg-item-immersion, .p13n-sc-uncoverable-faceout, .zg-grid-item');
  for(let pass=0;pass<4;pass++){
   for(const root of cards()){
    const rankEl=q('.zg-bdg-text,.zg-badge-text,.zg-badge-text .a-size-small,[class*="zg-badge-text"]',root)||q('.zg-bdg-text,.zg-badge-text',root.parentElement||root);
    const rank=Number((txt(rankEl).match(/\d{1,3}/)||[])[0]);
    if(!rank||rank>100)continue;
    const a=q('a[href*="/dp/"],a[href*="/gp/product/"]',root);
    const fromLink=(a?.href?.match(/\/(?:dp|gp\/product)\/([A-Z0-9]{10})(?:[/?]|$)/i)||[])[1];
    const asin=(root.dataset.asin||q('[data-asin]',root)?.dataset.asin||fromLink||'').toUpperCase();
    if(!/^[A-Z0-9]{10}$/.test(asin)||fromLink&&fromLink.toUpperCase()!==asin)continue;
    if(!results.has(asin))results.set(asin,{asin,rank,title:plain(q('img[alt]',root)?.alt)||txt(a)});
   }
   if(results.size>=Math.min(50,expected.remaining)||pass===3)break;
   window.scrollTo(0,Math.round(document.body.scrollHeight*(pass+1)/3));
   await new Promise(resolve=>setTimeout(resolve,800));
  }
  const next=q('.a-pagination .a-last:not(.a-disabled) a[href],a.s-pagination-next[href]');
  return {items:[...results.values()].sort((a,b)=>a.rank-b.rank),label:txt(q('h1,.zg-banner-text, #zg_banner_text, #zg_listTitle'))||document.title,next:next?.href||''};
 }
 if(kind==='item'){
  if(!new RegExp('/(?:dp|gp/product)/'+expected.asin+'(?:/|$)','i').test(url.pathname))return {status:'redirect'};
  const variant=q('#ASIN,input[name="ASIN"]')?.value;
  if(variant&&variant!==expected.asin)return {status:'variant'};
  const title=txt(q('#productTitle'));
  const section=q('#desktop_buybox,#buybox,#buybox_feature_div,#apex_desktop,#tabular-buybox');
  const seller=q('#sellerProfileTriggerId')||q('#merchantInfoFeature_feature_div a[href*="seller="],#merchant-info a[href*="seller="],#tabular-buybox [tabular-attribute-name*="Vendu" i] a[href*="seller="]')||
    (section&&q('[data-feature-name="merchantInfo"] a[href*="seller="]',section));
  const param=seller?.href?new URL(seller.href,location.href):null;
  const sid=param&&param.hostname===url.hostname?(param.searchParams.get('seller')||param.searchParams.get('me')):'';
  const merchant=q('#merchantInfoFeature_feature_div .offer-display-feature-text-message,#merchantInfoFeature_feature_div .offer-display-feature-text,#tabular-buybox [tabular-attribute-name="Vendu par"] .tabular-buybox-text,#tabular-buybox [tabular-attribute-name="Sold by"] .tabular-buybox-text');
  const sold=txt(seller)||txt(merchant);
  const ship=txt(q('#fulfillerInfoFeature_feature_div .offer-display-feature-text-message,#fulfillerInfoFeature_feature_div .offer-display-feature-text,#tabular-buybox [tabular-attribute-name="Expédié par"] .tabular-buybox-text,#tabular-buybox [tabular-attribute-name="Ships from"] .tabular-buybox-text'));
  const retail=/(?:expedie et vendu par|sold by|ships from and sold by|vendu par|verkauf und versand durch|vendido por|venduto da) amazon(?:\.(?:fr|com|de|es|it|co.uk))?\.?(?:$|\s+(?:retours|returns|and ships))/i.test(tidy(txt(q('#merchant-info'))));
  if(!sold&&retail)return {title,sold_by:'Amazon',fulfillment:'AMZ',status:'ok'};
  if(!sold)return {title,status:'no_buybox'};
  const fulfillment=/^amazon(?:\.[a-z.]+)?$/i.test(ship)?'FBA':ship&&tidy(ship)===tidy(sold)?'FBM':'';
  return {sold_by:sold,title,seller_id:sid||'',fulfillment,shipped_by:ship,status:'ok'};
 }
 if(kind==='seller'){
  const sid=(url.searchParams.get('seller')||url.searchParams.get('me')||'').toUpperCase();
  if(sid!==expected.sid||!/^\/(?:-\/[a-z]{2}\/)?(?:sp|gp\/seller|gp\/aag|gp\/help\/seller)(?:\/|$)/i.test(url.pathname))return {error:'redirect'};
  // Only labelled fields in the professional seller details section.
  const detail=q('#page-section-detail-seller-info,#seller-business-info,#sellerBusinessInfo,#detailed-seller-info,#seller-details-container')||
   all('h2,h3,h4').find(n=>/informations detaillees sur le vendeur|detailed seller information|informazioni dettagliate sul venditore|informacion detallada sobre el vendedor|impressum.*verkaufer/.test(tidy(txt(n))))?.parentElement;
  if(!detail)return {profile_status:'not_visible'};
  const lines=(detail.innerText||detail.textContent).split(/[\n\r]+/).map(plain).filter(Boolean);
  const labels={
   business_name:/^(?:nom commercial|nom de la societe|nom de l'entreprise|raison sociale|denomination sociale|business name|company name|geschaftsname|unternehmensname|nombre de empresa|nombre comercial|ragione sociale|denominazione aziendale)$/,
   phone:/^(?:numero de telephone(?: du service client| du vendeur| professionnel)?|telephone|phone number|customer service phone number|telefonnummer|telefon|numero de telefono|telefono|numero di telefono)$/,
   email:/^(?:adresse (?:e-?mail|electronique)|e-?mail(?: address)?|courriel|e-mail-adresse|correo electronico|direccion de correo electronico|indirizzo e-mail)$/,
   business_type:/^(?:type d'entreprise|type de societe|business type|unternehmensform|tipo de empresa|tipo di impresa)$/,
   business_country:/^(?:pays d'enregistrement|pays du siege social|country of registration|business country|registration country|sitzland|pais de registro)$/,
   reg_number:/^(?:numero d'enregistrement(?: de l'entreprise)?|numero d'immatriculation(?: de l'entreprise)?|business registration number|trade register number|handelsregisternummer|numero de registro mercantil|numero di iscrizione)$/,
   vat_number:/^(?:numero de tva|vat number|vat registration number|ust-idnr\.?|numero de iva|partita iva)$/
  };
  const label=name=>Object.keys(labels).find(k=>labels[k].test(tidy(name).replace(/[’‘]/g,"'")));
  const details={};
  for(let i=0;i<lines.length;i++){
    const p=lines[i].replace(/：/g,':').split(':');
    const k=label(p.shift());
    if(!k)continue;
    const val=plain(p.join(':'))||plain(lines[i+1]);
    if(!val||val.length>220||label(val.split(':')[0])||val.includes(':'))continue;
    if(k==='email'&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val))continue;
    if(k==='phone'&&!/^\+?[\d /().-]{6,30}$/.test(val))continue;
    if(!details[k])details[k]=val;
  }
  return {...details,profile_status:Object.keys(details).length?'read':'not_visible'};
 }
 return {error:'redirect'};
}
if(typeof module!=='undefined')module.exports=readPublic;
