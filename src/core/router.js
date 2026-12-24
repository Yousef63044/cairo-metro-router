import { buildGraph, nodeId } from './graph.js';
import { shortestPath } from './dijkstra.js';

/**
 * Turns a station pair into a journey: legs to ride, interchanges to walk
 * through, and the totals a passenger actually cares about.
 */

const round1 = (n) => Math.round(n * 10) / 10;

export function createNetwork(data, options = {}) {
  const graph = buildGraph(data, options);
  const stationById = graph.stations;

  /** Resolve an id, an English name or an Arabic name to a station id. */
  function resolveStation(query) {
    if (typeof query !== 'string' || query.trim() === '') return null;
    const raw = query.trim();
    if (stationById.has(raw)) return raw;
    const needle = raw.toLowerCase();
    for (const station of stationById.values()) {
      if (station.nameEn.toLowerCase() === needle) return station.id;
      if (station.shortEn && station.shortEn.toLowerCase() === needle) return station.id;
      if (station.nameAr === raw) return station.id;
    }
    for (const station of stationById.values()) {
      if (station.nameEn.toLowerCase().includes(needle)) return station.id;
      if (station.nameAr.includes(raw)) return station.id;
    }
    return null;
  }

  function publicStation(stationId) {
    const station = stationById.get(stationId);
    return {
      id: station.id,
      nameEn: station.nameEn,
      nameAr: station.nameAr,
      shortEn: station.shortEn ?? null,
      lat: station.lat,
      lon: station.lon,
      lines: [...(graph.stationLines.get(stationId) ?? [])],
      interchange: (graph.stationLines.get(stationId) ?? []).length > 1,
    };
  }

  /**
   * Which terminus (or termini) should a passenger look for?
   *
   * A leg is valid for a terminus T when some segment of the line contains
   * both ends of the leg and runs from the boarding station toward T. Line 3
   * has two western branches, so a leg that ends before the branch point is
   * served by trains going to either branch and both must be named. Returning
   * a list keeps that honest instead of picking one at random.
   */
  function directionsOf(lineId, fromStationId, toStationId) {
    const line = graph.lines.get(lineId);
    const termini = [];
    for (const segment of line.segments) {
      const a = segment.indexOf(fromStationId);
      const b = segment.indexOf(toStationId);
      if (a === -1 || b === -1) continue;
      const terminusId = b > a ? segment[segment.length - 1] : segment[0];
      if (!termini.includes(terminusId)) termini.push(terminusId);
    }
    if (termini.length === 0) return [publicStation(toStationId)];
    return termini.map(publicStation);
  }

  function planRoute(fromQuery, toQuery, options = {}) {
    const started = performance.now();
    const mode = options.mode === 'transfers' ? 'transfers' : 'time';
    const fromId = resolveStation(fromQuery);
    const toId = resolveStation(toQuery);
    if (!fromId) return { ok: false, code: 'unknown-origin', message: `Unknown station: ${fromQuery}` };
    if (!toId) return { ok: false, code: 'unknown-destination', message: `Unknown station: ${toQuery}` };

    const from = publicStation(fromId);
    const to = publicStation(toId);

    if (fromId === toId) {
      return {
        ok: true,
        route: {
          from,
          to,
          mode,
          sameStation: true,
          legs: [],
          interchanges: [],
          totals: { minutes: 0, stops: 0, transfers: 0, lines: [] },
          stats: { ...graph.stats, expanded: 0, relaxations: 0, computedInMs: round1(performance.now() - started) },
        },
      };
    }

    const sources = (graph.stationLines.get(fromId) ?? []).map((lineId) => nodeId(fromId, lineId));
    const search = shortestPath(graph, { sources, targetStationId: toId, mode });
    if (!search.found) {
      return { ok: false, code: 'no-route', message: `No route from ${from.nameEn} to ${to.nameEn}` };
    }

    const legs = [];
    const interchanges = [];
    let current = null;

    for (const edge of search.edges) {
      if (edge.kind === 'ride') {
        if (!current) {
          const [boardStation] = edge.hopStations;
          current = {
            lineId: edge.lineId,
            line: graph.lines.get(edge.lineId),
            boardStationId: boardStation,
            alightStationId: boardStation,
            stops: 0,
            minutes: 0,
            km: 0,
            stations: [boardStation],
          };
        }
        current.stops += 1;
        current.minutes += edge.minutes;
        current.km += edge.km;
        const [, alight] = edge.hopStations;
        current.alightStationId = alight;
        current.stations.push(alight);
      } else if (current) {
        const line = graph.lines.get(edge.lineId);
        legs.push({ ...current, directions: directionsOf(current.lineId, current.boardStationId, current.alightStationId) });
        interchanges.push({
          station: publicStation(edge.stationId),
          fromLine: graph.lines.get(current.lineId),
          toLine: line,
          minutes: edge.minutes,
        });
        current = null;
      }
    }
    if (current) {
      legs.push({ ...current, directions: directionsOf(current.lineId, current.boardStationId, current.alightStationId) });
    }

    const rideMinutes = legs.reduce((sum, leg) => sum + leg.minutes, 0);
    const transferMinutes = interchanges.reduce((sum, item) => sum + item.minutes, 0);
    // Round each part once so the numbers on screen always add up.
    const shownRide = legs.reduce((sum, leg) => sum + Math.round(leg.minutes), 0);
    const shownTransfer = interchanges.reduce((sum, item) => sum + Math.round(item.minutes), 0);

    const shape = (leg) => ({
      line: { id: leg.line.id, code: leg.line.code, nameEn: leg.line.nameEn, nameAr: leg.line.nameAr, color: leg.line.color },
      from: publicStation(leg.boardStationId),
      to: publicStation(leg.alightStationId),
      directions: leg.directions,
      direction: leg.directions[0],
      stops: leg.stops,
      minutes: Math.round(leg.minutes),
      distanceKm: round1(leg.km),
      stations: leg.stations.map(publicStation),
    });

    return {
      ok: true,
      route: {
        from,
        to,
        mode,
        sameStation: false,
        legs: legs.map(shape),
        interchanges: interchanges.map((item) => ({
          station: item.station,
          fromLine: { id: item.fromLine.id, code: item.fromLine.code, nameEn: item.fromLine.nameEn, nameAr: item.fromLine.nameAr, color: item.fromLine.color },
          toLine: { id: item.toLine.id, code: item.toLine.code, nameEn: item.toLine.nameEn, nameAr: item.toLine.nameAr, color: item.toLine.color },
          minutes: item.minutes,
        })),
        totals: {
          minutes: shownRide + shownTransfer,
          rideMinutes: shownRide,
          transferMinutes: shownTransfer,
          exactMinutes: round1(rideMinutes + transferMinutes),
          stops: legs.reduce((sum, leg) => sum + leg.stops, 0),
          transfers: interchanges.length,
          distanceKm: round1(legs.reduce((sum, leg) => sum + leg.km, 0)),
          lines: legs.map((leg) => leg.line.id),
        },
        stats: {
          ...graph.stats,
          mode,
          transferMinutes: graph.transferMinutes,
          expanded: search.stats.expanded,
          relaxations: search.stats.relaxations,
          computedInMs: round1(performance.now() - started),
        },
      },
    };
  }

  function networkSummary() {
    return {
      meta: data.meta,
      stats: graph.stats,
      lines: [...graph.lines.values()].map((line) => ({
        id: line.id,
        code: line.code,
        nameEn: line.nameEn,
        nameAr: line.nameAr,
        color: line.color,
        textColor: line.textColor ?? '#FFFFFF',
        lengthKm: line.lengthKm,
        endToEndMinutes: line.endToEndMinutes,
        endToEndSource: line.endToEndSource,
        stations: line.segments.flat().filter((id, i, all) => all.indexOf(id) === i).map(publicStation),
      })),
      stations: [...graph.stations.values()].map((station) => publicStation(station.id)),
      interchanges: graph.interchanges.map((item) => publicStation(item.stationId)),
    };
  }

  return { graph, resolveStation, planRoute, publicStation, networkSummary };
}
