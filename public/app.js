import { createNetwork } from '../src/core/router.js';
import { createMap } from './map.js';

/* ------------------------------------------------------------------ i18n */

const STRINGS = {
  ar: {
    appTitle: 'مترو القاهرة',
    appSubtitle: 'مخطط المسارات',
    from: 'من',
    to: 'إلى',
    go: 'اعرض المسار',
    placeholder: 'اكتب اسم المحطة',
    modeFastest: 'الأسرع',
    modeFewest: 'أقل تحويلات',
    fit: 'ملاءمة',
    mapHint: 'اضغط على أي محطة في الخريطة لاختيارها.',
    sourcesTitle: 'المصادر',
    aboutTitle: 'عن المشروع',
    aboutBody:
      'الشبكة هنا مُنمذجة كرسم بياني: كل محطة على كل خط عقدة، وكل انتقال بين محطتين حافة بوزن زمني، وكل تحويل بين خطين حافة مستقلة. المسار يُحسب بخوارزمية ديكسترا، ويُعرض نفسه من خلال واجهة JSON على المسار /api/route.',
    minutes: ['دقيقة', 'دقيقتان', 'دقائق', 'دقيقة'],
    stops: ['محطة', 'محطتان', 'محطات', 'محطة'],
    transfers: ['تحويل', 'تحويلان', 'تحويلات', 'تحويل'],
    board: 'اركب من',
    alight: 'انزل في',
    towards: 'اتجاه',
    orTowards: 'أو',
    changeAt: 'تحويل في',
    changeTo: 'إلى',
    otherStops: (n) => `و${n} محطة أخرى`,
    showAll: 'عرض كل المحطات',
    showLess: 'طيّ القائمة',
    noRoute: 'لا يوجد مسار بين المحطتين.',
    pickBoth: 'اختر محطتين لعرض المسار.',
    sameStation: 'المحطة نفسها: لا حاجة لمسار.',
    apiTitle: 'استجابة الـ API',
    apiLocal: 'محسوبة محليًا بنفس وحدة النواة، لأن الصفحة تُقدَّم كملف ثابت.',
    apiRemote: 'مأخوذة من نقطة النهاية /api/route على الخادم.',
    interchanges: 'محطات تبادلية',
    stations: 'محطة',
    lines: 'خطوط',
    dataDate: 'البيانات مُتحقَّق منها',
    legendInterchange: 'تبادلية',
    chips: [
      ['helwan', 'new-el-marg'],
      ['maadi', 'adly-mansour'],
      ['el-mounib', 'shubra-el-kheima'],
      ['giza', 'cairo-university'],
    ],
  },
  en: {
    appTitle: 'Cairo Metro',
    appSubtitle: 'Route planner',
    from: 'From',
    to: 'To',
    go: 'Show route',
    placeholder: 'Search a station',
    modeFastest: 'Fastest',
    modeFewest: 'Fewest changes',
    fit: 'Fit',
    mapHint: 'Tap any station on the map to select it.',
    sourcesTitle: 'Sources',
    aboutTitle: 'About',
    aboutBody:
      'The network is modelled as a graph: every station on every line is a node, every adjacent pair is a timed edge, and every change between two lines is its own edge. Routes come from Dijkstra, and the same result is served as JSON at /api/route.',
    minutes: ['minute', 'minutes', 'minutes', 'minutes'],
    stops: ['stop', 'stops', 'stops', 'stops'],
    transfers: ['change', 'changes', 'changes', 'changes'],
    board: 'Board at',
    alight: 'Get off at',
    towards: 'towards',
    orTowards: 'or',
    changeAt: 'Change at',
    changeTo: 'to',
    otherStops: (n) => `and ${n} more stops`,
    showAll: 'Show every station',
    showLess: 'Collapse',
    noRoute: 'No route between these two stations.',
    pickBoth: 'Pick two stations to see a route.',
    sameStation: 'Same station: nothing to ride.',
    apiTitle: 'API response',
    apiLocal: 'Computed locally by the same core module, because this page is served as a static file.',
    apiRemote: 'Returned by the server at /api/route.',
    interchanges: 'interchanges',
    stations: 'stations',
    lines: 'lines',
    dataDate: 'Data verified',
    legendInterchange: 'interchange',
    chips: [
      ['helwan', 'new-el-marg'],
      ['maadi', 'adly-mansour'],
      ['el-mounib', 'shubra-el-kheima'],
      ['giza', 'cairo-university'],
    ],
  },
};

