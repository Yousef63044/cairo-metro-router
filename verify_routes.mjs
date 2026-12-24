import fs from 'node:fs';
import { createNetwork } from './src/core/router.js';
const data = JSON.parse(fs.readFileSync('./data/metro.json','utf8'));
const net = createNetwork(data);
const ids = data.stations.map(s=>s.id);
let ok=0, fail=[];
for (const a of ids) for (const b of ids) {
  if (a===b) continue;
  const r = net.planRoute(a,b);
  if (r && r.ok && r.route && r.route.legs.length) ok++; else fail.push([a,b,r&&r.code]);
}
console.log('pairs routed:',ok,'of',ids.length*(ids.length-1),'| failures:',fail.length, fail.slice(0,3));
const net2 = createNetwork(data);
for (const [a,b] of [['helwan','adly-mansour'],['el-mounib','new-el-marg'],['cairo-university','rod-al-farag-corridor'],['shobra-el-kheima','cairo-university']]) {
  const res = net2.planRoute(a,b);
  const r = res.route;
  console.log(a,'->',b,'| ok',res.ok,'| legs',r?r.legs.length:'-','| stops',r?r.stops:'-','| transfers',r?r.interchanges.length:'-','| min',r?Math.round(r.minutes):'-');
}
