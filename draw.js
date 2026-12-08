// GeoJSON Studio – Zeichnen: Punkte, Linien und Flächen selber zeichnen, stylen und Q-fertig exportieren
{
const $ = id => document.getElementById(id);
const GS = window.GS, esc = GS.esc;
// Strassenkarte von OpenFreeMap, frei nutzbar, ohne Schlüssel: hell = positron, dunkel = dark
const BASES = { light: 'https://tiles.openfreemap.org/styles/positron', dark: 'https://tiles.openfreemap.org/styles/dark' };
const NOMINATIM = 'https://nominatim.openstreetmap.org/search';
const KEY = 'gj-zeichnen-v1';
const QRED = '#c31906';   // Q-Standardfarbe
// Q-Markertypen (Handbuch Expertenmodus Q). In der PDF ist die Liste abgeschnitten, «water» ist geraten.
const TYPES = [['point', 'Punkt'], ['point-outline', 'Punkt mit Umriss'], ['point-outline-prominent', 'Punkt mit Umriss, gross'], ['country', 'Land'], ['capital', 'Hauptstadt'], ['city', 'Stadt'], ['water', 'Gewässer'], ['label', 'Nur Beschriftung'], ['uncertain-place', 'Unsicherer Ort'], ['event', 'Ereignis'], ['epicenter', 'Epizentrum'], ['explosion', 'Explosion'], ['fire', 'Feuer'], ['flag', 'Flagge'], ['airplane', 'Flugzeug'], ['car', 'Auto'], ['train', 'Zug'], ['house', 'Haus'], ['monument', 'Denkmal'], ['mountain', 'Berg'], ['port', 'Hafen']];
const POS = [['right', 'rechts'], ['left', 'links'], ['top', 'oben'], ['bottom', 'unten'], ['topright', 'oben rechts'], ['bottomright', 'unten rechts'], ['topleft', 'oben links'], ['bottomleft', 'unten links']];
const KIND = { Point: 'Punkt', LineString: 'Linie', Polygon: 'Fläche' };
const QPROPS = ['label', 'type', 'labelPosition', 'fill', 'fill-opacity', 'stroke', 'stroke-width', 'stroke-dashed'];
// Startwerte = Q-Standard; danach merkt sich jede Art die zuletzt gewählten Werte
const def = {
  Polygon: { fill: QRED, 'fill-opacity': 0.35, stroke: QRED, 'stroke-width': 0 },
  LineString: { stroke: QRED, 'stroke-width': 2 },
  Point: { type: 'point' },
};
let map = null, draw = null, started = false, tgt = 'fill', lastSearch = 0, lastSel = null, kind = 'draw';
// Zeichnen und Routen teilen sich Karte und Speicher; Routen tragen intern route=1 (wird nicht exportiert)
const isRoute = f => f.properties && f.properties.route === 1;
const kindOf = f => { const r = f.properties && f.properties.route; return r === 1 ? 'route' : r === 2 ? 'wander' : 'draw'; };
const mine = f => kindOf(f) === kind;
const LISTS = { draw: 'dList', route: 'rList', wander: 'wList' }, EMPTY = { draw: 'Noch nichts gezeichnet.', route: 'Noch keine Route.', wander: 'Noch keine Wanderroute.' }, FN = { draw: 'zeichnung', route: 'route', wander: 'wanderland' };
async function nomWait() { const w = 1100 - (Date.now() - lastSearch); if (w > 0) await new Promise(r => setTimeout(r, w)); lastSearch = Date.now(); }

// ---------- Karte ----------
const FB = { light: { bg: '#e9e9ec', land: '#f7f7f8', line: '#b9b9c2' }, dark: { bg: '#0e0f11', land: '#2b2d31', line: '#4a4d54' } };
const FALLBACK = () => ({ version: 8, sources: {}, layers: [{ id: 'bg', type: 'background', paint: { 'background-color': FB[GS.theme].bg } }] });
const LAB = { light: ['#333333', '#ffffff'], dark: ['#f0f0f0', '#17181a'] };
let baseIds = [], baseSrc = [], baseTheme = null, baseOk = false, swapping = 0;
async function getBase(t) { const r = await fetch(BASES[t]); if (!r.ok) throw 0; return r.json(); }
async function start() {
  if (started) return; started = true;
  let style = null, base = true; const t0 = GS.theme;
  try { style = await getBase(t0); }
  catch (e) { style = FALLBACK(); base = false; }
  baseOk = base; baseTheme = t0;
  if (base) { baseIds = style.layers.map(l => l.id); baseSrc = Object.keys(style.sources || {}); }
  $('dNote').textContent = base ? '' : 'Hintergrundkarte nicht erreichbar (in der Claude-Vorschau gesperrt). Gezeichnet werden kann trotzdem, auf GitHub erscheinen die Strassen.';
  map = new maplibregl.Map({ container: 'dmap', style, center: [8.54, 47.37], zoom: 11, attributionControl: { compact: true }, dragRotate: false });
  map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
  map.doubleClickZoom.disable();
  GS.coords && GS.coords(map);
  map.on('load', () => {
    if (!base && GS.world) {
      map.addSource('w', { type: 'geojson', data: GS.world });
      map.addLayer({ id: 'w-f', type: 'fill', source: 'w', paint: { 'fill-color': FB[GS.theme].land } });
      map.addLayer({ id: 'w-l', type: 'line', source: 'w', paint: { 'line-color': FB[GS.theme].line, 'line-width': 0.8 } });
    }
    const C = MapboxDraw.constants.classes;
    C.CANVAS = 'maplibregl-canvas'; C.CONTROL_BASE = 'maplibregl-ctrl'; C.CONTROL_PREFIX = 'maplibregl-ctrl-'; C.CONTROL_GROUP = 'maplibregl-ctrl-group'; C.ATTRIBUTION = 'maplibregl-ctrl-attrib';
    draw = new MapboxDraw({ displayControlsDefault: false, userProperties: true, styles: STYLES });
    map.addControl(draw);
    // Beschriftungen nur, wenn die Karte Schriften mitbringt
    const font = (style.layers || []).map(l => l.layout && l.layout['text-font']).find(f => Array.isArray(f));
    if (style.glyphs && font) ['mapbox-gl-draw-cold', 'mapbox-gl-draw-hot'].forEach((src, i) => map.addLayer({
      id: 'd-lab-' + i, type: 'symbol', source: src, filter: ['all', ['==', ['get', 'meta'], 'feature'], ['has', 'user_label']],
      layout: { 'text-field': ['get', 'user_label'], 'text-font': font, 'text-size': 13, 'text-offset': [0, 1.1], 'text-anchor': 'top', 'symbol-placement': 'point' },
      paint: { 'text-color': LAB[GS.theme][0], 'text-halo-color': LAB[GS.theme][1], 'text-halo-width': 1.5 },
    }));
    let saved = null; try { saved = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) {}
    if (saved && saved.features && saved.features.length) { draw.add(saved); fit(); }
    map.on('draw.create', e => { e.features.forEach(f => applyDefaults(f)); changed(); e.features.forEach(nullIsland); });
    map.on('draw.update', changed);
    map.on('draw.delete', changed);
    map.on('draw.selectionchange', panel);
    map.on('draw.modechange', tools);
    baseFilters(); applyKind();
    map.addSource('rt-prev', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
    map.addLayer({ id: 'rt-prev-c', type: 'line', source: 'rt-prev', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#ffffff', 'line-width': 7, 'line-opacity': 0.9 } });
    map.addLayer({ id: 'rt-prev', type: 'line', source: 'rt-prev', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#2f6fe0', 'line-width': 4 } });
    map.on('mousedown', () => { rt.selBefore = draw.getSelectedIds().length; });
    map.on('click', routeClick); map.on('click', wanderClick);
    changed(); tools();
    if (GS.theme !== baseTheme) themeDraw(GS.theme);
  });
}

// Hell/Dunkel umschalten: nur die Hintergrundkarte wird ausgetauscht, Gezeichnetes und Routen bleiben
async function themeDraw(t) {
  if (!map || !draw) return;
  ['d-lab-0', 'd-lab-1'].forEach(id => { if (map.getLayer(id)) { map.setPaintProperty(id, 'text-color', LAB[t][0]); map.setPaintProperty(id, 'text-halo-color', LAB[t][1]); } });
  if (!baseOk) {
    if (map.getLayer('bg')) map.setPaintProperty('bg', 'background-color', FB[t].bg);
    if (map.getLayer('w-f')) { map.setPaintProperty('w-f', 'fill-color', FB[t].land); map.setPaintProperty('w-l', 'line-color', FB[t].line); }
    return;
  }
  if (baseTheme === t) return;
  const my = ++swapping; let st;
  try { st = await getBase(t); } catch (e) { return; }
  if (my !== swapping || GS.theme !== t) return;
  if (st.sprite) try { map.setSprite(st.sprite); } catch (e) {}
  if (st.glyphs) try { map.setGlyphs(st.glyphs); } catch (e) {}
  baseIds.forEach(id => map.getLayer(id) && map.removeLayer(id));
  baseSrc.forEach(id => map.getSource(id) && map.removeSource(id));
  for (const k in st.sources) map.addSource(k, st.sources[k]);
  const first = (map.getStyle().layers[0] || {}).id;
  const ids = [];
  for (const l of st.layers) { try { map.addLayer(l, first); ids.push(l.id); } catch (e) {} }
  baseIds = ids; baseSrc = Object.keys(st.sources); baseTheme = t;
}
GS.onTheme(themeDraw);

const col = (k, d) => ['coalesce', ['get', 'user_' + k], d];
const STYLES = [
  { id: 'd-fill', type: 'fill', filter: ['all', ['==', '$type', 'Polygon']], paint: { 'fill-color': col('fill', QRED), 'fill-opacity': col('fill-opacity', 0.35) } },
  { id: 'd-fill-line', type: 'line', filter: ['all', ['==', '$type', 'Polygon']], layout: { 'line-join': 'round' }, paint: { 'line-color': col('stroke', QRED), 'line-width': col('stroke-width', 0) } },
  { id: 'd-line', type: 'line', filter: ['all', ['==', '$type', 'LineString'], ['!=', 'user_stroke-dashed', 1]], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': col('stroke', QRED), 'line-width': col('stroke-width', 2) } },
  { id: 'd-line-dash', type: 'line', filter: ['all', ['==', '$type', 'LineString'], ['==', 'user_stroke-dashed', 1]], paint: { 'line-color': col('stroke', QRED), 'line-width': col('stroke-width', 2), 'line-dasharray': [3, 2] } },
  { id: 'd-sel', type: 'line', filter: ['all', ['==', 'active', 'true'], ['!=', '$type', 'Point']], paint: { 'line-color': '#2f6fe0', 'line-width': 1.2, 'line-dasharray': [2, 2] } },
  { id: 'd-mid', type: 'circle', filter: ['all', ['==', 'meta', 'midpoint']], paint: { 'circle-radius': 3.5, 'circle-color': '#5b9dff', 'circle-stroke-color': '#fff', 'circle-stroke-width': 1 } },
  { id: 'd-vertex', type: 'circle', filter: ['all', ['==', 'meta', 'vertex'], ['==', '$type', 'Point']], paint: { 'circle-radius': 5.5, 'circle-color': '#2f6fe0', 'circle-stroke-color': '#fff', 'circle-stroke-width': 1.5 } },
  { id: 'd-point', type: 'circle', filter: ['all', ['==', '$type', 'Point'], ['==', 'meta', 'feature']], paint: { 'circle-radius': ['case', ['==', ['get', 'active'], 'true'], 7, 5.5], 'circle-color': '#1f2023', 'circle-stroke-color': ['case', ['==', ['get', 'active'], 'true'], '#2f6fe0', '#ffffff'], 'circle-stroke-width': 2 } },
];

// ---------- Objekte ----------
function applyDefaults(f) {
  const d = def[f.geometry.type] || {};
  for (const [k, v] of Object.entries(d)) draw.setFeatureProperty(f.id, k, v);
  draw.add(draw.get(f.id));
}
function setProp(k, v) {
  const sel = draw.getSelected().features; if (!sel.length) return;
  for (const f of sel) {
    draw.setFeatureProperty(f.id, k, v === null ? undefined : v);
    const g = draw.get(f.id); if (v === null) delete g.properties[k];
    draw.add(g);
    // neue Objekte derselben Art bekommen diesen Stil auch
    if (k !== 'label' && def[f.geometry.type]) { if (v === null) delete def[f.geometry.type][k]; else def[f.geometry.type][k] = v; }
  }
  changed();
}
function changed() {
  if (!draw) return;
  if (!Object.keys(orig).length) applyKind();
  const store = draw.getAll();
  try { localStorage.setItem(KEY, JSON.stringify(store)); } catch (e) {}
  const all = { features: store.features.filter(mine) };
  const sel = new Set(draw.getSelectedIds());
  $(LISTS[kind]).innerHTML = all.features.length ? all.features.map((f, i) =>
    `<li class="${sel.has(f.id) ? 'act' : ''}" data-id="${esc(f.id)}"><i class="k ${f.geometry.type.replace('Multi', '')}" style="--c:${esc(f.properties.fill || f.properties.stroke || '#9a9b9f')}"></i><span>${esc(f.properties.label || KIND[f.geometry.type.replace('Multi', '')] + ' ' + (i + 1))}</span><button type="button" data-del="${esc(f.id)}" aria-label="Löschen">×</button></li>`).join('')
    : `<li class="empty">${EMPTY[kind]}</li>`;
  const n = all.features.length, text = exportText();
  $('dN').textContent = GS.fmtN(n); $('dB').textContent = n ? GS.fmtB(new Blob([text]).size) : '0 KB';
  $('dDl').disabled = $('dCp').disabled = !n;
  panel();
}
function round(c) { return typeof c[0] === 'number' ? [Math.round(c[0] * 1e6) / 1e6, Math.round(c[1] * 1e6) / 1e6] : c.map(round); }
function exportText() {
  const fs = draw.getAll().features.filter(mine).map(f => {
    const p = {}; for (const k of QPROPS) if (f.properties[k] !== undefined && f.properties[k] !== '') p[k] = f.properties[k];
    return { type: 'Feature', properties: p, geometry: { type: f.geometry.type, coordinates: round(f.geometry.coordinates) } };
  });
  return JSON.stringify({ type: 'FeatureCollection', features: fs });
}
function fit() {
  const all = draw.getAll().features.filter(mine); if (!all.length) return;
  let x0 = 180, y0 = 90, x1 = -180, y1 = -90;
  const walk = c => { if (typeof c[0] === 'number') { x0 = Math.min(x0, c[0]); x1 = Math.max(x1, c[0]); y0 = Math.min(y0, c[1]); y1 = Math.max(y1, c[1]); } else c.forEach(walk); };
  all.forEach(f => walk(f.geometry.coordinates));
  map.fitBounds([[x0, y0], [x1, y1]], { padding: 60, maxZoom: 15, duration: 0 });
}

// ---------- Werkzeuge ----------
const MODES = { point: 'draw_point', line: 'draw_line_string', poly: 'draw_polygon', select: 'simple_select' };
const HINT = {
  draw_point: 'Auf die Karte klicken, um einen Punkt zu setzen.',
  draw_line_string: 'Für jeden Knick einmal klicken. Doppelklick oder Enter beendet die Linie, Esc bricht ab.',
  draw_polygon: 'Für jede Ecke einmal klicken. Doppelklick oder Enter schliesst die Fläche, Esc bricht ab.',
  simple_select: 'Objekt anklicken, um es zu stylen. Ziehen verschiebt es.',
  direct_select: 'Blaue Punkte ziehen, um die Form zu ändern. Kleine Punkte dazwischen fügen neue Punkte ein.',
};
function tools() {
  if (!draw) return;
  const m = draw.getMode();
  document.querySelectorAll('#dTools [data-t]').forEach(b => { const on = MODES[b.dataset.t] === m || (b.dataset.t === 'select' && m === 'direct_select'); b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
  $('dHint').textContent = HINT[m] || '';
}
$('dTools').addEventListener('click', e => {
  const b = e.target.closest('[data-t]'); if (!b || !draw) return;
  draw.changeMode(MODES[b.dataset.t]); tools();
});
$('dList').addEventListener('click', e => {
  const del = e.target.closest('[data-del]');
  if (del) { draw.delete(del.dataset.del); changed(); return; }
  const li = e.target.closest('li[data-id]'); if (!li) return;
  draw.changeMode('simple_select', { featureIds: [li.dataset.id] }); panel(); changed();
});
$('dClear').addEventListener('click', () => {
  if (!draw || !draw.getAll().features.length) return;
  if ($('dClear').dataset.sure !== '1') { $('dClear').dataset.sure = '1'; $('dClear').textContent = 'Wirklich alles löschen?'; setTimeout(() => { $('dClear').dataset.sure = ''; $('dClear').textContent = 'Alles löschen'; }, 3000); return; }
  draw.delete(draw.getAll().features.filter(mine).map(f => f.id)); $('dClear').dataset.sure = ''; $('dClear').textContent = 'Alles löschen'; changed();
});
$('dImp').addEventListener('click', () => {
  $('dImpMsg').textContent = '';
  try {
    const j = JSON.parse($('dImpTxt').value);
    const fc = j.type === 'FeatureCollection' ? j : j.type === 'Feature' ? { type: 'FeatureCollection', features: [j] } : { type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: j }] };
    const ids = draw.add(fc); $('dImpTxt').value = ''; changed(); fit();
    $('dImpMsg').textContent = ids.length + ' Objekt(e) übernommen.';
  } catch (e) { $('dImpMsg').textContent = 'Das ist kein gültiges GeoJSON.'; }
});

// ---------- Stil-Panel ----------
function swatches(cur, list) {
  return list.map(([n, h]) => `<button type="button" class="sw${cur === h ? ' on' : ''}" data-c="${esc(h)}" style="background:${esc(h)}" title="${esc(n)} ${esc(h)}" aria-label="${esc(n)}"></button>`).join('');
}
const lab = h => h ? (h === QRED ? 'Q-Rot' : GS.CNAME.get(h) || h) : 'Ohne';
const chip = h => `<i class="${h ? '' : 'none'}" style="${h ? 'background:' + esc(h) : ''}"></i>`;
function panel() {
  if (!draw) return;
  const sel = draw.getSelected().features, f = sel[0];
  $('dEmpty').hidden = !!f; $('dEdit').hidden = !f;
  if (!f) return;
  const t = f.geometry.type.replace('Multi', ''), p = f.properties;
  $('dKind').textContent = (isRoute(f) ? 'Route' : kindOf(f) === 'wander' ? 'Wanderroute' : KIND[t]) + (sel.length > 1 ? ` (${sel.length} gewählt)` : '');
  if (document.activeElement !== $('dLabel')) $('dLabel').value = p.label || '';
  $('dPoint').hidden = t !== 'Point'; $('dColors').hidden = t === 'Point';
  if (t === 'Point') {
    $('dType').value = p.type || 'point'; $('dPos').value = p.labelPosition || 'right';
    return;
  }
  if (f.id !== lastSel) { tgt = t === 'LineString' ? 'stroke' : 'fill'; lastSel = f.id; }
  if (t === 'LineString') tgt = 'stroke';
  $('dTg').hidden = t !== 'Polygon';
  const fill = p['fill-opacity'] === 0 ? null : (p.fill || QRED), stroke = (p['stroke-width'] === 0 && t === 'Polygon') ? null : (p.stroke || QRED);
  $('dTgFill').innerHTML = chip(fill) + '<span>Fläche<b>' + esc(lab(fill)) + '</b></span>';
  $('dTgStroke').innerHTML = chip(stroke) + '<span>Rand<b>' + esc(lab(stroke)) + '</b></span>';
  $('dTgFill').classList.toggle('on', tgt === 'fill'); $('dTgStroke').classList.toggle('on', tgt === 'stroke');
  const cur = tgt === 'fill' ? fill : stroke;
  const none = t === 'Polygon' ? `<button type="button" class="sw none${cur === null ? ' on' : ''}" data-c="" title="Ohne Farbe" aria-label="Ohne Farbe"></button>` : '';
  $('dSw1h').textContent = tgt === 'fill' ? 'Standard' : 'Linien';
  $('dSw1').innerHTML = none + swatches(cur, [['Q-Rot', QRED], ...(tgt === 'fill' ? GS.STD : GS.LINES)]);
  $('dSw2').innerHTML = swatches(cur, GS.SPEZ);
  $('dOpRow').hidden = tgt !== 'fill';
  const op = p['fill-opacity'] ?? 0.35; $('dOp').value = Math.round((op || 0.35) * 100); $('dOpTxt').textContent = Math.round((op || 0.35) * 100) + ' %'; $('dOp').disabled = fill === null;
  $('dWRow').hidden = tgt !== 'stroke';
  const w = p['stroke-width'] ?? (t === 'Polygon' ? 0 : 2); $('dW').value = w || 1; $('dWTxt').textContent = (w || 0) + ' px'; $('dW').disabled = stroke === null;
  $('dDashRow').hidden = t !== 'LineString'; $('dDash').checked = p['stroke-dashed'] === 1;
}
function pick(h) {
  const f = draw.getSelected().features[0]; if (!f) return;
  const poly = /Polygon/.test(f.geometry.type);
  if (tgt === 'fill') {
    if (h) { setProp('fill', h); setProp('fill-opacity', +$('dOp').value / 100 || 0.35); } else { setProp('fill', null); setProp('fill-opacity', 0); }
  } else if (h) { setProp('stroke', h); if (poly && !f.properties['stroke-width']) setProp('stroke-width', 1); }
  else { setProp('stroke', null); setProp('stroke-width', 0); }
}
$('dColors').addEventListener('click', e => { const b = e.target.closest('.sw[data-c]'); if (b) pick(b.dataset.c || null); });
$('dTgFill').addEventListener('click', () => { tgt = 'fill'; panel(); });
$('dTgStroke').addEventListener('click', () => { tgt = 'stroke'; panel(); });
$('dOp').addEventListener('input', () => setProp('fill-opacity', +$('dOp').value / 100));
$('dW').addEventListener('input', () => setProp('stroke-width', +$('dW').value));
$('dDash').addEventListener('change', () => setProp('stroke-dashed', $('dDash').checked ? 1 : null));
$('dLabel').addEventListener('input', () => setProp('label', $('dLabel').value.trim() || null));
$('dType').innerHTML = TYPES.map(([v, n]) => `<option value="${v}">${esc(n)} (${v})</option>`).join('');
$('dPos').innerHTML = POS.map(([v, n]) => `<option value="${v}">${esc(n)}</option>`).join('');
$('dType').addEventListener('change', () => setProp('type', $('dType').value));
$('dPos').addEventListener('change', () => setProp('labelPosition', $('dPos').value === 'right' ? null : $('dPos').value));

// ---------- Export ----------
$('dDl').addEventListener('click', async () => {
  const name = (GS.slug($('dFn').value.trim()) || 'zeichnung') + '.geojson';
  $('dMsg').textContent = await GS.saveText(name, exportText()) || '';
});
$('dCp').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText(exportText()); $('dCp').textContent = 'Kopiert ✓'; }
  catch (e) { $('dMsg').textContent = 'Kopieren nicht möglich.'; }
  setTimeout(() => { $('dCp').textContent = 'Kopieren'; }, 1500);
});

// ---------- Ort suchen (Nominatim, nur auf Enter, max. 1 Anfrage pro Sekunde) ----------
$('dF').addEventListener('submit', async e => {
  e.preventDefault();
  const q = $('dQ').value.trim(); if (!q || !map) return;
  const wait = 1100 - (Date.now() - lastSearch); if (wait > 0) await new Promise(r => setTimeout(r, wait));
  lastSearch = Date.now(); $('dRes').innerHTML = '<li class="dim">Suche …</li>';
  try {
    const r = await fetch(NOMINATIM + '?' + new URLSearchParams({ q, format: 'jsonv2', limit: 6, 'accept-language': 'de' }));
    const list = await r.json();
    $('dRes').innerHTML = list.length ? list.map(x => `<li data-bb="${esc(x.boundingbox.join(','))}"><div>${esc(x.name || x.display_name.split(',')[0])}<small>${esc(x.display_name)}</small></div></li>`).join('') : '<li class="dim">Nichts gefunden.</li>';
  } catch (err) { $('dRes').innerHTML = '<li class="dim">Suche nicht erreichbar.</li>'; }
});
$('dRes').addEventListener('click', e => {
  const li = e.target.closest('li[data-bb]'); if (!li) return;
  const [s, n, w, ea] = li.dataset.bb.split(',').map(Number);
  map.fitBounds([[w, s], [ea, n]], { padding: 40, maxZoom: 17, duration: 600 }); $('dRes').innerHTML = '';
});

GS.onMode(m => {
  if (!FN[m]) return;
  const fn = $('dFn'); if (!fn.value || fn.value === FN[kind]) fn.value = FN[m];
  kind = m; start(); if (map) setTimeout(() => map.resize(), 0);
  if (draw) { draw.changeMode('simple_select'); applyKind(); changed(); tools(); }
  routeMarkers();
});
if (FN[GS.mode]) { kind = GS.mode; start(); }

// ---------- Easter Egg: Null Island ----------
// Ein Punkt genau bei 0°/0° lässt kurz die (nicht existierende) Insel erscheinen. Ändert nichts am Export.
let islandOn = false;
function nullIsland(f) {
  if (islandOn || !f.geometry || f.geometry.type !== 'Point') return;
  const [x, y] = f.geometry.coordinates, a = map.project([0, 0]), b = map.project([x, y]);
  if (Math.hypot(a.x - b.x, a.y - b.y) > 30 && Math.hypot(x, y) > 0.1) return;   // grosszügig: 30 px oder 0.1°
  islandOn = true;
  const el = document.createElement('div'); el.className = 'nullisland';
  el.innerHTML = '<div class="ni"><svg width="70" height="54" viewBox="0 0 70 54" aria-hidden="true"><ellipse cx="35" cy="47" rx="33" ry="6" fill="#d0e2ec"/><ellipse cx="35" cy="44" rx="20" ry="6" fill="#e3b13e"/><path d="M36 44c0-10 -2-20 2-30" stroke="#704600" stroke-width="3" fill="none" stroke-linecap="round"/><path d="M38 14c-6-6-14-5-18 0c6-2 11-1 18 0zM38 14c4-7 12-8 17-4c-6 0-11 1-17 4zM38 14c-2-6-7-10-13-10c5 2 9 5 13 10zM38 14c6-2 13 1 15 7c-5-4-10-6-15-7zM38 14c-5 0-11 4-12 10c3-5 7-8 12-10z" fill="#478c5b"/><circle cx="40" cy="17" r="1.8" fill="#704600"/></svg><br><span>Willkommen auf Null Island 🏝</span></div>';
  const m = new maplibregl.Marker({ element: el, anchor: 'bottom', offset: [0, -8] }).setLngLat([0, 0]).addTo(map);
  setTimeout(() => { el.style.opacity = '0'; }, 4000);
  setTimeout(() => { m.remove(); islandOn = false; }, 4700);
}

// ---------- Zeichnen/Routen getrennt anzeigen ----------
const orig = {};
function baseFilters() {
  const ids = [...STYLES.map(x => x.id), 'd-lab-0', 'd-lab-1'];
  for (const id of ids) for (const L of [id + '.cold', id + '.hot', id]) if (map.getLayer(L) && !(L in orig)) orig[L] = map.getFilter(L) || null;
}
function applyKind() {
  if (!map || !draw) return;
  baseFilters();
  const k = kind === 'route' ? ['==', 'user_route', 1] : kind === 'wander' ? ['==', 'user_route', 2] : ['all', ['!=', 'user_route', 1], ['!=', 'user_route', 2]];
  // Beschriftungen nutzen die neue Ausdruckssyntax, die Draw-Ebenen die alte: nicht mischen
  const kx = kind === 'route' ? ['==', ['get', 'user_route'], 1] : kind === 'wander' ? ['==', ['get', 'user_route'], 2] : ['all', ['!=', ['get', 'user_route'], 1], ['!=', ['get', 'user_route'], 2]];
  for (const L in orig) if (map.getLayer(L)) { const kk = L.startsWith('d-lab') ? kx : k; map.setFilter(L, orig[L] ? ['all', orig[L], kk] : kk); }
  if (map.getLayer('rt-prev')) ['rt-prev', 'rt-prev-c'].forEach(l => map.setLayoutProperty(l, 'visibility', kind === 'route' ? 'visible' : 'none'));
  wanderLayers();
}

// ---------- Routen ----------
// Auto/Velo/zu Fuss: FOSSGIS-OSRM (routing.openstreetmap.de, max. 1 Anfrage/s, mit Quellenangabe)
// Zug: BRouter (brouter.de, Profil «rail»), Abschnitt für Abschnitt
const OSRM = { car: 'https://routing.openstreetmap.de/routed-car', bike: 'https://routing.openstreetmap.de/routed-bike', foot: 'https://routing.openstreetmap.de/routed-foot' };
const PNAME = { car: 'Auto', bike: 'Velo', foot: 'zu Fuss', rail: 'Zug' };
const rt = { prof: 'car', stops: [], line: null, km: 0, sec: 0, busy: 0, markers: [], lastCall: 0 };
const short = n => (n || '').split(',')[0].trim();
function routeClick(e) {
  if (kind !== 'route' || !draw) return;
  if (draw.getFeatureIdsAt(e.point).length) return;   // Klick auf bestehende Route = auswählen
  if (rt.selBefore || draw.getSelectedIds().length) { rt.selBefore = 0; draw.changeMode('simple_select'); panel(); changed(); return; }
  addStop([e.lngLat.lng, e.lngLat.lat], null);
}
function addStop(ll, name) {
  if (rt.stops.length >= 12) { $('rInfo').textContent = 'Maximal 12 Punkte.'; return; }
  const s = { ll, name }; rt.stops.push(s);
  if (!name) nameOf(s);
  routeMarkers(); stopsUI(); calc();
}
async function nameOf(s) {
  try {
    await nomWait();
    const r = await fetch('https://nominatim.openstreetmap.org/reverse?' + new URLSearchParams({ lat: s.ll[1], lon: s.ll[0], format: 'jsonv2', zoom: 12, 'accept-language': 'de' }));
    const j = await r.json(); const a = j.address || {};
    s.name = a.city || a.town || a.village || a.municipality || a.county || a.state || short(j.display_name) || null;
  } catch (e) {}
  stopsUI();
}
function routeMarkers() {
  rt.markers.forEach(m => m.remove()); rt.markers = [];
  if (!map || kind !== 'route') return;
  rt.stops.forEach((s, i) => {
    const el = document.createElement('div'); el.className = 'rpin';
    el.textContent = i === 0 ? 'A' : i === rt.stops.length - 1 ? 'B' : String(i);
    const m = new maplibregl.Marker({ element: el, draggable: true }).setLngLat(s.ll).addTo(map);
    m.on('dragend', () => { const p = m.getLngLat(); s.ll = [p.lng, p.lat]; s.name = null; nameOf(s); calc(); });
    rt.markers.push(m);
  });
}
function stopsUI() {
  const n = rt.stops.length;
  $('rStops').innerHTML = n ? rt.stops.map((s, i) => `<li data-i="${i}"${n > 1 ? ' class="drag" title="Zum Umsortieren ziehen"' : ''}>${n > 1 ? '<i class="grip" aria-hidden="true">⋮⋮</i>' : ''}<b>${i === 0 ? 'A' : i === n - 1 ? 'B' : i}</b><span>${esc(s.name || (s.ll[1].toFixed(4) + ', ' + s.ll[0].toFixed(4)))}</span><button type="button" data-rm="${i}" aria-label="Punkt entfernen" title="Entfernen">×</button></li>`).join('')
    : '<li class="empty">Noch kein Start gesetzt.</li>';
  if (n < 2) $('rInfo').textContent = n ? 'Jetzt das Ziel setzen.' : '';
  $('rTake').disabled = !rt.line;
}
function fmtDur(s) { const h = Math.floor(s / 3600), m = Math.round(s % 3600 / 60); return h >= 48 ? Math.round(s / 86400 * 10) / 10 + ' Tage' : h ? h + ' h ' + m + ' min' : m + ' min'; }
// ---------- Zug: lange Strecken automatisch in Teilstücke zerlegen ----------
// BRouter (brouter.de) lehnt sehr lange Strecken ab, OpenRailRouting (Geofabrik) schafft lange Strecken in einem Stück.
// Klappt beides nicht, wird die Strecke beim nächstgelegenen Bahnhof zur Mitte geteilt (höchstens 4 Ebenen tief).
const ORR = 'https://routing.openrailrouting.org/route';
const hav = (a, b) => { const R = 6371, r = Math.PI / 180, dLat = (b[1] - a[1]) * r, dLon = (b[0] - a[0]) * r; const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * r) * Math.cos(b[1] * r) * Math.sin(dLon / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(h)); };
async function brouter(a, b) {
  await waitTurn();
  const r = await fetch('https://brouter.de/brouter?' + new URLSearchParams({ lonlats: a.join(',') + '|' + b.join(','), profile: 'rail', alternativeidx: 0, format: 'geojson' }));
  if (!r.ok) return null;
  const j = await r.json(), f = j.features && j.features[0]; if (!f) return null;
  return { c: f.geometry.coordinates.map(p => [p[0], p[1]]), km: (+f.properties['track-length'] || 0) / 1000 };
}
async function orr(a, b) {
  await waitTurn();
  try {
    const r = await fetch(ORR + '?point=' + a[1].toFixed(6) + ',' + a[0].toFixed(6) + '&point=' + b[1].toFixed(6) + ',' + b[0].toFixed(6) + '&profile=all_tracks&points_encoded=false&instructions=false');
    if (!r.ok) return null;
    const j = await r.json(), p = j.paths && j.paths[0]; if (!p) return null;
    return { c: p.points.coordinates.map(q => [q[0], q[1]]), km: p.distance / 1000 };
  } catch (e) { return null; }
}
async function stationNear(p, km) {
  const d = Math.max(0.3, Math.min(3, km / 400)), x = p[0], y = p[1];
  try {
    await nomWait();
    const r = await fetch(NOMINATIM + '?' + new URLSearchParams({ format: 'jsonv2', q: 'railway station', limit: 10, bounded: 1, viewbox: [x - d, y + d, x + d, y - d].join(',') }));
    const j = (await r.json()).filter(e => e.category === 'railway' && e.type === 'station');
    if (!j.length) return p;
    j.sort((u, v) => hav(p, [+u.lon, +u.lat]) - hav(p, [+v.lon, +v.lat]));
    return [+j[0].lon, +j[0].lat];
  } catch (e) { return p; }
}
async function railLeg(a, b, depth, stale, info, cnt = { n: 1 }) {
  const km = hav(a, b);
  let r = km < 700 ? await brouter(a, b) : null;
  if (stale()) return null;
  if (!r) r = await orr(a, b);
  if (stale()) return null;
  if (!r && km >= 700 && km < 1200) r = await brouter(a, b);
  if (r) return r;
  if (depth >= 4 || km < 15) throw new Error('lang');
  const mid = await stationNear([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], km);
  if (stale()) return null;
  cnt.n++; info(cnt.n);
  const p = await railLeg(a, mid, depth + 1, stale, info, cnt); if (!p) return null;
  const q = await railLeg(mid, b, depth + 1, stale, info, cnt); if (!q) return null;
  return { c: p.c.concat(q.c.slice(1)), km: p.km + q.km };
}
function setPrev(coords) { if (map && map.getSource('rt-prev')) map.getSource('rt-prev').setData({ type: 'FeatureCollection', features: coords ? [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: coords } }] : [] }); }
let calcT = 0;
function calc() { clearTimeout(calcT); calcT = setTimeout(calcNow, 250); }
async function waitTurn() { const w = 1100 - (Date.now() - rt.lastCall); if (w > 0) await new Promise(r => setTimeout(r, w)); rt.lastCall = Date.now(); }
async function calcNow() {
  rt.line = null; setPrev(null); stopsUI();
  if (rt.stops.length < 2) return;
  const id = ++rt.busy, pts = rt.stops.map(s => s.ll);
  $('rInfo').textContent = 'Route wird berechnet …';
  try {
    let coords = [], km = 0, sec = 0;
    if (rt.prof === 'rail') {
      for (let i = 0; i < pts.length - 1; i++) {
        if (id !== rt.busy) return;
        const sec = pts.length > 2 ? ` (Abschnitt ${i + 1} von ${pts.length - 1})` : '';
        $('rInfo').textContent = 'Zugstrecke wird berechnet' + sec + ' …';
        const leg = await railLeg(pts[i], pts[i + 1], 0, () => id !== rt.busy, n => { $('rInfo').textContent = 'Zugstrecke wird berechnet' + sec + (n ? ` · ${n} Teilstücke` : '') + ' …'; });
        if (!leg) return;
        coords = coords.concat(i ? leg.c.slice(1) : leg.c); km += leg.km;
      }
    } else {
      await waitTurn();
      const r = await fetch(OSRM[rt.prof] + '/route/v1/driving/' + pts.map(p => p[0].toFixed(6) + ',' + p[1].toFixed(6)).join(';') + '?overview=full&geometries=geojson');
      const j = await r.json();
      if (j.code !== 'Ok' || !j.routes || !j.routes[0]) throw new Error(j.code === 'NoRoute' ? 'noroute' : 'fail');
      coords = j.routes[0].geometry.coordinates; km = j.routes[0].distance / 1000; sec = j.routes[0].duration;
    }
    if (id !== rt.busy) return;
    rt.line = simplify(coords, km); rt.km = km; rt.sec = sec;
    setPrev(rt.line);
    { let x0 = 180, y0 = 90, x1 = -180, y1 = -90; for (const [x, y] of rt.line) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
      const b = map.getBounds(); if (!(b.contains([x0, y0]) && b.contains([x1, y1]))) map.fitBounds([[x0, y0], [x1, y1]], { padding: 60, duration: 600 }); }
    $('rInfo').textContent = PNAME[rt.prof] + ': ' + GS.fmtN(Math.round(km)) + ' km' + (sec ? ' · ca. ' + fmtDur(sec) : '') + '. Gefällt sie dir? Dann «Route übernehmen».' + (rt.prof === 'rail' && km > 1500 ? ' Tipp: Der Zug nimmt den kürzesten Weg auf Schienen. Für eine bestimmte Linie (z. B. Transsib) Zwischenhalte setzen.' : '');
  } catch (e) {
    if (id !== rt.busy) return;
    $('rInfo').textContent = e.message === 'lang' ? 'Für diese Zugstrecke wurde keine Verbindung gefunden. Setze einen Zwischenhalt an einem grösseren Bahnhof und versuche es nochmals.'
      : e.message === 'noroute' ? 'Keine Route gefunden. Liegen Start und Ziel an einer Strasse bzw. einem Weg?'
      : 'Route konnte nicht berechnet werden. Bitte nochmals versuchen.';
  }
  stopsUI();
}
// Douglas-Peucker, Toleranz wächst mit der Länge (kurz: ~5 m, 1000 km: ~1 km)
function simplify(c, km) {
  const tol = Math.max(0.00005, Math.min(0.01, km / 1e6));
  if (c.length < 3) return c;
  const keep = new Uint8Array(c.length); keep[0] = keep[c.length - 1] = 1;
  const st = [[0, c.length - 1]];
  while (st.length) {
    const [a, b] = st.pop(); let md = 0, mi = -1;
    const [x1, y1] = c[a], [x2, y2] = c[b], dx = x2 - x1, dy = y2 - y1, L = dx * dx + dy * dy;
    for (let i = a + 1; i < b; i++) {
      let t = L ? ((c[i][0] - x1) * dx + (c[i][1] - y1) * dy) / L : 0; t = Math.max(0, Math.min(1, t));
      const ex = c[i][0] - (x1 + t * dx), ey = c[i][1] - (y1 + t * dy), d = ex * ex + ey * ey;
      if (d > md) { md = d; mi = i; }
    }
    if (mi > 0 && md > tol * tol) { keep[mi] = 1; st.push([a, mi], [mi, b]); }
  }
  return c.filter((_, i) => keep[i]);
}
$('rProf').addEventListener('click', e => {
  const b = e.target.closest('[data-p]'); if (!b) return;
  rt.prof = b.dataset.p; document.querySelectorAll('#rProf button').forEach(x => x.classList.toggle('on', x === b)); calc();
});
// Punkte in der Liste per Ziehen umsortieren (Maus und Touch)
$('rStops').addEventListener('pointerdown', e => {
  const li = e.target.closest('li.drag'); if (!li || e.target.closest('button') || e.button > 0) return;
  e.preventDefault();
  const ol = $('rStops'), y0 = e.clientY; let moved = false;
  li.classList.add('dragging');
  const move = ev => {
    const dy = ev.clientY - y0; if (!moved && Math.abs(dy) < 4) return; moved = true;
    for (const o of [...ol.children]) {
      if (o === li) continue; const r = o.getBoundingClientRect();
      if (ev.clientY < r.top + r.height / 2 && o.compareDocumentPosition(li) & Node.DOCUMENT_POSITION_FOLLOWING) { ol.insertBefore(li, o); break; }
      if (ev.clientY > r.top + r.height / 2 && o.compareDocumentPosition(li) & Node.DOCUMENT_POSITION_PRECEDING) { ol.insertBefore(li, o.nextSibling); }
    }
    const n = ol.children.length; [...ol.children].forEach((o, i) => { o.querySelector('b').textContent = i === 0 ? 'A' : i === n - 1 ? 'B' : i; });
  };
  const up = () => {
    window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up);
    li.classList.remove('dragging');
    const order = [...ol.children].map(o => +o.dataset.i);
    if (moved && order.some((v, i) => v !== i)) { rt.stops = order.map(i => rt.stops[i]); routeMarkers(); stopsUI(); calc(); }
    else stopsUI();
  };
  window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
});
$('rStops').addEventListener('click', e => { const b = e.target.closest('[data-rm]'); if (!b) return; rt.stops.splice(+b.dataset.rm, 1); routeMarkers(); stopsUI(); calc(); });
function resetRoute() { rt.busy++; rt.stops = []; rt.line = null; setPrev(null); routeMarkers(); stopsUI(); $('rInfo').textContent = ''; }
$('rReset').addEventListener('click', resetRoute);
$('rTake').addEventListener('click', () => {
  if (!rt.line || !draw) return;
  const a = short(rt.stops[0].name), b = short(rt.stops[rt.stops.length - 1].name);
  const props = { route: 1, ...def.LineString, label: a && b ? a + ' – ' + b : 'Route ' + PNAME[rt.prof] };
  const [id] = draw.add({ type: 'Feature', properties: props, geometry: { type: 'LineString', coordinates: rt.line } });
  resetRoute(); draw.changeMode('simple_select', { featureIds: [id] }); lastSel = null; changed(); panel();
});
$('wList').addEventListener('click', e => {
  const del = e.target.closest('[data-del]');
  if (del) { draw.delete(del.dataset.del); changed(); return; }
  const li = e.target.closest('li[data-id]'); if (!li) return;
  draw.changeMode('simple_select', { featureIds: [li.dataset.id] }); panel(); changed();
});
$('rList').addEventListener('click', e => {
  const del = e.target.closest('[data-del]');
  if (del) { draw.delete(del.dataset.del); changed(); return; }
  const li = e.target.closest('li[data-id]'); if (!li) return;
  draw.changeMode('simple_select', { featureIds: [li.dataset.id] }); panel(); changed();
});
$('rClear').addEventListener('click', () => {
  const ids = draw ? draw.getAll().features.filter(isRoute).map(f => f.id) : []; if (!ids.length) return;
  const b = $('rClear');
  if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = 'Wirklich alle Routen löschen?'; setTimeout(() => { b.dataset.sure = ''; b.textContent = 'Alle Routen löschen'; }, 3000); return; }
  draw.delete(ids); b.dataset.sure = ''; b.textContent = 'Alle Routen löschen'; changed();
});
$('rF').addEventListener('submit', async e => {
  e.preventDefault();
  const q = $('rQ').value.trim(); if (!q) return;
  await nomWait(); $('rRes').innerHTML = '<li class="dim">Suche …</li>';
  try {
    const r = await fetch(NOMINATIM + '?' + new URLSearchParams({ q, format: 'jsonv2', limit: 6, 'accept-language': 'de' }));
    const list = await r.json(); rt.res = list;
    $('rRes').innerHTML = list.length ? list.map((x, i) => `<li data-i="${i}"><div>${esc(x.name || short(x.display_name))}<small>${esc(x.display_name)}</small></div></li>`).join('') : '<li class="dim">Nichts gefunden.</li>';
  } catch (err) { $('rRes').innerHTML = '<li class="dim">Suche nicht erreichbar.</li>'; }
});
$('rRes').addEventListener('click', e => {
  const li = e.target.closest('li[data-i]'); if (!li || !rt.res) return;
  const x = rt.res[+li.dataset.i]; $('rRes').innerHTML = ''; $('rQ').value = '';
  addStop([+x.lon, +x.lat], x.name || short(x.display_name));
  if (map && rt.stops.length === 1) map.flyTo({ center: [+x.lon, +x.lat], zoom: 10, duration: 600 });
});
stopsUI();