let lang = 'ar';
const t = (key) => STRINGS[lang][key];

/** Arabic counts are not singular/plural: they are four cases. */
function count(n, forms) {
  if (n === 1) return forms[0];
  if (n === 2) return forms[1];
  if (n >= 3 && n <= 10) return forms[2];
  return forms[3];
}

const normalize = (value) =>
  value
    .replace(/[\u064B-\u0652\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

/* ------------------------------------------------------------------ boot */

const state = { from: null, to: null, mode: 'time', route: null, source: 'local' };

const els = {
  fromInput: document.getElementById('fromInput'),
  toInput: document.getElementById('toInput'),
  form: document.getElementById('plannerForm'),
  swap: document.getElementById('swapBtn'),
  result: document.getElementById('result'),
  chips: document.getElementById('quickChips'),
  legend: document.getElementById('legend'),
  sources: document.getElementById('sourceList'),
  footMeta: document.getElementById('footMeta'),
  langBtn: document.getElementById('langBtn'),
  zoomIn: document.getElementById('zoomIn'),
  zoomOut: document.getElementById('zoomOut'),
  zoomFit: document.getElementById('zoomFit'),
};

const [data, nile] = await Promise.all([
  fetch(new URL('../data/metro.json', import.meta.url)).then((r) => {
    if (!r.ok) throw new Error('could not load data/metro.json');
    return r.json();
  }),
  fetch(new URL('../data/nile.json', import.meta.url)).then((r) => (r.ok ? r.json() : [])).catch(() => []),
]);

const network = createNetwork(data);
const stationById = new Map(data.stations.map((s) => [s.id, s]));

const name = (station) =>
  lang === 'ar' ? station.nameAr : (station.shortEn ?? station.nameEn);

/* --------------------------------------------------------------- pickers */

function makePicker(root, input, list, onPick) {
  let activeIndex = -1;
  let matches = [];

  const close = () => {
    list.hidden = true;
    input.setAttribute('aria-expanded', 'false');
    activeIndex = -1;
    root.querySelector('.picker-clear').hidden = !input.value;
  };

  const open = (query) => {
    const q = normalize(query);
    const pool = data.stations
      .map((station) => {
        const names = [station.nameEn, station.nameAr, station.shortEn ?? '', station.altNameEn ?? ''];
        const normalised = names.map((n) => normalize(n));
        const primary = normalised[0];
        const hit = q === '' ? 2 : primary.startsWith(q) ? 0 : normalised.some((n) => n.startsWith(q)) ? 1 : normalised.some((n) => n.includes(q)) ? 2 : 9;
        return { station, hit };
      })
      .filter((entry) => entry.hit < 9)
      .sort((a, b) => a.hit - b.hit || a.station.nameEn.localeCompare(b.station.nameEn))
      .slice(0, 40)
      .map((entry) => entry.station);

    matches = pool;
    list.replaceChildren();
    if (pool.length === 0) {
      const empty = document.createElement('li');
      empty.className = 'pl-empty';
      empty.textContent = lang === 'ar' ? 'لا توجد محطة بهذا الاسم' : 'No station matches';
      list.append(empty);
    } else {
      for (const station of pool) {
        const item = document.createElement('li');
        item.setAttribute('role', 'option');
        item.dataset.id = station.id;

        const pips = document.createElement('span');
        pips.className = 'line-pips';
        for (const lineId of station.lines ?? []) {
          const line = data.lines.find((l) => l.id === lineId);
          const pip = document.createElement('i');
          pip.className = 'line-pip';
          pip.style.background = line?.color ?? '#999';
          pips.append(pip);
        }

        const label = document.createElement('span');
        label.className = 'pl-name';
        label.textContent = name(station);

        const alt = document.createElement('span');
        alt.className = 'pl-alt';
        alt.textContent = lang === 'ar' ? station.nameEn : station.nameAr;

        item.append(pips, label, alt);
        item.addEventListener('mousedown', (event) => {
          event.preventDefault();
          choose(station);
        });
        list.append(item);
      }
    }
    list.hidden = false;
    input.setAttribute('aria-expanded', 'true');
  };

  const highlight = (index) => {
    const items = [...list.querySelectorAll('li[data-id]')];
    if (items.length === 0) return;
    activeIndex = (index + items.length) % items.length;
    items.forEach((item, i) => item.classList.toggle('is-active', i === activeIndex));
    items[activeIndex].scrollIntoView({ block: 'nearest' });
  };

  function choose(station) {
    input.value = name(station);
    close();
    onPick(station.id);
  }

  input.addEventListener('focus', () => {
    input.select();
    open('');
  });
  input.addEventListener('input', () => open(input.value));
  input.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      highlight(activeIndex + 1);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      highlight(activeIndex - 1);
    } else if (event.key === 'Enter') {
      if (activeIndex >= 0 && matches[activeIndex]) {
        event.preventDefault();
        choose(matches[activeIndex]);
      }
    } else if (event.key === 'Escape') {
      close();
    }
  });
  input.addEventListener('blur', () => setTimeout(close, 120));

  root.querySelector('.picker-clear').addEventListener('click', () => {
    input.value = '';
    onPick(null);
    input.focus();
    open('');
  });

  return {
    set(id) {
      input.value = id ? name(stationById.get(id)) : '';
      root.querySelector('.picker-clear').hidden = !id;
    },
    refresh() {
      this.set(input === els.fromInput ? state.from : state.to);
    },
  };
}

