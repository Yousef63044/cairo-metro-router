import { MinHeap } from './heap.js';

/**
 * Dijkstra over the platform graph, with a lexicographic label.
 *
 * A label is { minutes, transfers }. Two objectives are supported:
 *
 *   time      minimise minutes, break ties on transfers
 *   transfers minimise transfers, break ties on minutes
 *
 * Both are monotone in the same partial order, so plain Dijkstra is correct
 * for either; there is no need for a second algorithm. Labels are compared
 * lexicographically and stale heap entries are skipped on pop (lazy deletion),
 * which is simpler and faster in practice than a decrease-key.
 */

export const MODES = ['time', 'transfers'];

const comparators = {
  time: (a, b) => a.minutes - b.minutes || a.transfers - b.transfers,
  transfers: (a, b) => a.transfers - b.transfers || a.minutes - b.minutes,
};

export function shortestPath(graph, { sources, targetStationId, mode = 'time' }) {
  const compare = comparators[mode];
  if (!compare) throw new Error(`unknown mode: ${mode}`);

  const best = new Map();
  const previous = new Map();
  const heap = new MinHeap((a, b) => compare(a.label, b.label));
  let expanded = 0;
  let relaxations = 0;

  for (const source of sources) {
    const label = { minutes: 0, transfers: 0 };
    best.set(source, label);
    heap.push({ node: source, label });
  }

  let found = null;
  while (heap.size > 0) {
    const current = heap.pop();
    const known = best.get(current.node);
    if (!known || compare(current.label, known) > 0) continue; // stale entry
    expanded += 1;

    const { stationId } = graph.nodes.get(current.node);
    if (stationId === targetStationId) {
      found = current;
      break;
    }

    for (const edge of graph.adjacency.get(current.node)) {
      const candidate = {
        minutes: current.label.minutes + edge.minutes,
        transfers: current.label.transfers + (edge.kind === 'transfer' ? 1 : 0),
      };
      const incumbent = best.get(edge.to);
      relaxations += 1;
      if (incumbent && compare(candidate, incumbent) >= 0) continue;
      best.set(edge.to, candidate);
      previous.set(edge.to, { node: current.node, edge });
      heap.push({ node: edge.to, label: candidate });
    }
  }

  if (!found) return { found: false, path: [], edges: [], label: null, stats: { expanded, relaxations } };

  const path = [found.node];
  const pathEdges = [];
  let cursor = found.node;
  while (previous.has(cursor)) {
    const step = previous.get(cursor);
    pathEdges.push(step.edge);
    path.unshift(step.node);
    cursor = step.node;
  }
  pathEdges.reverse();

  return { found: true, path, edges: pathEdges, label: found.label, stats: { expanded, relaxations } };
}
