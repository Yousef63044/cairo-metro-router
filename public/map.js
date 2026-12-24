import { makeProjection } from '../src/core/geo.js';

const NS = 'http://www.w3.org/2000/svg';
const ZOOMS = [1, 1.45, 2, 2.8, 3.8];

/** Sizes in CSS pixels. They are converted to user units on every zoom so a
 *  line stays 5.6 px wide whether you are looking at the whole city or one
 *  interchange, the way a real map behaves. */
const PX = {
  nile: 15,
  casing: 9.6,
  line: 5.6,
  routeHalo: 13,
  route: 7.2,
  dot: 2.5,
  dotInterchange: 3.3,
  endpoint: 5.6,
  endpointCore: 2.1,
  hit: 12,
};

const el = (name, attrs = {}) => {
  const node = document.createElementNS(NS, name);
  for (const [key, value] of Object.entries(attrs)) {
    if (value !== null && value !== undefined) node.setAttribute(key, String(value));
  }
  return node;
};

export function createMap(svg, options) {
  const { data, nile = [], onSelect } = options;

  const stations = data.stations;
  const lineById = new Map(data.lines.map((l) => [l.id, l]));
  const stationLines = new Map();
  const terminals = new Set();
  for (const line of data.lines) {
    for (const segment of line.segments) {
      for (const id of segment) {
        if (!stationLines.has(id)) stationLines.set(id, new Set());
        stationLines.get(id).add(line.id);
      }
      terminals.add(segment[0]);
      terminals.add(segment[segment.length - 1]);
    }
  }

  const projection = makeProjection(stations, { width: 1000, padding: 40 });
  const { width: W, height: H } = projection;
  const point = new Map(stations.map((s) => [s.id, projection.project(s)]));

  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);

  const defs = el('defs');
  const clip = el('clipPath', { id: 'map-frame' });
  clip.append(el('rect', { x: -4000, y: -4000, width: W + 8000, height: H + 8000 }));
  defs.append(clip);
  svg.append(defs);

  const gNile = el('g', { 'clip-path': 'url(#map-frame)' });
  const gLines = el('g', { class: 'lines' });
  const gRoute = el('g', { class: 'route' });
  const gStations = el('g', { class: 'stations' });
  const gLabels = el('g', { class: 'labels' });
  svg.append(gNile, gLines, gRoute, gStations, gLabels);

  // Elements whose geometry is expressed in screen pixels, rescaled on zoom.
  const scaled = [];
  const track = (node, kind, base) => {
    scaled.push({ node, kind, base });
    return node;
  };

  // --- Nile ---------------------------------------------------------------
  if (nile.length > 1) {
    const pts = nile.map(([lon, lat]) => projection.project({ lon, lat }));
    const d = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
    gNile.append(track(el('path', { class: 'nile', d }), 'stroke', PX.nile));
  }

  // --- lines --------------------------------------------------------------
  const pathFor = (ids) =>
    ids
      .map((id, i) => {
        const p = point.get(id);
        return `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`;
      })
      .join(' ');

  for (const line of data.lines) {
    for (const segment of line.segments) {
      const d = pathFor(segment);
      gLines.append(track(el('path', { class: 'line-casing', d }), 'stroke', PX.casing));
      gLines.append(track(el('path', { class: 'line-path', d, stroke: line.color }), 'stroke', PX.line));
    }
  }

  // --- station dots -------------------------------------------------------
  const dotByStation = new Map();
  for (const station of stations) {
    const p = point.get(station.id);
    const lineIds = [...(stationLines.get(station.id) ?? [])];
    const isInterchange = lineIds.length > 1;
    const colour = isInterchange ? '#14181f' : (lineById.get(lineIds[0])?.color ?? '#14181f');

    const group = el('g', { class: 'station-g', tabindex: '0', role: 'button', 'data-station': station.id });
    group.setAttribute('aria-label', station.nameAr);

    const dot = el('circle', {
      class: `station-dot${isInterchange ? ' is-interchange' : ''}`,
      cx: p.x,
      cy: p.y,
      stroke: colour,
    });
    const hit = el('circle', { class: 'station-hit', cx: p.x, cy: p.y });
    group.append(dot, hit);
    group.addEventListener('click', () => {
      if (suppressClick) return;
      onSelect?.(station.id);
    });
    group.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        onSelect?.(station.id);
      }
    });
    gStations.append(group);
    dotByStation.set(station.id, { dot, hit, isInterchange });
    scaled.push({ node: hit, kind: 'radius', base: PX.hit });
    scaled.push({ node: dot, kind: 'stroke', base: 1.7 });
  }

  // --- label placement ----------------------------------------------------
  const boxes = [];

  function placeLabels(entries, fontSize, u, view) {
    gLabels.replaceChildren();
    boxes.length = 0;
    const pad = Math.max(3.5 * u, 3);
    for (const station of stations) {
      const p = point.get(station.id);
      boxes.push({ x1: p.x - pad, y1: p.y - pad, x2: p.x + pad, y2: p.y + pad });
    }
    const overlaps = (box) => boxes.some((b) => !(box.x2 < b.x1 || box.x1 > b.x2 || box.y2 < b.y1 || box.y1 > b.y2));
    const gap = 7 * u;

    for (const entry of entries) {
      const p = point.get(entry.id);
      const size = entry.priority === 0 ? fontSize * 1.06 : fontSize;
      const w = entry.text.length * size * 0.56 + 4 * u;
      const h = size * 1.2;
      const candidates = [
        { x: p.x + gap + w / 2, y: p.y + size * 0.36 },
        { x: p.x - gap - w / 2, y: p.y + size * 0.36 },
        { x: p.x, y: p.y - gap - h / 2 },
        { x: p.x, y: p.y + gap + h / 2 },
        { x: p.x + gap + w / 2, y: p.y - gap - h / 2 + size * 0.3 },
        { x: p.x - gap - w / 2, y: p.y - gap - h / 2 + size * 0.3 },
        { x: p.x + gap + w / 2, y: p.y + gap + h / 2 },
        { x: p.x - gap - w / 2, y: p.y + gap + h / 2 },
      ];
      for (const c of candidates) {
        const box = { x1: c.x - w / 2, y1: c.y - h / 2, x2: c.x + w / 2, y2: c.y + h / 2 };
        if (box.x1 < view.x + 3 || box.x2 > view.x + view.w - 3) continue;
        if (box.y1 < view.y + 3 || box.y2 > view.y + view.h - 3) continue;
        if (overlaps(box)) continue;
        boxes.push(box);
        const text = el('text', {
          class: `station-label${entry.priority === 0 ? ' is-strong' : ''}${entry.cls ?? ''}`,
          x: c.x,
          y: c.y,
          'font-size': size.toFixed(2),
          'stroke-width': (size * 0.26).toFixed(2),
          'text-anchor': 'middle',
          'dominant-baseline': 'middle',
        });
        text.textContent = entry.text;
        gLabels.append(text);
        break;
      }
    }
  }

  // --- state --------------------------------------------------------------
  const state = {
    zoomIndex: 0,
    fromId: null,
    toId: null,
    route: null,
    routeKey: null,
    lang: 'ar',
    center: { x: W / 2, y: H / 2 },
    u: 1,
  };
  let suppressClick = false;

  const labelFor = (station) =>
    state.lang === 'ar' ? station.nameAr : (station.shortEn ?? station.nameEn);

  function viewBox() {
    const zoom = ZOOMS[state.zoomIndex];
    const w = W / zoom;
    const h = H / zoom;
    const x = Math.max(0, Math.min(W - w, state.center.x - w / 2));
    const y = Math.max(0, Math.min(H - h, state.center.y - h / 2));
    return { x, y, w, h, zoom };
  }

  /** One user unit in screen pixels, measured from the live layout. */
  function measureUnit(view) {
    const rect = svg.getBoundingClientRect();
    if (!rect.width) return 1 / 0.4;
    return view.w / rect.width;
  }

  function applyScale() {
    const view = viewBox();
    const u = measureUnit(view);
    state.u = u;
    for (const item of scaled) {
      if (item.kind === 'stroke') item.node.setAttribute('stroke-width', (item.base * u).toFixed(2));
      else item.node.setAttribute('r', (item.base * u).toFixed(2));
    }
  }

  function applyView() {
    const view = viewBox();
    svg.setAttribute('viewBox', `${view.x.toFixed(1)} ${view.y.toFixed(1)} ${view.w.toFixed(1)} ${view.h.toFixed(1)}`);
    svg.classList.toggle('is-zoomed', ZOOMS[state.zoomIndex] > 1.01);
    applyScale();
    drawRoute();
    drawLabels();
  }

  function drawRoute() {
    gRoute.replaceChildren();
    for (let i = scaled.length - 1; i >= 0; i -= 1) {
      if (scaled[i].route) scaled.splice(i, 1);
    }
    const u = state.u;
    const active = Boolean(state.route && state.route.legs?.length);
    gLines.classList.toggle('dimmed', active);

    if (active) {
      for (const leg of state.route.legs) {
        const d = pathFor(leg.stations.map((s) => s.id));
        const halo = el('path', { class: 'route-halo', d, 'stroke-width': (PX.routeHalo * u).toFixed(2) });
        const line = el('path', { class: 'route-path', d, stroke: leg.line.color, 'stroke-width': (PX.route * u).toFixed(2) });
        gRoute.append(halo, line);
      }
    }

    const onRoute = new Set();
    if (active) for (const leg of state.route.legs) for (const s of leg.stations) onRoute.add(s.id);

    for (const [id, rec] of dotByStation) {
      const isEndpoint = id === state.fromId || id === state.toId;
      rec.dot.style.opacity = active && !onRoute.has(id) ? '0.35' : '1';
      const base = rec.isInterchange ? PX.dotInterchange : PX.dot;
      rec.dot.setAttribute('r', ((isEndpoint ? PX.endpoint : base) * u).toFixed(2));
    }

    for (const id of [state.fromId, state.toId]) {
      if (!id) continue;
      const p = point.get(id);
      gRoute.append(el('circle', { class: 'endpoint-ring', cx: p.x, cy: p.y, r: (PX.endpoint * u).toFixed(2), 'stroke-width': (1.8 * u).toFixed(2) }));
      gRoute.append(el('circle', { class: 'endpoint-core', cx: p.x, cy: p.y, r: (PX.endpointCore * u).toFixed(2) }));
    }
  }

  function drawLabels() {
    const u = state.u;
    const rect = svg.getBoundingClientRect();
    const labelPx = rect.width && rect.width < 560 ? 11.5 : 13;
    const fontSize = labelPx * u;
    const view = viewBox();
    const showMinor = view.zoom >= 1.25;
    const onRoute = new Set();
    if (state.route?.legs) for (const leg of state.route.legs) for (const s of leg.stations) onRoute.add(s.id);

    const entries = [];
    for (const station of stations) {
      const lineIds = stationLines.get(station.id) ?? new Set();
      let priority;
      let cls = '';
      if (station.id === state.fromId || station.id === state.toId) {
        priority = 0;
        cls = ' is-endpoint';
      } else if (lineIds.size > 1 || terminals.has(station.id)) {
        priority = 0;
      } else if (onRoute.has(station.id)) {
        priority = 1;
        cls = ' is-route';
      } else {
        const p = point.get(station.id);
        let neighbours = 0;
        for (const other of stations) {
          if (other.id === station.id) continue;
          const q = point.get(other.id);
          if (Math.hypot(q.x - p.x, q.y - p.y) < 60) neighbours += 1;
        }
        priority = neighbours < 3 ? 2 : 3;
      }
      if (priority > 1 && !showMinor) continue;
      entries.push({ id: station.id, text: labelFor(station), priority, cls });
    }
    entries.sort((a, b) => a.priority - b.priority || a.text.length - b.text.length);
    placeLabels(entries, fontSize, u, view);
  }

  function routeBox() {
    if (!state.route?.legs?.length) return null;
    let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
    for (const leg of state.route.legs) {
      for (const s of leg.stations) {
        const p = point.get(s.id);
        x1 = Math.min(x1, p.x); y1 = Math.min(y1, p.y);
        x2 = Math.max(x2, p.x); y2 = Math.max(y2, p.y);
      }
    }
    return { x1, y1, x2, y2, w: x2 - x1, h: y2 - y1 };
  }

  function autoZoomForRoute() {
    const box = routeBox();
    if (!box) return;
    state.center = { x: (box.x1 + box.x2) / 2, y: (box.y1 + box.y2) / 2 };
    const need = Math.min(W / Math.max(box.w, 30), H / Math.max(box.h, 30)) * 0.42;
    let index = 0;
    for (let i = ZOOMS.length - 2; i >= 0; i -= 1) {
      if (ZOOMS[i] <= need) { index = i; break; }
    }
    state.zoomIndex = index;
  }

  // --- drag to pan (only when zoomed) -------------------------------------
  let drag = null;
  svg.addEventListener('pointerdown', (event) => {
    if (ZOOMS[state.zoomIndex] <= 1.01) return;
    drag = { x: event.clientX, y: event.clientY, cx: state.center.x, cy: state.center.y, moved: false };
    svg.setPointerCapture(event.pointerId);
  });
  svg.addEventListener('pointermove', (event) => {
    if (!drag) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    if (Math.abs(dx) > 4 || Math.abs(dy) > 4) drag.moved = true;
    const perPx = state.u;
    state.center = { x: drag.cx - dx * perPx, y: drag.cy - dy * perPx };
    applyView();
  });
  const endDrag = () => {
    if (drag?.moved) {
      suppressClick = true;
      setTimeout(() => { suppressClick = false; }, 0);
    }
    drag = null;
  };
  svg.addEventListener('pointerup', endDrag);
  svg.addEventListener('pointercancel', endDrag);

  if (typeof ResizeObserver !== 'undefined') {
    new ResizeObserver(() => applyView()).observe(svg);
  } else {
    addEventListener('resize', () => applyView());
  }

  applyView();

  return {
    setLang(lang) {
      state.lang = lang;
      svg.setAttribute('aria-label', lang === 'ar' ? 'خريطة مترو القاهرة' : 'Cairo Metro map');
      drawLabels();
    },
    setEndpoints({ fromId, toId }) {
      state.fromId = fromId ?? null;
      state.toId = toId ?? null;
      drawRoute();
      drawLabels();
    },
    setRoute(route) {
      const key = route?.legs?.length ? `${route.from.id}>${route.to.id}` : null;
      const changed = key !== state.routeKey;
      state.routeKey = key;
      state.route = route ?? null;
      if (changed && key) autoZoomForRoute();
      applyView();
    },
    zoomBy(delta) {
      const next = Math.min(ZOOMS.length - 1, Math.max(0, state.zoomIndex + delta));
      if (next === state.zoomIndex) return;
      state.zoomIndex = next;
      const box = routeBox();
      if (box && next > 0) state.center = { x: (box.x1 + box.x2) / 2, y: (box.y1 + box.y2) / 2 };
      applyView();
    },
    fit() {
      state.zoomIndex = 0;
      state.center = { x: W / 2, y: H / 2 };
      applyView();
    },
    get zoom() {
      return ZOOMS[state.zoomIndex];
    },
  };
}