const fromPicker = makePicker(document.querySelector('[data-picker="from"]'), els.fromInput, document.getElementById('fromList'), (id) => {
  state.from = id;
  els.fromInput.value = id ? name(stationById.get(id)) : '';
  update();
});
const toPicker = makePicker(document.querySelector('[data-picker="to"]'), els.toInput, document.getElementById('toList'), (id) => {
  state.to = id;
  els.toInput.value = id ? name(stationById.get(id)) : '';
  update();
});

/* ------------------------------------------------------------------- map */

const map = createMap(document.getElementById('map'), {
  data,
  nile,
  onSelect(stationId) {
    if (!state.from || state.to) {
      state.from = stationId;
      state.to = null;
      fromPicker.set(stationId);
      toPicker.set(null);
      els.toInput.focus();
    } else {
      state.to = stationId;
      toPicker.set(stationId);
    }
    update();
  },
});

/* ---------------------------------------------------------------- render */

function renderLegend() {
  els.legend.replaceChildren();
  for (const line of data.lines) {
    const item = document.createElement('span');
    const swatch = document.createElement('i');
    swatch.style.background = line.color;
    item.append(swatch, document.createTextNode(lang === 'ar' ? line.nameAr : line.nameEn));
    els.legend.append(item);
  }
  const interchange = document.createElement('span');
  const ring = document.createElement('i');
  ring.style.cssText = 'width:11px;height:11px;border-radius:50%;border:2px solid #14181f;background:#fff;height:11px';
  interchange.append(ring, document.createTextNode(t('legendInterchange')));
  els.legend.append(interchange);
}

function renderChips() {
  els.chips.replaceChildren();
  for (const [a, b] of t('chips')) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'chip';
    button.textContent = `${name(stationById.get(a))} · ${name(stationById.get(b))}`;
    button.addEventListener('click', () => {
      state.from = a;
      state.to = b;
      fromPicker.set(a);
      toPicker.set(b);
      update();
    });
    els.chips.append(button);
  }
}

