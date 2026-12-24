import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createNetwork } from '../src/core/router.js';
import { buildGraph } from '../src/core/graph.js';
import { MinHeap } from '../src/core/heap.js';
import { haversineKm } from '../src/core/geo.js';

const data = JSON.parse(await readFile(new URL('../data/metro.json', import.meta.url), 'utf8'));
const network = createNetwork(data);
const graph = network.graph;

test('graph shape matches the published network', () => {
  assert.equal(graph.stats.stations, 84);
  assert.equal(graph.stats.lines, 3);
  assert.equal(graph.stats.interchanges, 5);
  assert.equal(graph.stats.stationLinePairs, 89);
});

test('the five interchanges are the ones the operator lists', () => {
  const ids = graph.interchanges.map((i) => i.stationId).sort();
  assert.deepEqual(ids, ['al-shohadaa', 'attaba', 'cairo-university', 'gamal-abdel-nasser', 'sadat']);
});

test('every station is reachable from every other station', () => {
  const ids = [...graph.stations.keys()];
  for (const from of ids) {
    for (const to of ids) {
      const result = network.planRoute(from, to);
      assert.ok(result.ok, `no route ${from} -> ${to}`);
    }
  }
});

test('a route is symmetric in time', () => {
  const forward = network.planRoute('helwan', 'adly-mansour').route;
  const backward = network.planRoute('adly-mansour', 'helwan').route;
  assert.equal(forward.totals.minutes, backward.totals.minutes);
  assert.equal(forward.totals.stops, backward.totals.stops);
  assert.equal(forward.totals.transfers, backward.totals.transfers);
});

test('same station returns an empty journey', () => {
  const route = network.planRoute('sadat', 'sadat').route;
  assert.equal(route.sameStation, true);
  assert.equal(route.totals.stops, 0);
  assert.equal(route.totals.minutes, 0);
});

test('a single-line journey needs no interchange', () => {
  const route = network.planRoute('maadi', 'sadat').route;
  assert.equal(route.totals.transfers, 0);
  assert.equal(route.legs.length, 1);
  assert.equal(route.legs[0].line.id, 'L1');
  assert.equal(route.totals.stops, 8); // Maadi -> ... -> Sadat
});

test('Line 1 end to end lands on the operator\'s published 79 minutes', () => {
  const route = network.planRoute('helwan', 'new-el-marg').route;
  assert.equal(route.totals.transfers, 0);
  assert.equal(route.totals.stops, 34);
  assert.ok(Math.abs(route.totals.minutes - 79) <= 1, `got ${route.totals.minutes}`);
});

test('Line 2 end to end lands on the operator\'s published 38 minutes', () => {
  const route = network.planRoute('shubra-el-kheima', 'el-mounib').route;
  assert.equal(route.totals.transfers, 0);
  assert.equal(route.totals.stops, 19);
  assert.ok(Math.abs(route.totals.minutes - 38) <= 1, `got ${route.totals.minutes}`);
});

test('interchange counting is exact', () => {
  // Maadi (L1) to Adly Mansour (L3) must change once, at Gamal Abdel Nasser.
  const route = network.planRoute('maadi', 'adly-mansour').route;
  assert.equal(route.totals.transfers, 1);
  assert.equal(route.interchanges[0].station.id, 'gamal-abdel-nasser');
  assert.deepEqual(route.totals.lines, ['L1', 'L3']);
});

test('Line 3 branches are one line, not two', () => {
  // Imbaba is on the north-west branch, Cairo University on the south-west
  // branch. Both are Line 3, so this is a through-ride with no interchange.
  const route = network.planRoute('imbaba', 'cairo-university').route;
  assert.equal(route.totals.transfers, 0);
  assert.equal(route.legs.length, 1);
  assert.equal(route.legs[0].line.id, 'L3');
});

