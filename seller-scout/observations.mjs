// Load only real dated files in the chart folder. Ignore unrelated files
// and future dates, and refuse symlinks, conflicting dates and invalid charts.
import {dirname,join} from 'node:path';
import {readFileSync,readdirSync,lstatSync} from 'node:fs';
import {dateValid} from './daily.mjs';
import {windowStart,planChart} from './strategy.mjs';
function read(file){
 const stat=lstatSync(file);
 if(!stat.isFile()||stat.size>180000)throw Error('archive');
 return JSON.parse(readFileSync(file,'utf8'));
}
export function planFiles(file,comparison,entrantsOnly,firstOnly,scope){
 const current=read(file),prior=comparison?read(comparison):null;
 const {market,category}=scope||current;
 const folder=dirname(file),start=windowStart(current.day),history=[];
 for(const name of readdirSync(folder)){
  if(!name.endsWith('.json'))continue;
  const day=name.slice(0,-5);
  if(!dateValid(day)||day<start||day>=current.day)continue;
  const chart=read(join(folder,name));
  if(chart.day!==day)throw Error('archive');
  history.push(chart);
 }
 return planChart(market,category,current,prior,!entrantsOnly&&!firstOnly,history,firstOnly);
}
