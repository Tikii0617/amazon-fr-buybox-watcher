const $=id=>document.getElementById(id);
const t=k=>words[k]||k;
function el(tag,text='',cls=''){const e=document.createElement(tag);e.className=cls;e.textContent=text;return e}
function box(cls,...children){const d=el('div','',cls);d.append(...children);return d}
function button(label,fn,cls='small'){const b=el('button',label,cls);b.onclick=fn;return b}
function link(text,url){
 const a=el('a',text);a.href=url;a.target='_blank';a.rel='noopener noreferrer';return a;
}
function download(file,text){
 const url=URL.createObjectURL(new Blob([text],{type:'text/csv;charset=utf-8'}));
 const a=link('',url);a.download=file;a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);
}
let rows=[],source='',isDemo=false,skip='',active='',page=0,filtered=[],busy=false,stopping=false;
let message='',hint='',warning=false;
const modal=$('pop');
function status(key,more='',warn=false){
 message=words[key]||!key?key:'interrupted';hint=more;warning=warn;
 $('status').className=warning?'alert':'';$('status').textContent=[t(message),more].filter(Boolean).join(' · ');
}
function replaceData(data,label,demo=false,archive=false){
 archived=archive;
 $('fill').style.width='0%';rows=data;source=label;isDemo=demo;active='';page=0;$('query').value='';$('reach').selectedIndex=0;status('');render();
}
const channel=x=>!x.direct&&['candidate','conflict'].includes(x.web?.state)?x.web.state:x.route?'routes':x.web?.state==='restricted'?'restricted':x.phone&&x.email?'both':x.email||x.webDirect?'email':x.phone?'phone':x.web?.role||'notProvided';
let archived=false;
function showContact(area,x){
 const c=x.web;
 if(archived){
  const p=x.items[0];
  if(p.offer_source)area.append(link(t('directoryLink'),p.offer_source));
  if(p.rank_source)area.append(el('span',' · '),link(t('chartLink'),p.rank_source));
 }
 const panel=box('contactPanel');
 if(!c){
  if(!x.direct)panel.append(el('p',t('notFound')));
  if(archived&&x.items[0].caution)panel.append(el('small',t(x.items[0].caution)));
 }else{
  panel.append(el('b',[t(c.state),c.role?t(c.role):''].filter(Boolean).join(' · ')));
  if(c.org)panel.append(el('div',c.org));
  if(c.email)panel.append(el('strong',c.email));
  if(c.url)panel.append(link(c.route?t('formLink'):t('sourceLink'),c.url));
  if(c.basis)panel.append(el('small',t(c.basis)));
  if(c.proofUrl&&c.proofUrl!==c.url)panel.append(link(t('proofLink'),c.proofUrl));
  if(c.note)panel.append(el('p',t(c.note)));
  for(const z of c.alternatives||[])panel.append(link(new URL(z).hostname,z));
  if(c.asof)panel.append(el('small',t('websiteDate')+' · '+c.asof.slice(0,10)));
 }
 if(panel.children.length)area.append(panel);
}
function details(x){
 const area=$('details');area.replaceChildren();
 if(!x){area.append(el('p',t('choose'),'empty'));return}
 const header=box('row',el('span',x.site+'  /  '+x.sid,'meta'));
 if(!isDemo)header.append(link(t('shop'),Scout.store(x.site,x.sid)));
 area.append(header,el('h2',x.name));
 if(x.company)area.append(el('p',x.company));
 if(!isDemo)showContact(area,x);
 const data=el('dl');
 for(const [k,v] of [['country',x.country],['email',x.email],['phone',x.phone],['fulfill',x.fulfillment],['time',x.date?.replace('T',' ').slice(0,19)]]){
   if(v)data.append(el('dt',t(k)),el('dd',v));
 }
 if(data.children.length)area.append(data);
 if(!isDemo){
  const u=x.charts.split(' | ')[0];
  if(u)area.append(link(t('chartLink'),u));
  if(x.profileDate)area.append(el('p',t('asofProfile')+' · '+x.profileDate.slice(0,16).replace('T',' ')));
 }
 if(['pending','not_visible'].includes(x.profile))area.append(el('p',t(x.profile)));
 area.append(el('h3',t('hits')+' · '+x.items.length));
 for(const p of x.items){
   const detail=box('',el('div',p.title||p.asin),isDemo?el('span',p.asin,'meta'):link(p.asin+' ↗',Scout.item(x.site,p.asin)));
   if(!isDemo){
     for(const [k,v] of [['asofChart',p.chart_asof],['asof',p.offer_asof]])if(v)detail.append(el('div',t(k)+' · '+v.slice(0,16).replace('T',' '),'meta'));
   }
   if(archived&&p.source_item)detail.append(link(t('productEvidence'),p.source_item));
   area.append(box('hit',el('b',p.rank?'#'+p.rank:'—'),detail));
 }
}
function render(){
 const data=Scout.compile(rows,skip),q=Scout.norm($('query').value),reach=$('reach').selectedIndex;
 filtered=data.leads.filter(x=>([true,x.direct,!x.direct,x.route,!x.direct&&!x.route][reach])&&(!q||Scout.norm([x.site,x.sid,x.name,x.company,x.country,x.email,x.web?.org,x.web?.email,...x.items.flatMap(y=>[y.asin,y.title])].join(' ')).includes(q)));
 $('source').textContent=isDemo?t('demo')+'  /  Amazon.fr':archived?t('archiveLabel'):source||t('ready');
 $('source').className=isDemo?'pill demo':'';
 $('numbers').replaceChildren(...[['total',rows.length],['shops',data.leads.length],['direct',data.leads.filter(x=>x.direct).length],['routeCount',data.leads.filter(x=>x.route).length],['retail',data.retail.length]].map(([k,n])=>box('stat',el('span',t(k)),el('strong',n))));
 $('evidenceNote').hidden=!rows.length||isDemo;
 $('evidenceNote').textContent=archived?t('archiveNote'):t('webNotice');
 $('enrich').disabled=busy||!rows.length||isDemo;
 $('omit').textContent=t('skip')+(skip.trim()?' ✓':'');
 $('count').textContent=t('leads')+' · '+filtered.length;
 $('export').disabled=!filtered.length;
 const list=$('leads');
 list.replaceChildren(box('cells h',...['name','products','best','contact'].map(k=>el('span',t(k)))));
 page=Math.min(page,Math.max(0,Math.ceil(filtered.length/8)-1));
 const visible=filtered.slice(page*8,page*8+8);
 const chosen=visible.find(x=>x.id===active)||visible[0];active=chosen?.id||'';
 for(const x of visible){
   const b=button('',()=>{active=x.id;render();if(matchMedia('(max-width:950px)').matches)$('details').scrollIntoView({block:'start'})},'cells'+(active===x.id?' selected':''));
   b.setAttribute('aria-pressed',String(active===x.id));
   const name=el('span');name.append(el('b',x.name),el('span',x.company||x.web?.org||x.sid,'sm'));
   b.append(name,el('span',x.items.length),el('span',x.best?'#'+x.best:'—'),el('span',t(channel(x)),x.direct||x.route?'pill':'pill quiet'));
   list.append(b);
 }
 if(!visible.length)list.append(el('p',rows.length?t('empty'):t('ready'),'empty'));
 details(chosen);
 const nav=$('pager');nav.replaceChildren();
 if(filtered.length>8){
  const a=button(t('prev'),()=>{page--;render()}),b=button(t('next'),()=>{page++;render()});
  a.disabled=!page;b.disabled=(page+1)*8>=filtered.length;nav.append(a,el('span',(page+1)+' / '+Math.ceil(filtered.length/8)),b);
 }
 $('reviewTitle').textContent=t('review')+' · '+data.blocked.length+'　/　'+t('excluded')+' · '+data.excluded.length;
 const audit=$('reviewList');audit.replaceChildren();
 if(data.blocked.length){
  audit.append(button(t('audit'),()=>download('review.csv',Scout.csv([['marketplace','asin','rank','reason','source_status','sold_by','seller_id'],...data.blocked.map(x=>[x.site,x.asin,x.rank||'',t(x.reason),x.status,x.name,x.sid])]))));
  for(const r of data.blocked.slice(0,40))audit.append(el('div',[r.asin,r.rank?'#'+r.rank:'',r.name,t(r.reason),r.status&&r.status!=='ok'?r.status:''].filter(Boolean).join('  ·  '),'smallrow'));
 }
}
function setLocale(){
 refreshOptions();
 document.documentElement.lang='en';
 document.querySelectorAll('[data-k]').forEach(x=>x.textContent=t(x.dataset.k));
 $('query').placeholder=t('query');$('query').setAttribute('aria-label',t('query'));
 $('run').textContent=t(busy?'stop':'start');
 sourceInfo();status(message,hint,warning);render();
}

