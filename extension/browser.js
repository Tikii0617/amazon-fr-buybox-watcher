const BrowserReader=(()=>{
 const live=location.protocol==='chrome-extension:'&&!!globalThis.chrome?.scripting;
 const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
 const permit=(site,web=false)=>chrome.permissions.request({origins:[
   ...(site?[site==='keepa'?'https://api.keepa.com/*':Scout.home(site)+'/*']:[]),
   ...(web?['https://api.tavily.com/*']:[])
 ]});
 function session(stop){
  let previous=0;
  async function read(kind,url,context){
    if(!live||Scout.urlInfo(url)?.site!==context.site)throw Error('redirect');
    if(previous)await wait(Math.max(0,previous+2300-Date.now()));
    if(stop())throw Error('stopped');
    const tab=await chrome.tabs.create({url,active:false});
    let safe=false;
    try{
      for(let i=0;i<60;i++){
        if(stop()){safe=true;throw Error('stopped')}
        await wait(500);
        const now=await chrome.tabs.get(tab.id);
        if(now.status!=='complete')continue;
        if(Scout.urlInfo(now.url)?.site!==context.site)throw Error('redirect');
        await wait(700);
        if(stop()){safe=true;throw Error('stopped')}
        const [out]=await chrome.scripting.executeScript({target:{tabId:tab.id},func:readPublic,args:[kind,context]});
        if(!out?.result)throw Error('interrupted');
        safe=!out.result.error;
        return out.result;
      }
      throw Error('timeout');
    }finally{
      previous=Date.now();
      // Do not close blocked pages or unrelated tabs the user navigated to.
      if(safe){
        const current=await chrome.tabs.get(tab.id).catch(()=>null);
        if(current&&!current.active&&Scout.urlInfo(current.url)?.site===context.site)
          await chrome.tabs.remove(tab.id).catch(()=>{});
      }
    }
  }
  return read;
 }
 return {live,permit,session};
})();
