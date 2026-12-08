// GeoJSON Studio – Gebiete & mehr (OSM): Gebiet suchen, Ebenen über Overpass laden, zuschneiden, vereinfachen, exportieren
{
const $ = id => document.getElementById(id);
const GS = window.GS;
const NOMINATIM = 'https://nominatim.openstreetmap.org/search';
const OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter'];
const TMIN = 1, TMAX = 5000;
const TICKS = [['Original', 0], ['5 m', 5], ['20 m', 20], ['50 m', 50], ['100 m', 100], ['500 m', 500]];
const NOT_WATER = '["water"!~"^(river|stream|canal|ditch|drain|moat|wastewater|lock|riverbank|oxbow|fish_pass)$"]';

const LAYERS = [
  { id: 'grenze', label: 'Gebietsgrenze', kind: 'poly', on: true },
  { id: 'sub', label: 'Untergebiete', kind: 'poly' },
  { id: 'seen', label: 'Seen', kind: 'poly' },
  { id: 'fluesse', label: 'Flüsse', kind: 'line' },
  { id: 'baeche', label: 'Bäche (nur benannte)', kind: 'line' },
  { id: 'strassen', label: 'Strassen', kind: 'line' },
  { id: 'bahn', label: 'Bahnlinien', kind: 'line' },
  { id: 'orte', label: 'Orte', kind: 'point' },
];
const ADM = {
  ch: { 4: 'Kantone', 6: 'Bezirke', 8: 'Gemeinden' },
  li: { 8: 'Gemeinden' },
  de: { 4: 'Bundesländer', 5: 'Regierungsbezirke', 6: 'Landkreise', 8: 'Gemeinden', 9: 'Stadtbezirke', 10: 'Stadtteile' },
  at: { 4: 'Bundesländer', 6: 'Bezirke', 8: 'Gemeinden', 9: 'Stadtbezirke' },
  fr: { 4: 'Regionen', 6: 'Départements', 8: 'Gemeinden' },
  it: { 4: 'Regionen', 6: 'Provinzen', 8: 'Gemeinden' },
  ua: { 4: 'Oblaste', 6: 'Rajone', 7: 'Hromadas' },
  ru: { 4: 'Föderationssubjekte', 6: 'Rajone' },
  ba: { 3: 'Entitäten', 5: 'Kantone (FBiH)', 7: 'Gemeinden' },
};
const GENERIC = { 3: 'Ebene 3', 4: 'Ebene 4 (Bundesländer, Kantone …)', 5: 'Ebene 5', 6: 'Ebene 6 (Bezirke, Kreise …)', 7: 'Ebene 7', 8: 'Ebene 8 (Gemeinden)', 9: 'Ebene 9 (z. B. Stadtkreise)', 10: 'Ebene 10 (z. B. Quartiere)' };
const LEVELS = [3, 4, 5, 6, 7, 8, 9, 10];

const o = { results: [], area: null, layers: {}, busy: false, fnTouched: false, lastSearch: 0, areaIdx: null };
const esc = GS.esc;
const tolOf = s => s <= 0 ? 0 : TMIN * Math.pow(TMAX / TMIN, s / 100);
const sOf = t => t <= 0 ? 0 : Math.round(100 * Math.log(t / TMIN) / Math.log(TMAX / TMIN));
const curT = () => { const v = +$('oTol').value; const k = TICKS.find(x => sOf(x[1]) === v); return k ? k[1] : GS.nice(tolOf(v)); };
const fmtT = t => !t ? 'Original' : t < 1000 ? t + ' m' : (t / 1000).toLocaleString('de-CH') + ' km';

// ---------- Geometrie-Helfer ----------
function polysOf(g) { return !g ? [] : g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : []; }
function bboxOf(g) {
  const b = [Infinity, Infinity, -Infinity, -Infinity];
  const walk = c => { if (typeof c[0] === 'number') { if (c[0] < b[0]) b[0] = c[0]; if (c[1] < b[1]) b[1] = c[1]; if (c[0] > b[2]) b[2] = c[0]; if (c[1] > b[3]) b[3] = c[1]; } else c.forEach(walk); };
  walk(g.coordinates); return b;
}
// Schneller Punkt-in-Fläche-Test (Kanten nach Breitenbändern indexiert)
function makePIP(g) {
  const bb = bboxOf(g), N = 512, h = (bb[3] - bb[1]) / N || 1, bands = Array.from({ length: N }, () => []);
  for (const poly of polysOf(g)) for (const r of poly) for (let i = 0; i < r.length - 1; i++) {
    const a = r[i], b = r[i + 1]; const y0 = Math.min(a[1], b[1]), y1 = Math.max(a[1], b[1]);
    const i0 = Math.max(0, Math.floor((y0 - bb[1]) / h)), i1 = Math.min(N - 1, Math.floor((y1 - bb[1]) / h));
    for (let k = i0; k <= i1; k++) bands[k].push(a[0], a[1], b[0], b[1]);
  }
  return (x, y) => {
    if (x < bb[0] || x > bb[2] || y < bb[1] || y > bb[3]) return false;
    const e = bands[Math.min(N - 1, Math.floor((y - bb[1]) / h))]; let c = false;
    for (let i = 0; i < e.length; i += 4) { const x1 = e[i], y1 = e[i + 1], x2 = e[i + 2], y2 = e[i + 3]; if ((y1 > y) !== (y2 > y) && x < (x2 - x1) * (y - y1) / (y2 - y1) + x1) c = !c; }
    return c;
  };
}
function coordsOf(g) { const o = []; const walk = c => { if (typeof c[0] === 'number') o.push(c); else c.forEach(walk); }; walk(g.coordinates); return o; }
const reader = new jsts.io.GeoJSONReader(), writer = new jsts.io.GeoJSONWriter();
function areaKm2(g) { let a = 0; for (const p of polysOf(g)) p.forEach((r, i) => { let s = 0, lat = 0; for (let k = 0; k < r.length - 1; k++) { s += r[k][0] * r[k + 1][1] - r[k + 1][0] * r[k][1]; lat += r[k][1]; } lat /= Math.max(1, r.length - 1); s = Math.abs(s) / 2 * 111.32 * 111.32 * Math.cos(lat * Math.PI / 180); a += i ? -s : s; }); return a; }
function pick(g, kind) {
  // aus einem JSTS-Ergebnis nur Flächen bzw. Linien behalten
  if (!g) return null;
  const want = kind === 'poly' ? ['Polygon', 'MultiPolygon'] : ['LineString', 'MultiLineString'];
  if (want.includes(g.type)) return g;
  if (g.type === 'GeometryCollection') {
    const parts = g.geometries.filter(x => want.includes(x.type));
    if (!parts.length) return null;
    const flat = parts.flatMap(x => x.type.startsWith('Multi') ? x.coordinates : [x.coordinates]);
    return { type: kind === 'poly' ? 'MultiPolygon' : 'MultiLineString', coordinates: flat };
  }
  return null;
}
// Feature an der Gebietsgrenze zuschneiden: nur Grenzfälle gehen durch JSTS
function clip(f, kind) {
  const A = o.areaIdx, b = bboxOf(f.geometry);
  if (b[2] < A.bb[0] || b[0] > A.bb[2] || b[3] < A.bb[1] || b[1] > A.bb[3]) return null;
  const cs = coordsOf(f.geometry); let n = 0;
  for (const c of cs) if (A.pip(c[0], c[1])) n++;
  if (n === cs.length) return f;
  if (n === 0) return null;
  try {
    let g = reader.read(f.geometry);
    if (kind === 'poly' && !g.isValid()) g = g.buffer(0);
    const r = pick(writer.write(g.intersection(A.j)), kind);
    return r ? Object.assign({}, f, { geometry: r }) : null;
  } catch (e) { return f; }
}
function mergeLines(feats, keyOf, propsOf) {
  const groups = new Map();
  for (const f of feats) { if (!/LineString/.test(f.geometry.type)) continue; const k = keyOf(f.properties); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(f); }
  const out = [];
  for (const [, fs] of groups) {
    try {
      const lm = new jsts.operation.linemerge.LineMerger();
      fs.forEach(f => lm.add(reader.read(f.geometry)));
      const ls = lm.getMergedLineStrings().toArray().map(l => writer.write(l).coordinates);
      out.push({ type: 'Feature', properties: propsOf(fs[0].properties), geometry: ls.length === 1 ? { type: 'LineString', coordinates: ls[0] } : { type: 'MultiLineString', coordinates: ls } });
    } catch (e) { fs.forEach(f => out.push({ type: 'Feature', properties: propsOf(f.properties), geometry: f.geometry })); }
  }
  return out;
}
const osmId = p => p.id || p['@id'] || null;
const num = v => { const n = parseInt(String(v || '').replace(/[^\d]/g, ''), 10); return isNaN(n) ? null : n; };

// ---------- Abfragen ----------
function areaDef() { const a = o.area; return (a.osm_type === 'relation' ? 'rel' : 'way') + '(' + a.osm_id + ');map_to_area->.a;'; }
function query(id) {
  const lv = $('oLvl').value, named = $('oSeeName').checked ? '["name"]' : '';
  const road = { 1: 'motorway', 2: 'motorway|trunk', 3: 'motorway|trunk|primary' }[$('oRoad').value];
  const place = { 1: 'city', 2: 'city|town', 3: 'city|town|village' }[$('oPlace').value];
  const body = {
    sub: `rel(area.a)["boundary"="administrative"]["admin_level"="${lv}"];out geom;`,
    seen: `(way(area.a)["natural"="water"]${NOT_WATER}${named};rel(area.a)["natural"="water"]${NOT_WATER}${named};);out geom;`,
    fluesse: 'way(area.a)["waterway"="river"];out geom;',
    baeche: 'way(area.a)["waterway"="stream"]["name"];out geom;',
    strassen: `way(area.a)["highway"~"^(${road})$"];out geom;`,
    bahn: 'way(area.a)["railway"="rail"][!"service"];out geom;',
    orte: `node(area.a)["place"~"^(${place})$"];out;`,
  }[id];
  return '[out:json][timeout:180];' + areaDef() + body;
}
// Overpass-Server antworten bei Überlast oft mit einer HTML/XML-Fehlerseite statt JSON.
// Darum: Text lesen, Fehler erkennen, anderen Server probieren, nach kurzer Pause ein zweites Mal.
async function overpass(q, onRetry) {
  let last = null;
  for (let round = 0; round < 3; round++) {
    if (round) { onRetry && onRetry(); await new Promise(r => setTimeout(r, round === 1 ? 5000 : 15000)); }
    for (const url of OVERPASS) {
      let r, t;
      try {
        r = await fetch(url, { method: 'POST', body: 'data=' + encodeURIComponent(q), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
        t = await r.text();
      } catch (e) { last = last || 'offline'; continue; }
      let d = null; try { d = JSON.parse(t); } catch (e) {}
      const msg = (d && d.remark) || (!d ? t.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ') : '');
      if (d && !(d.remark && /error|timed out|out of memory/i.test(d.remark))) return d;
      // Überlast (Warteschlange voll, Dispatcher-Timeout, Datenbank weg) ist kein «zu gross»
      const busy = /gateway|capacity|too busy|rate_limited|dispatcher|open64|try again/i.test(msg) || r.status === 429 || r.status >= 502;
      if (!busy && /timed out|timeout|out of memory|too large/i.test(msg)) { last = 'gross'; continue; }
      if (r.status === 400) throw new Error('Die Abfrage wurde abgelehnt. Bitte ein anderes Gebiet oder weniger Ebenen versuchen.');
      last = last === 'gross' ? 'gross' : 'busy';
    }
  }
  throw new Error(last === 'gross' ? 'Zu viele Daten für dieses Gebiet. Bitte ein kleineres Gebiet wählen oder bei dieser Ebene weniger Detail einstellen.'
    : last === 'offline' ? offlineMsg()
    : 'Die OpenStreetMap-Server sind gerade überlastet. Bitte in ein paar Minuten nochmals «Daten laden» klicken.');
}
function offlineMsg() { return GS.preview ? 'In der Claude-Vorschau sind Abfragen an OpenStreetMap gesperrt. Auf yasy.org oder lokal geöffnet funktioniert es.' : 'Keine Verbindung zu OpenStreetMap. Internet prüfen und nochmals versuchen.'; }

// ---------- Rohdaten -> saubere Features ----------
function build(id, data) {
  const all = osmtogeojson(data, { flatProperties: true }).features;
  const nm = p => ({ name: p.name || null, name_de: p['name:de'] || null });
  if (id === 'sub') {
    const out = [];
    for (const f of all) {
      if (!/Polygon/.test(f.geometry.type)) continue;
      let pt; try { pt = reader.read(f.geometry).getInteriorPoint().getCoordinate(); } catch (e) { continue; }
      if (!o.areaIdx.pip(pt.x, pt.y)) continue;
      const p = f.properties;
      out.push({ type: 'Feature', properties: { ...nm(p), admin_level: +p.admin_level || null, iso: p['ISO3166-2'] || null, osm_id: osmId(p) }, geometry: f.geometry });
    }
    return out;
  }
  if (id === 'seen') {
    const min = Math.max(0, +$('oSeeKm').value || 0);
    return all.filter(f => /Polygon/.test(f.geometry.type)).map(f => clip(f, 'poly')).filter(Boolean)
      .map(f => ({ type: 'Feature', properties: { ...nm(f.properties), flaeche_km2: Math.round(areaKm2(f.geometry) * 100) / 100, osm_id: osmId(f.properties) }, geometry: f.geometry }))
      .filter(f => f.properties.flaeche_km2 >= min);
  }
  if (id === 'orte') {
    return all.filter(f => f.geometry.type === 'Point' && o.areaIdx.pip(...f.geometry.coordinates))
      .map(f => ({ type: 'Feature', properties: { ...nm(f.properties), typ: f.properties.place, einwohner: num(f.properties.population), osm_id: osmId(f.properties) }, geometry: f.geometry }))
      .sort((a, b) => (b.properties.einwohner || 0) - (a.properties.einwohner || 0));
  }
  const key = {
    fluesse: p => p.name || '', baeche: p => p.name || '',
    strassen: p => p.highway + '|' + (p.ref || p.name || ''), bahn: p => p.name || '',
  }[id];
  const props = {
    fluesse: p => nm(p), baeche: p => nm(p),
    strassen: p => ({ typ: p.highway, ref: p.ref || null, name: p.name || null }),
    bahn: p => ({ name: p.name || null }),
  }[id];
  return mergeLines(all, key, props).map(f => clip(f, 'line')).filter(Boolean);
}

// ---------- Vereinfachung & Export ----------
function prepare(L) {
  const topo = topojson.topology({ l: { type: 'FeatureCollection', features: L.full } });
  L.pre = topojson.presimplify(topo, topojson.sphericalTriangleArea);
  if (L.kind === 'poly') GS.keepShapes(L.pre, L.pre.objects.l.geometries);
  let n = 0; for (const f of L.full) n += coordsOf(f.geometry).length; L.fullPts = n;
}
function roundGeom(g, dec) {
  const m = Math.pow(10, dec), r = p => [Math.round(p[0] * m) / m, Math.round(p[1] * m) / m];
  const line = c => { const out = []; for (const p of c) { const q = r(p), l = out[out.length - 1]; if (!l || l[0] !== q[0] || l[1] !== q[1]) out.push(q); } return out; };
  const ring = c => { const x = line(c); return x.length >= 4 ? x : null; };
  const poly = p => { const e = ring(p[0]); return e ? [e, ...p.slice(1).map(ring).filter(Boolean)] : null; };
  switch (g && g.type) {
    case 'Point': return { type: 'Point', coordinates: r(g.coordinates) };
    case 'LineString': { const c = line(g.coordinates); return c.length >= 2 ? { type: 'LineString', coordinates: c } : null; }
    case 'MultiLineString': { const c = g.coordinates.map(line).filter(x => x.length >= 2); return !c.length ? null : c.length === 1 ? { type: 'LineString', coordinates: c[0] } : { type: 'MultiLineString', coordinates: c }; }
    case 'Polygon': { const p = poly(g.coordinates); return p ? { type: 'Polygon', coordinates: p } : null; }
    case 'MultiPolygon': { const c = g.coordinates.map(poly).filter(Boolean); return !c.length ? null : c.length === 1 ? { type: 'Polygon', coordinates: c[0] } : { type: 'MultiPolygon', coordinates: c }; }
  }
  return null;
}
// Q-Styling (Locator Map, Expertenmodus) mit J's Standard Map colors
const QC = { water: '#d0e2ec', streets: '#dfe0e5', rail: '#d8d9db', land: '#a88ea8', region: '#c9c4e0', gemeinde: '#d4c1ee' };
function qStyle(id, p) {
  const label = p.name_de || p.name || undefined;
  switch (id) {
    case 'grenze': return { label, fill: '#d7cddc', 'fill-opacity': 0, stroke: QC.land, 'stroke-width': 2 };
    case 'sub': return { label, fill: '#d7cddc', 'fill-opacity': 0, stroke: (p.admin_level || 0) >= 7 ? QC.gemeinde : QC.region, 'stroke-width': 1 };
    case 'seen': return { label, fill: QC.water, 'fill-opacity': 1, stroke: QC.water, 'stroke-width': 0 };
    case 'fluesse': return { label, stroke: QC.water, 'stroke-width': 2 };
    case 'baeche': return { label, stroke: QC.water, 'stroke-width': 1 };
    case 'strassen': return { label: p.ref || p.name || undefined, stroke: QC.streets, 'stroke-width': 2 };
    case 'bahn': return { label, stroke: QC.rail, 'stroke-width': 1.5 };
    case 'orte': return { type: 'city', label };
  }
  return {};
}
function result(L, id) {
  const t = curT(), w = t * t / 2 / (GS.R * GS.R);
  const simp = topojson.simplify(L.pre, w);
  const dec = t === 0 ? 7 : t < 10 ? 6 : 5;
  const feats = topojson.feature(simp, simp.objects.l).features
    .map(f => { const g = roundGeom(f.geometry, dec); return g ? { type: 'Feature', properties: { ...f.properties, ...qStyle(id, f.properties) }, geometry: g } : null; }).filter(Boolean);
  let pts = 0; for (const f of feats) pts += coordsOf(f.geometry).length;
  return { type: 'FeatureCollection', features: feats, _pts: pts };
}
// Dateiname-Teil pro Ebene, Untergebiete nach Verwaltungsebene (z. B. «gemeinden»)
function tagOf(id) {
  if (id !== 'sub') return id;
  const l = +$('oLvl').value, n = (ADM[o.area && o.area.cc] || {})[l];
  return n ? GS.slug(n.replace(/ \(.*/, '')) : 'ebene' + l;
}
function fileBase() { return GS.slug($('oFn').value.trim() || (o.area ? o.area.short : 'gebiet')) || 'gebiet'; }
function tolTag() { const t = curT(); return t ? '_' + (t < 1000 ? t + 'm' : t / 1000 + 'km') : ''; }
const fmt = () => document.querySelector('[name=ofmt]:checked').value;
function textOf(fc, obj) {
  const clean = { type: 'FeatureCollection', features: fc.features };
  return fmt() === 'topojson' ? JSON.stringify(topojson.topology({ [obj]: clean }, 1e6)) : JSON.stringify(clean);
}

// ---------- Karte ----------
const STYLE = {
  sub: [{ type: 'fill', paint: { 'fill-color': '#ffffff', 'fill-opacity': 0.02 } }, { type: 'line', paint: { 'line-color': '#c4c5c9', 'line-width': 0.8 } }],
  seen: [{ type: 'fill', paint: { 'fill-color': '#3a6fd0', 'fill-opacity': 0.75 } }],
  fluesse: [{ type: 'line', paint: { 'line-color': '#5b9dff', 'line-width': 1.6 } }],
  baeche: [{ type: 'line', paint: { 'line-color': '#5b9dff', 'line-width': 0.8, 'line-opacity': 0.75 } }],
  bahn: [{ type: 'line', paint: { 'line-color': '#c4c5c9', 'line-width': 1.2, 'line-dasharray': [3, 2] } }],
  strassen: [{ type: 'line', paint: { 'line-color': '#e0a04a', 'line-width': 1.4 } }],
  grenze: [{ type: 'fill', paint: { 'fill-color': '#5b9dff', 'fill-opacity': 0.07 } }, { type: 'line', paint: { 'line-color': '#7db2ff', 'line-width': 2 } }],
  orte: [{ type: 'circle', paint: { 'circle-radius': 3.5, 'circle-color': '#e8e8e6', 'circle-stroke-color': '#17181a', 'circle-stroke-width': 1 } }],
};
// Abweichende Vorschaufarben im hellen Modus (Export bleibt gleich)
const LIGHT = { 'o-sub-0': { 'fill-color': '#000000' }, 'o-sub-1': { 'line-color': '#6e6f78' }, 'o-bahn-0': { 'line-color': '#6e6f78' }, 'o-strassen-0': { 'line-color': '#c77d12' },
  'o-grenze-0': { 'fill-color': '#2f6fe0' }, 'o-grenze-1': { 'line-color': '#2f6fe0' }, 'o-fluesse-0': { 'line-color': '#2f6fe0' }, 'o-baeche-0': { 'line-color': '#2f6fe0' },
  'o-orte-0': { 'circle-color': '#1f2023', 'circle-stroke-color': '#ffffff' } };
function themeOverlay() {
  if (!map) return; const light = GS.theme === 'light';
  ORDER.forEach(id => STYLE[id].forEach((s, i) => {
    const lid = 'o-' + id + '-' + i; if (!map.getLayer(lid)) return;
    for (const k in s.paint) map.setPaintProperty(lid, k, light && LIGHT[lid] && k in LIGHT[lid] ? LIGHT[lid][k] : s.paint[k]);
  }));
}
const ORDER = ['sub', 'seen', 'fluesse', 'baeche', 'bahn', 'strassen', 'grenze', 'orte'];
const mapLayerIds = [];
let map = null;
GS.onMap(m => {
  map = m;
  for (const id of ORDER) {
    m.addSource('o-' + id, { type: 'geojson', data: { type: 'FeatureCollection', features: [] }, tolerance: 0.2 });
    STYLE[id].forEach((s, i) => { const lid = 'o-' + id + '-' + i; mapLayerIds.push(lid); m.addLayer({ id: lid, source: 'o-' + id, layout: { visibility: GS.mode === 'osm' ? 'visible' : 'none' }, ...s }); });
  }
  m.on('mousemove', e => {
    if (GS.mode !== 'osm') return;
    const f = m.queryRenderedFeatures(e.point, { layers: mapLayerIds }).find(x => x.properties.name);
    const tip = $('tip');
    if (!f) { tip.style.display = 'none'; return; }
    const p = f.properties;
    tip.textContent = p.name + (p.ref ? ' (' + p.ref + ')' : '') + (p.einwohner ? ' · ' + GS.fmtN(+p.einwohner) + ' Einw.' : '');
    tip.style.display = 'block'; tip.style.left = (e.point.x + 14) + 'px'; tip.style.top = (e.point.y + 10) + 'px';
  });
  draw(); themeOverlay();
  if (GS.mode === 'osm') loadBase();
});
// Detailkarte im Hintergrund (OpenFreeMap «dark» bzw. «positron» im hellen Modus), wird beim ersten Wechsel in den OSM-Modus geladen
const BASES = { dark: 'https://tiles.openfreemap.org/styles/dark', light: 'https://tiles.openfreemap.org/styles/positron' };
let baseIds = null, baseLoading = false, baseTheme = null, baseSrc = [];
async function loadBase() {
  if (baseIds || baseLoading || !map) return; baseLoading = true;
  const want = GS.theme;
  try {
    const r = await fetch(BASES[want]); if (!r.ok) throw 0;
    const st = await r.json();
    if (want !== GS.theme) { baseLoading = false; return loadBase(); }
    map.setGlyphs(st.glyphs); if (st.sprite) map.setSprite(st.sprite);
    baseSrc = [];
    for (const k in st.sources) { map.addSource('b-' + k, st.sources[k]); baseSrc.push('b-' + k); }
    const before = mapLayerIds[0], ids = [];
    for (const l of st.layers) {
      const L = { ...l, id: 'b-' + l.id, layout: { ...(l.layout || {}), visibility: 'none' } };
      if (l.source) L.source = 'b-' + l.source;
      try { map.addLayer(L, before); ids.push(L.id); } catch (e) {}
    }
    baseIds = ids; baseTheme = want; baseLoading = false; showBase(GS.mode === 'osm');
  } catch (e) { baseLoading = false; }
}
function dropBase() {
  if (!map || !baseIds) return;
  baseIds.forEach(l => map.getLayer(l) && map.removeLayer(l)); baseSrc.forEach(s => map.getSource(s) && map.removeSource(s));
  baseIds = null; baseSrc = []; baseTheme = null;
  ['w-fill', 'w-line'].forEach(l => map.getLayer(l) && map.setLayoutProperty(l, 'visibility', 'visible'));
}
GS.onTheme(t => { themeOverlay(); if (baseIds && baseTheme !== t) { dropBase(); if (GS.mode === 'osm') { loadBase(); showBase(false); } } });
function showBase(on) {
  if (!map || !baseIds) return;
  baseIds.forEach(l => map.setLayoutProperty(l, 'visibility', on ? 'visible' : 'none'));
  ['w-fill', 'w-line'].forEach(l => map.getLayer(l) && map.setLayoutProperty(l, 'visibility', on ? 'none' : 'visible'));
}
GS.onMode(m => { if (map) mapLayerIds.forEach(l => map.setLayoutProperty(l, 'visibility', m === 'osm' ? 'visible' : 'none')); if (m === 'osm') loadBase(); showBase(m === 'osm'); if (m === 'osm' && o.area) fit(); });
function fit() { const b = o.areaIdx.bb; map.fitBounds([[b[0], b[1]], [b[2], b[3]]], { padding: 40, maxZoom: 13, duration: 600 }); }

// ---------- UI ----------
function lvlOptions(reset) {
  const cc = o.area && o.area.cc, names = ADM[cc] || {};
  const cur = reset || !+$('oLvl').value ? defLevel() : +$('oLvl').value;
  $('oLvl').innerHTML = LEVELS.map(l => `<option value="${l}"${l === cur ? ' selected' : ''}>${esc(names[l] ? names[l] + ' (Ebene ' + l + ')' : GENERIC[l])}</option>`).join('');
}
function defLevel() { const r = o.area ? o.area.rank : 99; return r <= 4 ? 4 : r <= 12 ? 8 : 10; }
function renderLayers() {
  $('oLayers').innerHTML = LAYERS.map(L => {
    const s = o.layers[L.id], st = s ? (s.err ? '<b class="err">Fehler</b>' : s.loading ? 'lädt …' : '✓ ' + GS.fmtN(s.full.length)) : '';
    return `<label class="lay"><input type="checkbox" data-l="${L.id}"${(document.querySelector(`[data-l="${L.id}"]`) ? document.querySelector(`[data-l="${L.id}"]`).checked : L.on) ? ' checked' : ''}><span>${esc(L.label)}</span><em id="st-${L.id}">${st}</em></label>` + (OPTS[L.id] || '');
  }).join('');
}
const OPTS = {
  sub: '<div class="opt"><select id="oLvl" class="sm" aria-label="Verwaltungsebene"></select></div>',
  seen: '<div class="opt"><label><input id="oSeeName" type="checkbox" checked> nur benannte</label><label>ab <input id="oSeeKm" class="num" type="number" min="0" step="0.1" value="0.1" aria-label="Mindestfläche Seen"> km²</label></div>',
  strassen: '<div class="opt"><select id="oRoad" class="sm" aria-label="Strassenklassen"><option value="1">Autobahnen</option><option value="2" selected>+ Autostrassen</option><option value="3">+ Hauptstrassen</option></select></div>',
  orte: '<div class="opt"><select id="oPlace" class="sm" aria-label="Ortsgrösse"><option value="1">Städte</option><option value="2" selected>+ Kleinstädte</option><option value="3">+ Dörfer</option></select></div>',
};
function setStatus(id) {
  const s = o.layers[id], el = $('st-' + id); if (!el) return;
  el.innerHTML = !s ? '' : s.err ? '<b class="err">Fehler</b>' : s.loading ? 'lädt …' : '✓ ' + GS.fmtN(s.full.length);
}
let upT = 0;
function update() {
  clearTimeout(upT);
  upT = setTimeout(() => {
    $('oTolTxt').innerHTML = esc(fmtT(curT())) + (curT() ? '<small>Toleranz</small>' : '');
    document.querySelectorAll('#oTicks button').forEach(b => b.classList.toggle('on', sOf(+b.dataset.t) === +$('oTol').value));
    if (!o.fnTouched && o.area) $('oFn').value = GS.slug(o.area.short);
    const rows = [];
    for (const L of LAYERS) {
      const s = o.layers[L.id]; if (!s || s.loading || s.err || !s.pre) continue;
      s.out = result(s, L.id);
      s.text = textOf(s.out, tagOf(L.id));
      const lab = L.id === 'sub' ? (((ADM[o.area.cc] || {})[+$('oLvl').value]) || 'Untergebiete') : L.label.replace(/ \(.*/, '');
      rows.push(`<tr><td>${esc(lab)}</td><td>${GS.fmtN(s.out.features.length)}</td><td>${GS.fmtN(s.out._pts)}</td><td>${GS.fmtB(new Blob([s.text]).size)}</td><td><button type="button" class="ico" data-dl="${L.id}" aria-label="${esc(L.label)} herunterladen" title="Herunterladen">↓</button> <button type="button" class="ico" data-cp="${L.id}" aria-label="${esc(L.label)} kopieren" title="Kopieren (für Q)">⧉</button></td></tr>`);
    }
    $('oTab').innerHTML = rows.length ? '<tr><th>Ebene</th><th>Objekte</th><th>Punkte</th><th>Grösse</th><th></th></tr>' + rows.join('') : '<tr><td class="empty" colspan="5">Noch keine Daten geladen.</td></tr>';
    $('oAll').disabled = $('oAllCp').disabled = !rows.length;
    draw();
  }, 40);
}
function draw() {
  if (!map) return;
  for (const id of ORDER) {
    const s = o.layers[id];
    map.getSource('o-' + id).setData(s && s.out ? s.out : { type: 'FeatureCollection', features: [] });
  }
}
async function loadAll() {
  if (!o.area || o.busy) return;
  const want = LAYERS.filter(L => document.querySelector(`[data-l="${L.id}"]`).checked).map(L => L.id);
  if (!want.length) { $('oNote').textContent = 'Mindestens eine Ebene ankreuzen.'; return; }
  o.busy = true; $('oLoad').disabled = true; $('oNote').textContent = '';
  for (const id of want) {
    const L = LAYERS.find(x => x.id === id);
    o.layers[id] = { kind: L.kind, loading: true }; setStatus(id);
    try {
      let full;
      if (id === 'grenze') full = [{ type: 'Feature', properties: { name: o.area.short, display_name: o.area.display, osm_type: o.area.osm_type, osm_id: o.area.osm_id }, geometry: o.area.geom }];
      else full = build(id, await overpass(query(id), () => { $('oNote').textContent = L.label + ': Server ausgelastet, neuer Versuch in ein paar Sekunden …'; }));
      o.layers[id] = { kind: L.kind, full };
      if (full.length) prepare(o.layers[id]);
    } catch (e) {
      o.layers[id] = { kind: L.kind, err: e.message || String(e), full: [] };
      $('oNote').textContent = L.label + ': ' + o.layers[id].err;
      setStatus(id); update();
      continue;
    }
    if (/neuer Versuch/.test($('oNote').textContent)) $('oNote').textContent = '';
    setStatus(id); update();
  }
  o.busy = false; $('oLoad').disabled = false;
}

// Gebietssuche (Nominatim): nur auf Enter / Klick, höchstens 1 Anfrage pro Sekunde
async function search(e) {
  e.preventDefault();
  const q = $('oQ').value.trim(); if (!q) return;
  const wait = 1100 - (Date.now() - o.lastSearch); if (wait > 0) await new Promise(r => setTimeout(r, wait));
  o.lastSearch = Date.now();
  $('oRes').innerHTML = '<li class="dim">Suche …</li>';
  try {
    const u = NOMINATIM + '?' + new URLSearchParams({ q, format: 'jsonv2', polygon_geojson: 1, addressdetails: 1, limit: 8, 'accept-language': 'de' });
    const r = await fetch(u); if (!r.ok) throw new Error('Suche fehlgeschlagen (' + r.status + ')');
    const list = await r.json();
    o.results = list.filter(x => x.geojson && /Polygon/.test(x.geojson.type) && (x.osm_type === 'relation' || x.osm_type === 'way'));
    $('oRes').innerHTML = o.results.length ? o.results.map((x, i) => `<li data-i="${i}"><div>${esc(x.name || x.display_name.split(',')[0])}<small>${esc(x.display_name)}</small></div><span>${esc(typeLabel(x))}</span></li>`).join('') : '<li class="dim">Keine Fläche gefunden. Anderen Begriff versuchen.</li>';
  } catch (err) {
    $('oRes').innerHTML = `<li class="dim">${esc(err instanceof TypeError ? offlineMsg() : err.message)}</li>`;
  }
}
function typeLabel(x) {
  const t = { country: 'Land', state: 'Kanton/Land', county: 'Bezirk/Kreis', city: 'Stadt', town: 'Ort', village: 'Dorf', municipality: 'Gemeinde', suburb: 'Quartier', water: 'Gewässer', lake: 'See' }[x.addresstype || x.type];
  return t || (x.type === 'administrative' ? 'Verwaltung' : x.type);
}
function choose(i) {
  const x = o.results[i]; if (!x) return;
  const short = x.name || x.display_name.split(',')[0];
  o.area = { short, display: x.display_name, osm_type: x.osm_type, osm_id: +x.osm_id, geom: x.geojson, cc: (x.address && x.address.country_code) || '', rank: x.place_rank || 99 };
  // Zuschnitt-Fläche: leicht vereinfacht für Tempo, Punkt-Test auf dem Original
  const bb = bboxOf(x.geojson), d = Math.hypot(bb[2] - bb[0], bb[3] - bb[1]) / 20000;
  let j = reader.read(x.geojson); if (!j.isValid()) j = j.buffer(0);
  o.areaIdx = { bb, pip: makePIP(x.geojson), j: jsts.simplify.DouglasPeuckerSimplifier.simplify(j, d) };
  o.layers = {}; o.fnTouched = false;
  $('oRes').innerHTML = '';
  $('oArea').hidden = false;
  $('oAreaName').textContent = short;
  $('oAreaMeta').textContent = x.display_name;
  $('oAreaLink').href = 'https://www.openstreetmap.org/' + x.osm_type + '/' + x.osm_id;
  $('oAreaLink').textContent = x.osm_type + ' ' + x.osm_id;
  const big = o.area.rank <= 4;
  $('oWarn').textContent = big ? 'Grosses Gebiet: Gemeinden, Bäche, Hauptstrassen oder Dörfer können Minuten dauern oder abbrechen.' : '';
  lvlOptions(true); LAYERS.forEach(L => setStatus(L.id));
  $('oLoad').disabled = false;
  update();
  if (map) fit();
}

// ---------- Start ----------
renderLayers(); lvlOptions();
$('oTicks').innerHTML = TICKS.map(([l, t]) => `<button type="button" data-t="${t}">${esc(l)}</button>`).join('');
$('oTol').value = sOf(20);
$('oF').addEventListener('submit', search);
$('oRes').addEventListener('click', e => { const li = e.target.closest('li[data-i]'); if (li) choose(+li.dataset.i); });
$('oLoad').addEventListener('click', loadAll);
$('oTol').addEventListener('input', update);
$('oTicks').addEventListener('click', e => { const b = e.target.closest('button'); if (b) { $('oTol').value = sOf(+b.dataset.t); update(); } });
document.querySelectorAll('[name=ofmt]').forEach(r => r.addEventListener('change', update));
$('oFn').addEventListener('input', () => { o.fnTouched = $('oFn').value.trim() !== ''; update(); });
async function copyText(text, btn, done) {
  const old = btn.textContent;
  try { await navigator.clipboard.writeText(text); btn.textContent = done; btn.classList.add('ok'); $('oMsg').textContent = ''; }
  catch (e) { $('oMsg').textContent = 'Kopieren hat nicht geklappt. Bitte herunterladen.'; }
  setTimeout(() => { btn.textContent = old; btn.classList.remove('ok'); }, 1500);
}
$('oTab').addEventListener('click', async e => {
  const c = e.target.closest('[data-cp]');
  if (c) { const s = o.layers[c.dataset.cp]; if (s && s.out) copyText(JSON.stringify({ type: 'FeatureCollection', features: s.out.features }), c, '✓'); return; }
  const b = e.target.closest('[data-dl]'); if (!b) return;
  const s = o.layers[b.dataset.dl]; if (!s || !s.text) return;
  const err = await GS.saveText(fileBase() + '_' + tagOf(b.dataset.dl) + tolTag() + (fmt() === 'topojson' ? '.topojson' : '.geojson'), s.text);
  $('oMsg').textContent = err || '';
});
function allText(geo) {
  const ready = LAYERS.filter(L => o.layers[L.id] && o.layers[L.id].out);
  let text;
  if (!geo && fmt() === 'topojson') {
    const objs = {}; ready.forEach(L => { objs[tagOf(L.id)] = { type: 'FeatureCollection', features: o.layers[L.id].out.features }; });
    text = JSON.stringify(topojson.topology(objs, 1e6));
  } else {
    text = JSON.stringify({ type: 'FeatureCollection', features: ready.flatMap(L => o.layers[L.id].out.features.map(f => ({ type: 'Feature', properties: { ebene: tagOf(L.id), ...f.properties }, geometry: f.geometry }))) });
  }
  return text;
}
$('oAllCp').addEventListener('click', () => copyText(allText(true), $('oAllCp'), 'Kopiert ✓'));
$('oAll').addEventListener('click', async () => {
  const text = allText();
  const err = await GS.saveText(fileBase() + '_alle' + tolTag() + (fmt() === 'topojson' ? '.topojson' : '.geojson'), text);
  $('oMsg').textContent = err || '';
});
update();
}
