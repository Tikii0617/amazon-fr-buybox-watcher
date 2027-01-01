// Fixed regressions. Passing this set does not estimate unseen-request performance.
import {englishGoal} from './goal.mjs';
import {execute} from './task.js';
const stem='Find 3 sellers with business contacts in Garden on Amazon France';
const groups=[
 ['Dated chart wording',[
 'Find 3 sellers with direct business contacts in the Amazon France Garden Top 50',
 'From the Top 50 in France Garden, find 3 sellers with direct business contacts',
 'Find three sellers with direct business contacts from the Top-50 in France Garden',
 'Find 3 sellers on Amazon.fr in the Garden Top 50 with B2B contacts, exclude brands'
 ]],
 ['Strict contact wording',[
 stem+', brand contacts excluded',
 stem+', no manufacturer emails',
 stem+', brand contacts are not allowed',
 stem+', not brand contacts',
 stem+', only contacts belonging to the seller',
 stem+', exclude all brand emails',
 stem+', seller-owned business contacts only',
 stem+', no contacts from brands'
 ]],
 ['Controls',[stem,stem+', brand contacts are allowed',stem+', include brand contacts',stem+', brands are OK']]
];
for(const [name,lines] of groups){
 let passed=0;
 for(const text of lines){
  const q=englishGoal(text),strict=name!=='Controls';
  if(!q.error&&q.target===3&&q.category==='garden'&&q.market==='FR'&&q.direct===strict&&q.channel==='business'){
   // Remove chart wording only for the offline contact check. No chart claims are made from history.
   const {files,summary}=await execute({SOURCE:'history',GOAL:text.replace(/\btop[ -]50\b/gi,'')},()=>{throw Error('offline')});
   if(summary.qualified===(strict?1:3)&&summary.webSearches===0&&files['qualified.csv'].includes('A122HIA47YLUYE'))passed++;
  }
 }
 console.log(name,passed+'/'+lines.length);
 if(passed!==lines.length)process.exitCode=1;
}
