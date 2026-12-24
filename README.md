# Cairo Metro Route Planner

A route planner for the Cairo Metro: pick a start and an end station, get the
shortest journey with the number of stops, the interchanges, and an estimated
time. The network is a real graph, the search is Dijkstra, and the same result
is available as JSON from `/api/route`.

The interface is Arabic and right-to-left by default, with an English mode, and
it is built for a phone first.

![The planner on a desktop browser](docs/screenshot.png)

**بالعربية:** مخطط لمسارات مترو أنفاق القاهرة. تختار محطة البداية والنهاية،
فتحصل على أقصر طريق مع عدد المحطات ومحطات التحويل والزمن التقديري. الشبكة
مُنَمذَجة كرسم بياني، والبحث بخوارزمية ديكسترا، والنتيجة نفسها متاحة كـ JSON من
نقطة النهاية `/api/route`.

---

## Quick start

No dependencies, no build step, no accounts. Node 18 or newer.

```bash
node server.js          # http://127.0.0.1:3000
npm test                # 17 unit tests
npm run check           # validate the network data
```

`npm start` is the same as `node server.js`. Set `PORT` and `HOST` to change
where it listens.

Because the page only needs static files plus `data/metro.json`, the same
folder can be served by any static host. When the Node server is present the
interface calls the real API; when it is not, it runs the identical core module
in the browser and says so in the response panel.

---

## The data

| | |
| --- | --- |
| Lines in service | 3 — Line 1, Line 2, Line 3 |
| Distinct station locations | 84 |
| Station-line pairs | 89 |
| Interchanges | 5 — Sadat, Al Shohadaa, Gamal Abdel Nasser, Attaba, Cairo University |
| Data checked on | 2026-12-24 |

Sources, and what each one was used for:

- **Cairo Metro official operations pages** — [Line 1](https://www.cairometro.gov.eg/en/operations/1), [Line 2](https://www.cairometro.gov.eg/en/operations/2).
  Station counts, line lengths, and the published end-to-end journey times
  (Helwan–New El Marg 79 minutes, Shubra El Kheima–El Mounib 38 minutes) that
  the time model is calibrated against.
- **Cairo Governorate transport pages** — station sequences for the three lines.
- **Wikipedia, List of Cairo Metro stations** — Arabic and English station
  names, opening dates, and a cross-check of the station count.
- **OpenStreetMap (Overpass API)** — WGS84 coordinates for every station, and
  the Nile geometry used in the map background. ODbL.

### What is honest about it, and what is not

- **89 versus 84.** The operator's headline figure of 89 stations counts each
  station once per line. Five locations are served by two lines, so there are
  84 distinct places. The graph has 89 nodes, one per station-line pair, and
  the README says both numbers because both are true.
- **Line 3 is one line with two branches.** From Kit Kat it runs to Rod El
  Farag Corridor and, separately, to Cairo University. It is modelled as one
  line with two ordered segments that share the trunk, not as two lines, so a
  trip from Imbaba to Cairo University correctly reports zero interchanges.
- **Line 4 is not in the graph.** Its first phase is under construction and
  was expected to open around 2027–2028. Nothing about it is guessed at here;
  it is simply absent. Stations that only exist on paper are not shown on the
  map.
- **Journey times are estimates, not a timetable.** The operator publishes line
  lengths and end-to-end times, not per-hop times. The model below turns those
  into per-station times. The interface labels the number as an estimate
  ("دقيقة", minutes) rather than a departure time.
- **One station has two names in circulation.** The station between Ain Helwan
  and Wadi Hof appears as *Helwan University* (جامعة حلوان) in the operator's
  list and as *Capital University* in some references. The data uses the
  operator's name and keeps the other as `altNameEn`, so search finds both.

---

## The model

### A station is not a node. A platform is.

The naive graph has one node per station and one edge per adjacent pair. It
answers "how many stops", but it cannot answer "how many changes", because a
change and a ride look identical in it.

Here each node is a **(station, line)** pair:

```
node           "sadat|L2"          Sadat, on Line 2
ride edge      sadat|L2  ->  opera|L2        both directions, weighted by time
transfer edge  sadat|L2  ->  sadat|L1        both directions, weighted by the walk
```

That is what makes the transfer count a property of the path rather than a
guess made afterwards. `buildGraph` in `src/core/graph.js` produces 89 nodes
and 182 directed edges from the station lists: 172 ride edges and 10 transfer
edges (5 interchanges × 2 directions).

The graph is built from the line definitions, so it cannot drift out of sync
with the data. It throws rather than guessing: an unknown station id, a
duplicate id, a segment shorter than two stations, or a station with no
coordinates all stop the server at boot.

### Edge weights

A ride edge is the time to travel between two neighbouring stations:

```
hopMinutes = dwellMinutes + straightLineKm / runSpeedKmh * 60
```

`straightLineKm` is the great-circle distance between the two station
coordinates. The running speed is not guessed: for each line it is solved from
the operator's own figures, with a fixed 0.5 minute dwell per stop.

| Line | Length | End-to-end (operator) | Solved running speed | Model result |
| --- | --- | --- | --- | --- |
| Line 1 | 44.0 km | 79 min | 40.84 km/h | 79 min |
| Line 2 | 21.5 km | 38 min | 41.09 km/h | 38 min |
| Line 3 | 34.2 km | *not published* | 40.97 km/h (mean of the two above) | 59–61 min, **derived** |

Line 3 has no published end-to-end time that could be verified, so it borrows
the mean running speed of the two lines that do. Its journey time is therefore
derived, and the README and the data file both say so.

A transfer edge costs 4 minutes: walking between platforms plus an average
platform wait. That is an assumption, informed by the operator's 4 minute
headway on Line 1 and 2.75–3 minutes on Line 2, and it is stated as an
assumption rather than presented as measured.

---

## The algorithm

Dijkstra over the platform graph, with a binary min-heap and a lexicographic
label `{ minutes, transfers }`.

Two objectives, one algorithm:

- `mode=time` — minimise minutes, break ties on transfers.
- `mode=transfers` — minimise transfers, break ties on minutes.

Both are monotone in the same partial order, so plain Dijkstra is correct for
either; the second one is not a separate algorithm. Stale heap entries are
skipped on pop instead of doing a decrease-key, which is simpler and faster in
practice at this size.

**Complexity.** With a binary heap, O((V + E) log V) time and O(V) space, where
V is the number of platforms and E the number of directed edges. For this
network V = 89 and E = 182. A cross-city query from Maadi to Adly Mansour
reports `expanded: 89, relaxations: 181, computedInMs: ~1.6`.

**Why not A\*.** With 89 nodes the whole search is under two milliseconds, so a
heuristic would add a coordinate-projection dependency for no measurable gain.
The honest note is that Dijkstra is the right size for this graph, and A\* would
be the right choice at a city-wide multi-modal scale.

### Reading the result

The path is a list of edges. `src/core/router.js` folds consecutive ride edges
into legs, turns transfer edges into interchange records, and works out the
**terminus** a passenger should look for.

The terminus is not simply "the end of the line", because Line 3 branches. For
each leg, every segment of the line that contains both ends of the leg
contributes a terminus, and the leg reports all of them. A trip that ends before
the branch point correctly says both directions serve it; a trip past the branch
point names exactly one.

---

## The API

Read-only, no authentication, CORS open.

| Endpoint | Returns |
| --- | --- |
| `GET /api/health` | status and network statistics |
| `GET /api/network` | lines, stations, interchanges, data provenance |
| `GET /api/lines` | the three lines with their ordered stations |
| `GET /api/stations` | every station with coordinates and its lines |
| `GET /api/route?from=&to=&mode=` | the journey |

`from` and `to` accept a station id, an English name, or an Arabic name, so
`/api/route?from=السادات&to=adly-mansour` works as well as
`/api/route?from=sadat&to=adly-mansour`.

```bash
curl 'http://127.0.0.1:3000/api/route?from=maadi&to=adly-mansour'
```

```json
{
  "from": { "id": "maadi", "nameEn": "Maadi", "nameAr": "المعادي" },
  "to": { "id": "adly-mansour", "nameEn": "Adly Mansour", "nameAr": "عدلي منصور" },
  "totals": {
    "minutes": 68, "rideMinutes": 64, "transferMinutes": 4,
    "stops": 28, "transfers": 1, "distanceKm": 34.2, "lines": ["L1", "L3"]
  },
  "legs": [
    {
      "line": { "id": "L1", "nameEn": "Line 1", "color": "#E2001A" },
      "from": { "id": "maadi", "nameEn": "Maadi" },
      "to": { "id": "gamal-abdel-nasser", "nameEn": "Gamal Abdel Nasser" },
      "directions": [{ "id": "new-el-marg", "nameEn": "New El Marg" }],
      "stops": 9, "minutes": 21, "distanceKm": 11.4,
      "stations": [ "…" ]
    }
  ],
  "interchanges": [
    { "station": { "id": "gamal-abdel-nasser" }, "toLine": { "id": "L3" }, "minutes": 4 }
  ],
  "stats": { "nodes": 89, "edges": 182, "expanded": 89, "computedInMs": 1.6 }
}
```

The `stats` block is in the response on purpose: the algorithm's work is part of
the answer, not something you have to take on trust.

Errors are JSON with a code and a message — `400` for a missing or invalid
parameter, `404` for an unknown station, `409` when two stations are genuinely
disconnected (which cannot happen on this network, but the case exists).

---

## The interface

- **Arabic RTL by default**, English on one click. The layout uses CSS logical
  properties throughout, so it mirrors rather than being re-laid-out.
- **The map is a real map.** Station coordinates are WGS84 and projected with a
  cosine-scaled equirectangular projection, so shapes are right and the Nile
  sits where it belongs. Line paths follow the stations, not a hand-drawn
  schematic.
- **Labels are placed, not dumped.** A greedy pass tries eight anchor positions
  per station, keeps the first that collides with nothing already placed, and
  drops the rest. Priority decides who wins: the endpoints and interchanges
  first, then stations on the route, then the rest as the map is zoomed in.
- **Zoom keeps things the same size.** Zoom changes the SVG `viewBox`, and every
  stroke width, dot radius and label size is recomputed in user units from the
  live layout, so a line stays 5.6 px wide and a label 11.5 px at any zoom
  level. Zooming reveals more names instead of making the old ones bigger.
- **Selecting stations** works three ways: the two search boxes (which match
  Arabic or English, with diacritics and alef/ya variants normalised), tapping
  the map, and the shortcut chips. The map is also keyboard reachable.
- **The URL carries the state** — `?from=maadi&to=adly-mansour&mode=time&lang=en`
  is a shareable link to a route.

---

## Testing

`npm test` runs 17 tests on Node's built-in runner, with no test framework:

- the graph shape matches the published network (84 stations, 89 platforms, 5
  interchanges, 3 lines);
- every station is reachable from every other station (7 056 ordered pairs);
- a route is symmetric in time, stops and transfers;
- Line 1 end to end models the operator's 79 minutes and Line 2 its 38;
- interchange counting is exact, and the transfer happens at the right station;
- Line 3's two branches are one line, not two;
- the terminus naming follows the branch;
- fewest-transfers mode never transfers more than fastest mode;
- the fastest route's time matches an independent Bellman-Ford relaxation over
  the same edges, so the heap and the early exit are not fooling themselves;
- names resolve in English, Arabic and by id;
- the graph refuses broken data;
- haversine and the heap are correct on their own.

`npm run check` validates the data itself: coordinates inside Greater Cairo, no
dangling station ids, no hop longer than 6 km or shorter than 150 m, every
station on a line, and the modelled end-to-end time within 1.5 minutes of the
operator's published figure.

---

## Project layout

```
data/metro.json        the network: stations, lines, coordinates, provenance
data/nile.json         Nile geometry for the map background (ODbL)
src/core/geo.js        haversine and the map projection
src/core/graph.js      station+line -> platform graph, edge weights, validation
src/core/dijkstra.js   lexicographic Dijkstra with lazy deletion
src/core/router.js     journey assembly, terminus logic, the public facade
src/core/heap.js       binary min-heap
src/api/handler.js     the JSON endpoints
server.js              zero-dependency static + API server
index.html             the page
public/app.js          UI state, search, itinerary rendering, i18n
public/map.js          SVG map: projection, paths, labels, zoom, pan
public/styles.css      the design system, RTL-aware
test/router.test.js    the tests
scripts/check-data.js  the data check
```

The browser imports `src/core/*.js` directly. There is one copy of the routing
code, not a server copy and a client copy.

---

## Limits

- No fares. Cairo Metro fares are banded by station count and the current bands
  could not be verified from the operator, so the project does not show a
  number it cannot stand behind.
- No live service status, delays, or timetable.
- No accessibility routing (lifts, step-free access) — the data does not carry
  it.
- No Line 4, and no monorail or light rail interchange modelling beyond naming
  the connection at Adly Mansour.
- Walking, buses and microbus connections are out of scope.
- The time model is calibrated on two published figures. It is good to a couple
  of minutes across a whole line, not to the minute on one hop.
- The interface loads IBM Plex Sans Arabic from Google Fonts. It is free and
  needs no account, and the font stack falls back to system Arabic fonts if the
  network is unavailable, but the page is not fully offline-first.

## Licence

MIT for the code. Station coordinates and Nile geometry come from
OpenStreetMap contributors under ODbL; the station list is derived from the
sources listed above.
