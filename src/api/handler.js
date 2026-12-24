/**
 * JSON API. Every endpoint is read-only and public: there is nothing to
 * authenticate against and nothing to write.
 *
 *   GET /api/health
 *   GET /api/network            lines, stations, interchanges, data provenance
 *   GET /api/lines              lines with their ordered stations
 *   GET /api/stations           every station with its coordinates
 *   GET /api/route?from=&to=    the shortest path, as a journey
 *       &mode=time|transfers    objective (default: time)
 */
import { MODES } from '../core/dijkstra.js';

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, HEAD, OPTIONS',
  'access-control-allow-headers': 'content-type',
};

export function sendJson(res, status, body, extraHeaders = {}) {
  const payload = JSON.stringify(body, null, 2);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(payload),
    'cache-control': 'no-store',
    ...CORS,
    ...extraHeaders,
  });
  res.end(payload);
}

export function sendError(res, status, code, message, extra = {}) {
  sendJson(res, status, { error: { code, message, ...extra } });
}

export function createApiHandler(network) {
  return function handle(req, res, url) {
    const path = url.pathname.replace(/\/+$/, '') || '/api';

    if (req.method === 'OPTIONS') {
      res.writeHead(204, CORS);
      res.end();
      return true;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      sendError(res, 405, 'method-not-allowed', `${req.method} is not supported; this API is read-only.`);
      return true;
    }

    if (path === '/api' || path === '/api/health') {
      sendJson(res, 200, {
        status: 'ok',
        name: network.graph.stats.lines + ' lines',
        stats: network.graph.stats,
        dataVerifiedOn: network.networkSummary().meta.verifiedOn,
        endpoints: ['/api/network', '/api/lines', '/api/stations', '/api/route?from=&to=&mode='],
      });
      return true;
    }

    if (path === '/api/network') {
      sendJson(res, 200, network.networkSummary());
      return true;
    }

    if (path === '/api/lines') {
      sendJson(res, 200, { count: network.graph.stats.lines, lines: network.networkSummary().lines });
      return true;
    }

    if (path === '/api/stations') {
      const summary = network.networkSummary();
      sendJson(res, 200, { count: summary.stations.length, stations: summary.stations });
      return true;
    }

    if (path === '/api/route') {
      const from = url.searchParams.get('from');
      const to = url.searchParams.get('to');
      const mode = url.searchParams.get('mode') ?? 'time';

      if (!from || !to) {
        sendError(res, 400, 'missing-parameter', 'Both "from" and "to" are required, as a station id or a station name in English or Arabic.', {
          example: '/api/route?from=sadat&to=adly-mansour',
        });
        return true;
      }
      if (!MODES.includes(mode)) {
        sendError(res, 400, 'invalid-mode', `"mode" must be one of: ${MODES.join(', ')}.`);
        return true;
      }

      const result = network.planRoute(from, to, { mode });
      if (!result.ok) {
        sendError(res, result.code === 'no-route' ? 409 : 404, result.code, result.message);
        return true;
      }
      sendJson(res, 200, result.route);
      return true;
    }

    sendError(res, 404, 'not-found', `No API route for ${path}.`, {
      endpoints: ['/api/network', '/api/lines', '/api/stations', '/api/route?from=&to=&mode='],
    });
    return true;
  };
}
