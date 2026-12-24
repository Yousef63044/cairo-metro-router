import fs from 'node:fs';
import { createNetwork } from './src/core/router.js';
const data = JSON.parse(fs.readFileSync('./data/metro.json','utf8'));
const net = createNetwork(data);
for (const [a,b] of [['cairo-university','rod-al-farag-corridor'],['helwan','cairo-university'],['new-el-marg','el-mounib']]) {
  const res = net.planRoute(a,b);
  console.log(a,'->',b,'ok',res.ok,'code',res.code||'-');
  if(res.ok){const r=res.route;console.log('   legs',r.legs.length,'| interchanges',r.interchanges.map(i=>i.station.nameEn).join('+')||'none','| stops',JSON.stringify(Object.keys(r)));}
}