test('direction names the terminus the passenger should look for', () => {
  // Past the branch point only one terminus is valid.
  const toCairoUni = network.planRoute('kit-kat', 'cairo-university').route;
  assert.deepEqual(toCairoUni.legs[0].directions.map((d) => d.id), ['cairo-university']);
  const toRodElFarag = network.planRoute('kit-kat', 'rod-el-farag-corridor').route;
  assert.deepEqual(toRodElFarag.legs[0].directions.map((d) => d.id), ['rod-el-farag-corridor']);
  // Before the branch point both branches serve the leg, so both are named.
  const onTrunk = network.planRoute('adly-mansour', 'attaba').route;
  assert.equal(onTrunk.legs[0].line.id, 'L3');
  assert.deepEqual(onTrunk.legs[0].directions.map((d) => d.id).sort(), ['cairo-university', 'rod-el-farag-corridor']);
});

test('fewest-transfers mode never transfers more than fastest mode', () => {
  const pairs = [
    ['maadi', 'adly-mansour'],
    ['shubra-el-kheima', 'el-mounib'],
    ['helwan', 'rod-el-farag-corridor'],
    ['new-el-marg', 'boulak-el-dakrour'],
  ];
  for (const [from, to] of pairs) {
    const fastest = network.planRoute(from, to, { mode: 'time' }).route;
    const fewest = network.planRoute(from, to, { mode: 'transfers' }).route;
    assert.ok(
      fewest.totals.transfers <= fastest.totals.transfers,
      `${from}->${to}: ${fewest.totals.transfers} > ${fastest.totals.transfers}`,
    );
  }
});

test('the fastest route is never beaten by another route on time', () => {
  // Brute-force check against every simple path is too slow for 89 platforms,
  // so compare against a Bellman-Ford style relaxation over minutes only.
  const nodes = [...graph.nodes.keys()];
  const dist = new Map(nodes.map((n) => [n, Infinity]));
  for (const lineId of graph.stationLines.get('maadi')) dist.set(`maadi|${lineId}`, 0);
  for (let i = 0; i < nodes.length; i += 1) {
    let changed = false;
    for (const edge of graph.edges) {
      if (dist.get(edge.from) + edge.minutes < dist.get(edge.to) - 1e-9) {
        dist.set(edge.to, dist.get(edge.from) + edge.minutes);
        changed = true;
      }
    }
    if (!changed) break;
  }
  const reference = Math.min(...graph.stationLines.get('adly-mansour').map((l) => dist.get(`adly-mansour|${l}`)));
  const route = network.planRoute('maadi', 'adly-mansour', { mode: 'time' }).route;
  assert.ok(Math.abs(route.totals.minutes - reference) < 1, `got ${route.totals.minutes}, reference ${reference}`);
});

test('station names resolve in English, Arabic and by id', () => {
  assert.equal(network.resolveStation('sadat'), 'sadat');
  assert.equal(network.resolveStation('Sadat'), 'sadat');
  assert.equal(network.resolveStation('السادات'), 'sadat');
  assert.equal(network.resolveStation('Nasser'), 'gamal-abdel-nasser');
  assert.equal(network.resolveStation('nowhere at all'), null);
});

test('the graph refuses broken data instead of guessing', () => {
  assert.throws(() => buildGraph({ stations: [{ id: 'a', lat: 1, lon: 1 }], lines: [{ id: 'X', segments: [['a', 'ghost']] }] }), /unknown station/);
  assert.throws(() => buildGraph({ stations: [], lines: [] }), /empty/);
});

test('haversine is accurate at city scale', () => {
  const km = haversineKm({ lat: 30.04395, lon: 31.23538 }, { lat: 30.06185, lon: 31.24602 });
  assert.ok(Math.abs(km - 2.2) < 0.2, `got ${km}`);
});

test('the heap pops in order', () => {
  const heap = new MinHeap((a, b) => a - b);
  for (const n of [5, 3, 9, 1, 7, 1]) heap.push(n);
  const out = [];
  while (heap.size) out.push(heap.pop());
  assert.deepEqual(out, [1, 1, 3, 5, 7, 9]);
});