$('query').oninput=$('reach').onchange=()=>{page=0;render()};
$('info').onclick=()=>{
 modal.replaceChildren(el('h2',t('guide')),el('p',t('help1')),el('p',Scout.markets.join(' · ')),el('p',t('help2')),el('p',t('help3')),button(t('close'),()=>modal.close(),'main'));modal.showModal();
};
$('omit').onclick=()=>{
 const input=el('textarea');input.rows=6;input.value=skip;input.setAttribute('aria-label',t('skip'));
 modal.replaceChildren(el('h2',t('skip')),el('p',t('skipHelp')),input,box('row',button(t('close'),()=>modal.close()),button(t('save'),()=>{skip=input.value;page=0;render();modal.close()},'main')));modal.showModal();
};
async function openHistory(){
 const sampleRows=historicalRows();
 await ContactSearch.create().apply(sampleRows);
 replaceData(sampleRows,'',false,true);
}
$('history').onclick=openHistory;
$('demo').onclick=()=>replaceData(sample,'',true);
$('export').onclick=()=>download((isDemo?'DEMO_':archived?'HISTORY_FR_2026-12-19_':'')+'seller_leads.csv',Scout.exportLeads(filtered,isDemo));
$('import').onclick=()=>$('file').click();
$('file').onchange=async e=>{
 const file=e.target.files[0];if(!file)return;
 $('run').disabled=true;
 try{
   if(file.size>8000000)throw Error('csvError');
   const imported=Scout.readCSV(await file.text());
   await ContactSearch.create().apply(imported,skip);
   replaceData(imported,file.name);
 }catch{status('csvError','',true)}
 finally{e.target.value='';$('run').disabled=false}
};
const places={FR:"France",DE:"Germany",ES:"Spain",IT:"Italy",UK:"United Kingdom",US:"United States"};
const suggestions=["Garden","DIY","Home & Kitchen"];
function refreshOptions(){
 const selected=$('market').value||'FR';
 $('market').replaceChildren(...Object.entries(places).map(([code,names])=>new Option(names+' · '+code,code)));
 $('market').value=selected;
 const old=suggestions.find(x=>x===$('category').value);
 if(old)$('category').value=old;
 $('categories').replaceChildren(...suggestions.map(x=>new Option('',x)));
}
const api=()=>$('mode').value==='keepa';
function sourceInfo(){
 const pay=api();
 $('keybox').hidden=$('pay').hidden=!pay;$('access').hidden=pay;
 $('provider').textContent=pay?'Keepa API · '+(51+4*Math.max(1,Math.min(100,Number($('max').value))))+' tokens (max)':t('browserMode');
 $('pay').textContent=t('paid')+' '+(51+4*Math.max(1,Math.min(100,Number($('max').value))))+' tokens';
}
$('mode').onchange=$('max').oninput=sourceInfo;
let ctl;
function lock(running){
 busy=running;
 for(const id of ['market','category','mode','key','target','max','need','import','demo','omit','history','budget','tkey','webOn','enrich'])$(id).disabled=busy;
 if(!running)$('enrich').disabled=!rows.length||isDemo;
 $('run').textContent=t(running?'stop':'start');$('run').disabled=false;
}
function newSearch(){
 const live=$('webOn').checked;
 const budget=live?Number($('budget').value):0;
 if(live&&(!$('tkey').value.trim()||!Number.isInteger(budget)||budget<1||budget>100)){
  $('enrichment').open=true;throw Error('badBudget')
 }
 return ContactSearch.create({key:live?$('tkey').value:'',budget,signal:ctl.signal});
}
function researchSummary(search){
 const {searches,warning}=search.stats();
 return (searches?' · '+t('lookupCount')+' '+searches:'')+(warning?' · '+t(warning):'');
}
$('enrich').onclick=async()=>{
 if(busy||!rows.length||isDemo)return;
 lock(true);stopping=false;ctl=new AbortController();
 try{
  const search=newSearch();
  if($('webOn').checked&&!await BrowserReader.permit(null,true))return status('permission','',true);
  await search.apply(rows,skip,null,x=>{status('searching',x.name);render()});
  $('reach').selectedIndex=0;page=0;status('webDone',researchSummary(search).replace(/^ · /,''),!!search.stats().warning);
 }catch(e){status(e.message,'',true)}
 finally{lock(false);ctl=null;render()}
};
$('run').onclick=async()=>{
 if(busy){stopping=true;ctl?.abort();$('run').disabled=true;return}
 const market=$('market').value,category=$('category').value.trim();
 const target=+$('target').value,limit=+$('max').value,contactOnly=$('need').checked;
 const paid=api();
 let cfg;
 try{cfg=Discover.config(market,category)}catch{return status('badCategory','',true)}
 if(![target,limit].every(n=>Number.isInteger(n)&&n>=1&&n<=100)||limit<target)return status('urlError','',true);
 if(paid&&!$('key').value.trim()){$('prefs').open=true;return status('noKey','',true)}
 lock(true);stopping=false;ctl=new AbortController();
 try{
   const enrich=newSearch();
   if(!await BrowserReader.permit(paid?'keepa':cfg.site,$('webOn').checked))return status('permission','',true);
   if(stopping)return status('stopped');
   const options={market,category,target,limit,contactOnly,skip,enrich};
   replaceData([],(paid?'Keepa · ':'')+cfg.site+' / '+cfg.category);
   if(contactOnly)$('reach').selectedIndex=1;
   const update=(r,k,n,x)=>{
     rows=r;render();
     $('fill').style.width=Math.min(100,100*n/target)+'%';
     status(k,[x.name||x.asin,n+' / '+target,paid?x.spent+' tokens':''].filter(Boolean).join(' · '));
   };
   const stop=()=>stopping;
   const done=paid?await KeepaSource.run({...options,key:$('key').value,signal:ctl.signal},update):
      await Runner.discover(options,BrowserReader.session(stop),update,stop);
   rows=done.rows;render();
   $('fill').style.width=Math.min(100,100*done.count/target)+'%';
   status(done.reason,done.count+' / '+target+(paid?' · '+done.spent+' tokens':'')+researchSummary(enrich),done.reason!=='met'||!!enrich.stats().warning);
 }catch(e){status(e.message,'',true)}
 finally{lock(false);ctl=null}
};
$('live').hidden=!BrowserReader.live;$('offline').hidden=BrowserReader.live;
$('enrichment').hidden=!BrowserReader.live;
if(!BrowserReader.live)openHistory();
setLocale();