function renderSources() {
  els.sources.replaceChildren();
  for (const source of data.meta.sources) {
    const item = document.createElement('li');
    const link = document.createElement('a');
    link.href = source.url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.textContent = source.label;
    const use = document.createElement('span');
    use.className = 'src-use';
    use.textContent = source.usedFor;
    item.append(link, use);
    els.sources.append(item);
  }
  const s = network.graph.stats;
  els.footMeta.textContent = `${s.stations} stations · ${s.lines} lines · ${s.stationLinePairs} platforms · ${s.edges} directed edges · verified ${data.meta.verifiedOn}`;
}

const svgIcon = (paths) => {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '15');
  svg.setAttribute('height', '15');
  svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = paths;
  return svg;
};

function legBlock(leg) {
  const wrap = document.createElement('div');
  wrap.className = 'leg';
  wrap.style.setProperty('--leg-color', leg.line.color);

  const head = document.createElement('div');
  head.className = 'leg-head';
  const badge = document.createElement('span');
  badge.className = 'badge';
  badge.textContent = lang === 'ar' ? leg.line.nameAr : leg.line.nameEn;
  const dir = document.createElement('span');
  dir.className = 'dir';
  const termNames = leg.directions.map((d) => name(d));
  dir.append(document.createTextNode(`${t('towards')} `));
  const strong = document.createElement('b');
  strong.textContent = termNames.join(` ${t('orTowards')} `);
  dir.append(strong);
  head.append(badge, dir);

  const body = document.createElement('div');
  body.className = 'leg-body';

  const board = document.createElement('div');
  board.className = 'stop-line';
  const boardKey = document.createElement('span');
  boardKey.className = 'k';
  boardKey.textContent = t('board');
  const boardName = document.createElement('b');
  boardName.textContent = name(leg.from);
  board.append(boardKey, boardName);

  const list = document.createElement('ol');
  list.className = 'stops-list';

  const inner = leg.stations.slice(1, -1);
  const compact = inner.length > 8;
  let expanded = false;

  const renderStops = () => {
    list.replaceChildren();
    const shown = compact && !expanded ? [...inner.slice(0, 2), null, ...inner.slice(-2)] : inner;
    let hiddenCount = compact && !expanded ? inner.length - 4 : 0;
    for (const station of shown) {
      if (station === null) {
        const row = document.createElement('li');
        row.className = 'stop-row';
        const toggle = document.createElement('button');
        toggle.type = 'button';
        toggle.className = 'chip';
        toggle.style.marginInlineStart = '18px';
        toggle.textContent = `${t('otherStops')(hiddenCount)} · ${t('showAll')}`;
        toggle.addEventListener('click', () => {
          expanded = true;
          renderStops();
        });
        row.append(toggle);
        list.append(row);
        continue;
      }
      const row = document.createElement('li');
      row.className = 'stop-row';
      const tick = document.createElement('span');
      tick.className = 'tick';
      const label = document.createElement('span');
      label.textContent = name(station);
      if (station.interchange) {
        const sub = document.createElement('span');
        sub.className = 'sub';
        sub.textContent = ` · ${t('legendInterchange')}`;
        label.append(sub);
      }
      row.append(tick, label);
      list.append(row);
    }
    if (compact && expanded) {
      const row = document.createElement('li');
      row.className = 'stop-row';
      const toggle = document.createElement('button');
      toggle.type = 'button';
      toggle.className = 'chip';
      toggle.style.marginInlineStart = '18px';
      toggle.textContent = t('showLess');
      toggle.addEventListener('click', () => {
        expanded = false;
        renderStops();
      });
      row.append(toggle);
      list.append(row);
    }
  };
  renderStops();

  const alight = document.createElement('div');
  alight.className = 'stop-line';
  const alightKey = document.createElement('span');
  alightKey.className = 'k';
  alightKey.textContent = t('alight');
  const alightName = document.createElement('b');
  alightName.textContent = name(leg.to);
  alight.append(alightKey, alightName);

  const meta = document.createElement('div');
  meta.className = 'leg-meta';
  meta.textContent = `${leg.stops} ${count(leg.stops, t('stops'))} · ${leg.minutes} ${count(leg.minutes, t('minutes'))} · ${leg.distanceKm} ${lang === 'ar' ? 'كم' : 'km'}`;

  body.append(board, list, alight, meta);
  wrap.append(head, body);
  return wrap;
}

