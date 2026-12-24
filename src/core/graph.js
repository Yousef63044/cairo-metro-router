import { haversineKm } from './geo.js';

/**
 * The routing graph.
 *
 * A station is not a node. A *platform* is: the pair (station, line). That
 * choice is what makes the model honest, because riding and changing lines are
 * two different actions with two different costs.
 *
 *   node            = one station on one line      e.g. "sadat|L2"
 *   ride edge       = two neighbouring stations on the same line, both ways
 *   transfer edge   = two platforms of the same station, on different lines
 *
 * With a plain station graph you cannot tell a 12-stop ride from a 12-stop
 * ride with three changes, so the router could not compare them. Here the
 * transfer cost is a real edge, and the number of transfers is a property of
 * the path rather than something guessed afterwards.
 */

export const DEFAULT_TRANSFER_MINUTES = 4;

export const nodeId = (stationId, lineId) => `${stationId}|${lineId}`;

export class GraphError extends Error {}

export function buildGraph(data, options = {}) {
  const timeModel = data.meta?.timeModel ?? {};
  const transferMinutes =
    options.transferMinutes ?? timeModel.transferMinutes ?? DEFAULT_TRANSFER_MINUTES;

  if (!Array.isArray(data.stations) || data.stations.length === 0) {
    throw new GraphError('data.stations is empty');
  }
  if (!Array.isArray(data.lines) || data.lines.length === 0) {
    throw new GraphError('data.lines is empty');
  }

  const stations = new Map();
  for (const station of data.stations) {
    if (stations.has(station.id)) throw new GraphError(`duplicate station id: ${station.id}`);
    if (typeof station.lat !== 'number' || typeof station.lon !== 'number') {
      throw new GraphError(`station ${station.id} has no coordinates`);
    }
    stations.set(station.id, station);
  }

  const lines = new Map();
  const nodes = new Map();
  const adjacency = new Map();
  const edges = [];
  const stationLines = new Map();
  const seenRide = new Set();
  let rideEdges = 0;
  let transferEdges = 0;

  const ensureNode = (stationId, lineId) => {
    const id = nodeId(stationId, lineId);
    if (!nodes.has(id)) {
      nodes.set(id, { id, stationId, lineId });
      adjacency.set(id, []);
      if (!stationLines.has(stationId)) stationLines.set(stationId, []);
      stationLines.get(stationId).push(lineId);
    }
    return id;
  };

  const addEdge = (from, to, edge) => {
    const full = { ...edge, from, to };
    adjacency.get(from).push(full);
    edges.push(full);
    return full;
  };

  for (const line of data.lines) {
    if (lines.has(line.id)) throw new GraphError(`duplicate line id: ${line.id}`);
    if (!Array.isArray(line.segments) || line.segments.length === 0) {
      throw new GraphError(`line ${line.id} has no segments`);
    }
    const runSpeedKmh = line.runSpeedKmh ?? timeModel.commercialSpeedKmh ?? 41;
    const dwellMinutes = line.dwellMinutes ?? timeModel.dwellMinutes ?? 0.5;
    lines.set(line.id, { ...line, runSpeedKmh, dwellMinutes });

    for (const segment of line.segments) {
      if (segment.length < 2) throw new GraphError(`line ${line.id} has a segment shorter than 2 stations`);
      for (const stationId of segment) {
        if (!stations.has(stationId)) {
          throw new GraphError(`line ${line.id} references unknown station: ${stationId}`);
        }
        ensureNode(stationId, line.id);
      }
      for (let i = 0; i < segment.length - 1; i += 1) {
        const a = segment[i];
        const b = segment[i + 1];
        const key = `${line.id}:${a}>${b}`;
        if (seenRide.has(key)) continue;
        seenRide.add(key);
        const km = haversineKm(stations.get(a), stations.get(b));
        const minutes = dwellMinutes + (km / runSpeedKmh) * 60;
        const from = nodeId(a, line.id);
        const to = nodeId(b, line.id);
        addEdge(from, to, { kind: 'ride', lineId: line.id, minutes, km, hopStations: [a, b] });
        addEdge(to, from, { kind: 'ride', lineId: line.id, minutes, km, hopStations: [b, a] });
        rideEdges += 2;
      }
    }
  }

  for (const [stationId, lineIds] of stationLines) {
    if (lineIds.length < 2) continue;
    for (const fromLine of lineIds) {
      for (const toLine of lineIds) {
        if (fromLine === toLine) continue;
        addEdge(nodeId(stationId, fromLine), nodeId(stationId, toLine), {
          kind: 'transfer',
          lineId: toLine,
          stationId,
          minutes: transferMinutes,
          km: 0,
        });
        transferEdges += 1;
      }
    }
  }

  const interchanges = [...stationLines.entries()]
    .filter(([, lineIds]) => lineIds.length > 1)
    .map(([stationId, lineIds]) => ({ stationId, lineIds: [...lineIds] }))
    .sort((a, b) => a.stationId.localeCompare(b.stationId));

  return {
    stations,
    lines,
    nodes,
    edges,
    adjacency,
    stationLines,
    interchanges,
    transferMinutes,
    stats: {
      stations: stations.size,
      stationLinePairs: nodes.size,
      lines: lines.size,
      nodes: nodes.size,
      edges: edges.length,
      rideEdges,
      transferEdges,
      interchanges: interchanges.length,
    },
  };
}
