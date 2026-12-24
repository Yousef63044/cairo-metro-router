#!/usr/bin/env node
/**
 * Data sanity check. Run with `npm run check`.
 *
 * Deliberately separate from the unit tests: the tests prove the router is
 * correct for this data, this proves the data is the network it claims to be.
 * It fails loudly rather than letting a bad station slip into the map.
 */
import { readFile } from 'node:fs/promises';
import { haversineKm } from '../src/core/geo.js';

const data = JSON.parse(await readFile(new URL('../data/metro.json', import.meta.url), 'utf8'));
const byId = new Map(data.stations.map((s) => [s.id, s]));

const problems = [];
const fail = (message) => problems.push(message);

// --- stations --------------------------------------------------------------
const ids = new Set();
for (const station of data.stations) {
  if (ids.has(station.id)) fail(`duplicate station id: ${station.id}`);
  ids.add(station.id);
  if (!station.nameEn || !station.nameAr) fail(`station ${station.id} is missing a name`);
  if (typeof station.lat !== 'number' || typeof station.lon !== 'number') {
    fail(`station ${station.id} has no coordinates`);
    continue;
  }
  // Greater Cairo, generously bounded. Anything outside is a typo.
  if (station.lat < 29.7 || station.lat > 30.3) fail(`station ${station.id} latitude ${station.lat} is outside Cairo`);
  if (station.lon < 31.0 || station.lon > 31.6) fail(`station ${station.id} longitude ${station.lon} is outside Cairo`);
}

// --- lines -----------------------------------------------------------------
const served = new Set();
const rows = [];
const lineStations = new Map();

for (const line of data.lines) {
  const union = new Set();

  for (const [index, segment] of line.segments.entries()) {
    if (segment.length < 2) fail(`line ${line.id} has a segment shorter than two stations`);
    let km = 0;
    let minutes = 0;

    for (let i = 0; i < segment.length; i += 1) {
      const id = segment[i];
      if (!ids.has(id)) { fail(`line ${line.id} references unknown station ${id}`); continue; }
      served.add(id);
      union.add(id);
      if (i === 0) continue;

      const a = byId.get(segment[i - 1]);
      const b = byId.get(id);
      const hopKm = haversineKm(a, b);
      if (hopKm > 6) fail(`line ${line.id}: ${segment[i - 1]} -> ${id} is ${hopKm.toFixed(1)} km, which looks like a gap`);
      if (hopKm < 0.15) fail(`line ${line.id}: ${segment[i - 1]} -> ${id} is only ${Math.round(hopKm * 1000)} m apart`);
      km += hopKm;
      minutes += (line.dwellMinutes ?? 0.5) + (hopKm / line.runSpeedKmh) * 60;
    }

    rows.push({
      label: line.segments.length > 1 ? `${line.id}.${index + 1}` : line.id,
      line,
      stations: segment.length,
      km,
      minutes,
      isLongest: false,
    });
  }
  lineStations.set(line.id, union);
}

for (const row of rows) {
  const longest = Math.max(...rows.filter((r) => r.line === row.line).map((r) => r.km));
  row.isLongest = row.km === longest;
}

for (const station of data.stations) {
  if (!served.has(station.id)) fail(`station ${station.id} is not on any line`);
}

const interchanges = data.stations.filter(
  (station) => data.lines.filter((l) => l.segments.some((s) => s.includes(station.id))).length > 1,
);

// --- report ----------------------------------------------------------------
console.log('Cairo Metro data check');
console.log(`  data verified:  ${data.meta.verifiedOn}`);
console.log(`  stations:       ${data.stations.length} distinct locations`);
console.log(`  interchanges:   ${interchanges.length} (${interchanges.map((s) => s.nameEn).join(', ')})`);
console.log('');
console.log('  route    stops  straight-line  modelled  operator');
for (const row of rows) {
  const operator = row.isLongest
    ? (row.line.endToEndSource === 'published'
      ? `${row.line.endToEndMinutes} min`
      : `${row.line.endToEndMinutes} min (derived)`)
    : 'branch';
  console.log(
    `  ${row.label.padEnd(7)} ${String(row.stations).padStart(5)} ${row.km.toFixed(1).padStart(13)} km ${row.minutes.toFixed(0).padStart(8)} min  ${operator}`,
  );
  if (row.isLongest && row.line.endToEndSource === 'published' && Math.abs(row.minutes - row.line.endToEndMinutes) > 1.5) {
    fail(`line ${row.line.id} models ${row.minutes.toFixed(1)} min but the operator publishes ${row.line.endToEndMinutes} min`);
  }
}

console.log('');
console.log('  Straight-line length is shorter than the published track length because');
console.log('  tracks curve. The time model calibrates to the operator figure instead.');
console.log('');

if (problems.length) {
  console.error(`${problems.length} problem(s):`);
  for (const problem of problems) console.error(`  - ${problem}`);
  process.exit(1);
}
console.log('All checks passed.');
