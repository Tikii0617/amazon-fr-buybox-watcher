// Decision-level replay. No API calls, web access, random data or contact delivery.
import {execute} from './task.js';
import {strict as assert} from 'node:assert';
const stem='Find 3 sellers with business contacts in Garden on Amazon France.';
const strict=['Exclude brand contacts.', 'Do not include brand contacts.', 'Seller contacts only.',
 'No brand contacts.', 'Only direct seller contacts.', 'Without brand contacts.'];
const extra=['Do not count brand contacts.', 'Only include seller contacts.', 'No brand emails or forms.',
 "Don’t include brand contacts.", 'Only the seller’s business contacts.', 'Exclude manufacturer contacts.'];
const controls=['','Brand contacts are acceptable.', 'Include brand contacts.', 'Brand contacts are fine.'];
for(const [label,phrases,expected] of [['Original cases',strict,true],['More paraphrases',extra,true],['Permissive controls',controls,false]]){
 let passes=0;
 for(const phrase of phrases){
  const {summary,files}=await execute({GOAL:(stem+' '+phrase).trim(),SOURCE:'history'},()=>{throw Error('Unexpected network call')});
  const csv=files['qualified.csv'];
  const ok=summary.strict===expected&&summary.qualified===(expected?1:3)&&summary.missing===(expected?2:0)&&
    csv.includes('A122HIA47YLUYE')&&csv.includes('A3UQJX90JEWY8S')===!expected&&csv.includes('A7207XU86IMSS')===!expected;
  if(ok)passes++;else console.log('Mismatch',phrase,summary.qualified);
  assert.equal(summary.webSearches,0);
 }
 console.log(label,passes+'/'+phrases.length);
 if(passes!==phrases.length)process.exitCode=1;
}