function transferBlock(item) {
  const row = document.createElement('div');
  row.className = 'transfer-row';
  row.append(svgIcon('<path d="M4 12h6m0 0 3-3m-3 3 3 3M14 5h6v14h-6" stroke="currentColor" stroke-width="1.7" fill="none" stroke-linecap="round" stroke-linejoin="round"/>'));
  const text = document.createElement('span');
  text.append(document.createTextNode(`${t('changeAt')} `));
  const station = document.createElement('b');
  station.textContent = name(item.station);
  text.append(station, document.createTextNode(` ${t('changeTo')} `));
  const line = document.createElement('b');
  line.textContent = lang === 'ar' ? item.toLine.nameAr : item.toLine.nameEn;
  line.style.color = item.toLine.color;
  text.append(line, document.createTextNode(` · ${Math.round(item.minutes)} ${count(Math.round(item.minutes), t('minutes'))}`));
  row.append(text);
  return row;
}

function renderResult() {
  els.result.replaceChildren();
  if (!state.from || !state.to) {
    els.result.hidden = false;
    const empty = document.createElement('div');
    empty.className = 'result-empty';
    empty.textContent = t('pickBoth');
    els.result.append(empty);
    return;
  }
  const route = state.route;
  els.result.hidden = false;
  if (!route) {
    const empty = document.createElement('div');
    empty.className = 'result-empty';
    empty.textContent = t('noRoute');
    els.result.append(empty);
    return;
  }
  if (route.sameStation) {
    const empty = document.createElement('div');
    empty.className = 'result-empty';
    empty.textContent = t('sameStation');
    els.result.append(empty);
    return;
  }

  const summary = document.createElement('div');
  summary.className = 'summary';
  const cells = [
    [route.totals.minutes, t('minutes')],
    [route.totals.stops, t('stops')],
    [route.totals.transfers, t('transfers')],
  ];
  for (const [value, forms] of cells) {
    const cell = document.createElement('div');
    cell.className = 'summary-cell';
    const big = document.createElement('span');
    big.className = 'big';
    big.textContent = String(value);
    const unit = document.createElement('span');
    unit.className = 'unit';
    unit.textContent = count(value, forms);
    cell.append(big, unit);
    summary.append(cell);
  }

  const itinerary = document.createElement('div');
  itinerary.className = 'itinerary';
  route.legs.forEach((leg, index) => {
    itinerary.append(legBlock(leg));
    if (route.interchanges[index]) itinerary.append(transferBlock(route.interchanges[index]));
  });

  const details = document.createElement('details');
  details.className = 'api-details';
  const summaryEl = document.createElement('summary');
  summaryEl.textContent = t('apiTitle');
  const body = document.createElement('div');
  body.className = 'api-body';

  const note = document.createElement('p');
  note.className = 'api-note';
  const tag = document.createElement('span');
  tag.className = 'tag';
  tag.textContent = state.source === 'api' ? 'API' : 'CORE';
  note.append(tag, document.createTextNode(state.source === 'api' ? t('apiRemote') : t('apiLocal')));

  const url = document.createElement('div');
  url.className = 'api-url';
  url.textContent = `/api/route?from=${state.from}&to=${state.to}&mode=${state.mode}`;

  const pre = document.createElement('pre');
  pre.className = 'api-json';
  pre.textContent = JSON.stringify(route, null, 2);

  body.append(note, url, pre);
  details.append(summaryEl, body);

  els.result.append(summary, itinerary, details);
}

