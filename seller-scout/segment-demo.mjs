// A deterministic, synthetic walkthrough. No network, credentials or customer data.
import {source} from './daily.mjs';
import {planChart} from './strategy.mjs';
import {segments} from './focus.mjs';
const chart=(day,changes)=>({
 market:'FR',category:'garden',url:source('FR','garden').url,day,
 items:Array.from({length:50},(_,i)=>{
  const rank=i+1,[product,title]=changes[rank]||[rank,'Unclassified sample'];
  return {rank,asin:'B'+String(product).padStart(9,'0'),title};
 })
});
const past=chart('2026-04-01',{7:[71,'Graines de tomates']});
const base=chart('2026-04-03',{});
const today=chart('2026-04-04',{
 2:[72,'Graines pour oiseaux'],7:[71,'Graines de tomates'],
 9:[73,'Semences de basilic'],14:[74,'Chaîne de tronçonneuse'],
 20:[75,'Tronçonneuse électrique']
});
const {meta,queue}=planChart('FR','garden',today,base,true,[past]);
const report=segments(meta,queue,5);
console.log('Synthetic France Garden example | Target 5 sellers | No offers checked');
console.table(report.segments.filter(s=>s.products).map(s=>({
 segment:s.label,products:s.products,firstSeen:s.first_seen,returning:s.returning,
 minimumShortfall:s.minimum_shortfall,ranks:s.evidence.map(e=>e.rank).join(', ')
})));