// ---------- Wanderland: Schweizer Wanderrouten (SchweizMobil / ASTRA, opendata.swiss) auf swisstopo-Karte ----------
const GEOADMIN = 'https://api3.geo.admin.ch/rest/services/api/MapServer/';
const WMTS = l => `https://wmts.geo.admin.ch/1.0.0/${l}/default/current/3857/{z}/{x}/{y}`;
function wanderLayers() {
  if (!map || !draw || !map.isStyleLoaded()) return;
  if (!map.getSource('sw-farbe')) {
    const first = (map.getStyle().layers.find(l => /\.cold$|^d-|^rt-prev/.test(l.id)) || {}).id;
    const att = '© <a href="https://www.swisstopo.admin.ch" target="_blank" rel="noopener">swisstopo</a>';
    map.addSource('sw-farbe', { type: 'raster', tiles: [WMTS('ch.swisstopo.pixelkarte-farbe') + '.jpeg'], tileSize: 256, maxzoom: 18, attribution: att });
    map.addSource('sw-grau', { type: 'raster', tiles: [WMTS('ch.swisstopo.pixelkarte-grau') + '.jpeg'], tileSize: 256, maxzoom: 18, attribution: att });
    map.addSource('sw-wl', { type: 'raster', tiles: [WMTS('ch.astra.wanderland') + '.png'], tileSize: 256, maxzoom: 18, attribution: 'Wanderland: ASTRA, SchweizMobil' });
    map.addLayer({ id: 'sw-farbe', type: 'raster', source: 'sw-farbe', layout: { visibility: 'none' } }, first);
    map.addLayer({ id: 'sw-grau', type: 'raster', source: 'sw-grau', layout: { visibility: 'none' }, paint: { 'raster-brightness-min': 1, 'raster-brightness-max': 0.08, 'raster-contrast': 0.1 } }, first);
    map.addLayer({ id: 'sw-wl', type: 'raster', source: 'sw-wl', layout: { visibility: 'none' }, paint: { 'raster-opacity': 0.85 } }, first);
  }
  const on = kind === 'wander', dark = GS.theme === 'dark';
  map.setLayoutProperty('sw-farbe', 'visibility', on && !dark ? 'visible' : 'none');
  map.setLayoutProperty('sw-grau', 'visibility', on && dark ? 'visible' : 'none');
  map.setLayoutProperty('sw-wl', 'visibility', on ? 'visible' : 'none');
  $('wNote') && ($('wNote').hidden = !on);
}
GS.onTheme(() => setTimeout(wanderLayers, 0));
const shortName = t => (t || '').replace(/\s*\(.*\)\s*$/, '').trim() || t;
// Teilstücke einer MultiLineString möglichst zu einer Linie verbinden (Q mag einfache Linien am liebsten)
function stitch(parts) {
  const near = (a, b) => Math.abs(a[0] - b[0]) < 0.0007 && Math.abs(a[1] - b[1]) < 0.0007;
  const left = parts.filter(p => p.length > 1).map(p => p.slice()); if (!left.length) return [];
  const out = [left.shift()];
  while (left.length) {
    const cur = out[out.length - 1]; let hit = false;
    for (let i = 0; i < left.length; i++) {
      const p = left[i], s = cur[0], e = cur[cur.length - 1];
      if (near(e, p[0])) cur.push(...p.slice(1));
      else if (near(e, p[p.length - 1])) cur.push(...p.reverse().slice(1));
      else if (near(s, p[p.length - 1])) cur.unshift(...p.slice(0, -1));
      else if (near(s, p[0])) cur.unshift(...p.reverse().slice(0, -1));
      else continue;
      left.splice(i, 1); hit = true; break;
    }
    if (!hit) out.push(left.shift());
  }
  return out;
}
function lenKm(c) { let k = 0; for (let i = 1; i < c.length; i++) k += hav(c[i - 1], c[i]); return k; }
function wanderFeature(geoms, label, meta) {
  let parts = [];
  for (const g of geoms) parts = parts.concat(g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : []);
  parts = stitch(parts.map(p => p.map(q => [q[0], q[1]])));
  const km = parts.reduce((a, p) => a + lenKm(p), 0);
  parts = parts.map(p => simplify(p, Math.max(20, km)));
  const geometry = parts.length === 1 ? { type: 'LineString', coordinates: parts[0] } : { type: 'MultiLineString', coordinates: parts };
  return { type: 'Feature', properties: { route: 2, wl: meta, ...def.LineString, label }, geometry, km };
}
function addWander(feat) {
  const ex = draw.getAll().features.find(f => f.properties.route === 2 && f.properties.wl === feat.properties.wl);
  if (ex) { draw.changeMode('simple_select', { featureIds: [ex.id] }); panel(); changed(); $('wInfo').textContent = 'Diese Route ist schon in der Liste.'; return; }
  const km = feat.km; delete feat.km;
  const [id] = draw.add(feat);
  draw.changeMode('simple_select', { featureIds: [id] }); lastSel = null; changed(); panel();
  const c = feat.geometry.type === 'LineString' ? [feat.geometry.coordinates] : feat.geometry.coordinates;
  let x0 = 180, y0 = 90, x1 = -180, y1 = -90; c.flat().forEach(([x, y]) => { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); });
  map.fitBounds([[x0, y0], [x1, y1]], { padding: 60, maxZoom: 14, duration: 600 });
  $('wInfo').textContent = feat.properties.label + ': ' + GS.fmtN(Math.round(km)) + ' km übernommen. Rechts färben und exportieren.';
}
async function getStage(fid) {
  const r = await fetch(GEOADMIN + 'ch.astra.wanderland/' + encodeURIComponent(fid) + '?geometryFormat=geojson&sr=4326&lang=de');
  if (!r.ok) throw 0; return (await r.json()).feature;
}
async function wanderClick(e) {
  if (kind !== 'wander' || !draw) return;
  if (draw.getFeatureIdsAt(e.point).length) return;
  if (draw.getSelectedIds().length) { draw.changeMode('simple_select'); panel(); changed(); }
  const b = map.getBounds(), cv = map.getCanvas();
  const q = new URLSearchParams({ geometry: e.lngLat.lng + ',' + e.lngLat.lat, geometryType: 'esriGeometryPoint', sr: 4326, layers: 'all:ch.astra.wanderland', tolerance: 8, mapExtent: [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()].join(','), imageDisplay: cv.clientWidth + ',' + cv.clientHeight + ',96', returnGeometry: false, lang: 'de' });
  $('wInfo').textContent = 'Suche Wanderroute an dieser Stelle …';
  try {
    const r = await fetch(GEOADMIN + 'identify?' + q); const j = await r.json();
    const hits = (j.results || []).filter(x => x.layerBodId === 'ch.astra.wanderland');
    if (!hits.length) { $('wInfo').textContent = 'Hier ist keine Wanderland-Route. Auf eine farbige Route der Karte klicken (reinzoomen hilft).'; return; }
    showResults(hits.map(h => ({ id: h.featureId, title: h.attributes.chmobil_title || h.attributes.label, nr: h.attributes.chmobil_route_number })), 'An dieser Stelle:');
  } catch (err) { $('wInfo').textContent = 'Der Kartendienst des Bundes ist gerade nicht erreichbar. Bitte nochmals versuchen.'; }
}
let wRes = [];
function showResults(list, head) {
  wRes = list;
  // nach Routennummer gruppieren: zuerst «ganze Route», dann die Etappen
  const byNr = new Map(); list.forEach(x => { const k = x.nr != null ? String(x.nr) : x.id; if (!byNr.has(k)) byNr.set(k, []); byNr.get(k).push(x); });
  let html = head ? `<li class="wh">${esc(head)}</li>` : '';
  for (const [nr, xs] of byNr) {
    const name = shortName(xs[0].title);
    html += `<li data-nr="${esc(nr)}"><b>Ganze Route ${esc(nr)}</b><small>${esc(name)}</small></li>`;
    xs.slice(0, 40).forEach(x => { html += `<li data-fid="${esc(x.id)}" class="et"><b>Etappe ${esc(x.id)}</b><small>${esc(x.title)}</small></li>`; });
  }
  $('wRes').innerHTML = html || '<li class="wh">Nichts gefunden.</li>';
  $('wInfo').textContent = list.length ? 'Ganze Route oder einzelne Etappe anklicken.' : '';
}
async function findWander(q) {
  const num = /^\d{1,3}$/.test(q.trim());
  const p = new URLSearchParams({ layer: 'ch.astra.wanderland', searchText: q.trim(), searchField: num ? 'chmobil_route_number' : 'chmobil_title', returnGeometry: false, contains: !num, lang: 'de' });
  const r = await fetch(GEOADMIN + 'find?' + p); const j = await r.json();
  return (j.results || []).map(h => ({ id: h.featureId, title: h.attributes.chmobil_title || h.attributes.label, nr: h.attributes.chmobil_route_number }));
}
$('wF').addEventListener('submit', async e => {
  e.preventDefault(); const q = $('wQ').value.trim(); if (!q) return;
  $('wInfo').textContent = 'Suche …';
  try { showResults(await findWander(q)); } catch (err) { $('wInfo').textContent = 'Der Kartendienst des Bundes ist gerade nicht erreichbar. Bitte nochmals versuchen.'; }
});
$('wRes').addEventListener('click', async e => {
  const li = e.target.closest('li[data-fid], li[data-nr]'); if (!li || !draw) return;
  try {
    if (li.dataset.fid) {
      $('wInfo').textContent = 'Lade Etappe …';
      const f = await getStage(li.dataset.fid);
      addWander(wanderFeature([f.geometry], f.properties.chmobil_title || f.properties.label, 'e:' + li.dataset.fid));
    } else {
      const nr = li.dataset.nr;
      $('wInfo').textContent = 'Lade alle Etappen von Route ' + nr + ' …';
      let stages = /^\d+$/.test(nr) ? await findWander(nr) : wRes.filter(x => x.id === nr);
      stages = stages.filter(x => String(x.nr) === nr || x.id === nr);
      if (!stages.length) throw 0;
      const geoms = [];
      for (let i = 0; i < stages.length; i++) { $('wInfo').textContent = `Lade Etappe ${i + 1} von ${stages.length} …`; geoms.push((await getStage(stages[i].id)).geometry); }
      addWander(wanderFeature(geoms, shortName(stages[0].title) + (/^\d+$/.test(nr) ? ' (Route ' + nr + ')' : ''), 'r:' + nr));
    }
  } catch (err) { $('wInfo').textContent = 'Route konnte nicht geladen werden. Bitte nochmals versuchen.'; }
});
$('wClear').addEventListener('click', () => {
  const ids = draw ? draw.getAll().features.filter(f => kindOf(f) === 'wander').map(f => f.id) : []; if (!ids.length) return;
  const b = $('wClear');
  if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = 'Wirklich alle löschen?'; setTimeout(() => { b.dataset.sure = ''; b.textContent = 'Alle Wanderrouten löschen'; }, 3000); return; }
  draw.delete(ids); b.dataset.sure = ''; b.textContent = 'Alle Wanderrouten löschen'; changed();
});
}