/* ------------------------------------------------------------------ data */

async function requestRoute(from, to, mode) {
  const query = `/api/route?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}&mode=${mode}`;
  try {
    const response = await fetch(query, { headers: { accept: 'application/json' } });
    if (!response.ok) throw new Error(String(response.status));
    const json = await response.json();
    if (!json || json.error) throw new Error('bad payload');
    return { route: json, source: 'api' };
  } catch {
    const result = network.planRoute(from, to, { mode });
    return { route: result.ok ? result.route : null, source: 'local' };
  }
}

let requestToken = 0;

async function update({ pushUrl = true } = {}) {
  map.setEndpoints({ fromId: state.from, toId: state.to });
  fromPicker.set(state.from);
  toPicker.set(state.to);

  if (!state.from || !state.to) {
    state.route = null;
    map.setRoute(null);
    renderResult();
    if (pushUrl) syncUrl();
    return;
  }

  const token = ++requestToken;
  const { route, source } = await requestRoute(state.from, state.to, state.mode);
  if (token !== requestToken) return;
  state.route = route;
  state.source = source;
  map.setRoute(route);
  renderResult();
  if (pushUrl) syncUrl();
}

function syncUrl() {
  const params = new URLSearchParams();
  if (state.from) params.set('from', state.from);
  if (state.to) params.set('to', state.to);
  if (state.mode !== 'time') params.set('mode', state.mode);
  if (lang !== 'ar') params.set('lang', lang);
  const next = `${location.pathname}${params.toString() ? `?${params}` : ''}`;
  history.replaceState(null, '', next);
}

/* ---------------------------------------------------------------- events */

els.form.addEventListener('submit', (event) => {
  event.preventDefault();
  update();
});

els.swap.addEventListener('click', () => {
  const { from, to } = state;
  state.from = to;
  state.to = from;
  update();
});

for (const button of document.querySelectorAll('.mode-btn')) {
  button.addEventListener('click', () => {
    state.mode = button.dataset.mode;
    for (const other of document.querySelectorAll('.mode-btn')) {
      const on = other === button;
      other.classList.toggle('is-on', on);
      other.setAttribute('aria-checked', String(on));
    }
    update();
  });
}

els.zoomIn.addEventListener('click', () => map.zoomBy(1));
els.zoomOut.addEventListener('click', () => map.zoomBy(-1));
els.zoomFit.addEventListener('click', () => map.fit());

els.langBtn.addEventListener('click', () => {
  lang = lang === 'ar' ? 'en' : 'ar';
  applyLang();
  update();
});

function applyLang() {
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  els.langBtn.querySelector('.lang-current').textContent = lang === 'ar' ? 'EN' : 'ع';
  for (const node of document.querySelectorAll('[data-i18n]')) {
    const key = node.dataset.i18n;
    if (STRINGS[lang][key]) node.textContent = STRINGS[lang][key];
  }
  for (const input of [els.fromInput, els.toInput]) input.placeholder = t('placeholder');
  map.setLang(lang);
  renderLegend();
  renderChips();
  renderSources();
  renderResult();
}

/* ------------------------------------------------------------------ init */

const params = new URLSearchParams(location.search);
const resolve = (value) => (value ? network.resolveStation(value) : null);

state.from = resolve(params.get('from')) ?? 'maadi';
state.to = resolve(params.get('to')) ?? 'adly-mansour';
state.mode = params.get('mode') === 'transfers' ? 'transfers' : 'time';
if (params.get('lang') === 'en') lang = 'en';

for (const button of document.querySelectorAll('.mode-btn')) {
  const on = button.dataset.mode === state.mode;
  button.classList.toggle('is-on', on);
  button.setAttribute('aria-checked', String(on));
}

fromPicker.set(state.from);
toPicker.set(state.to);
applyLang();
await update({ pushUrl: true });

// Expose the network for anyone who wants to poke at it from the console.
window.cairoMetro = { data, network, state };
