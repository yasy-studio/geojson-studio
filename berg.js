// GeoJSON Studio – 3D-Bergkarte: Gelände in 3D, swisstopo-Karte, Wanderwege, eigene GPX/KML/GeoJSON mit Höhenprofil
{
const $ = id => document.getElementById(id);
const GS = window.GS, esc = GS.esc;
const STY = { light: 'https://tiles.openfreemap.org/styles/positron', dark: 'https://tiles.openfreemap.org/styles/dark' };
// Höhendaten: Terrain Tiles (Mapzen/Tilezen) auf AWS Open Data, frei mit Quellenangabe
const DEM = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';
const WMTS = l => `https://wmts.geo.admin.ch/1.0.0/${l}/default/current/3857/{z}/{x}/{y}`;
const GEOADMIN = 'https://api3.geo.admin.ch/rest/services/api/MapServer/';
const SWISS = '© <a href="https://www.swisstopo.admin.ch" target="_blank" rel="noopener">swisstopo</a>';
const FIRST = ['#ce4631', '#1b87aa', '#df7c18', '#ae49a2', '#478c5b', '#374e8e'];
const COLORS = FIRST.concat(GS.SPEZ.map(c => c[1]).filter(h => !FIRST.includes(h) && !['#cdcdd1', '#d5cdb9', '#7e7e8f'].includes(h)));
let map = null, started = false, items = [], selId = null, nextId = 1, marker = null;
const opt = { base: 'foto', wl: false, ww: false, ex: 1.3, three: true };

// ---------- Karte ----------
async function getStyle(t) {
  try { const r = await fetch(STY[t]); if (!r.ok) throw 0; return await r.json(); }
  catch (e) { return { version: 8, sources: {}, layers: [{ id: 'bg', type: 'background', paint: { 'background-color': t === 'dark' ? '#0e0f11' : '#e9e9ec' } }] }; }
}
async function start() {
  if (started) return; started = true;
  const style = await getStyle(GS.theme);
  map = new maplibregl.Map({ container: 'bmap', style, center: [7.6586, 45.9763], zoom: 12.9, pitch: 72, bearing: -128, maxPitch: 85, attributionControl: { compact: true } });
  map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'top-right');
  GS.coords && GS.coords(map);
  map.on('style.load', addOwn);
  map.on('click', clickRoute);
  setupDrop();
}
function firstSymbol() { const l = map.getStyle().layers.find(x => x.type === 'symbol'); return l && l.id; }
function addOwn() {
  if (map.getSource('dem')) return;
  const dark = GS.theme === 'dark', before = firstSymbol();
  const att = 'Höhen: <a href="https://registry.opendata.aws/terrain-tiles/" target="_blank" rel="noopener">Terrain Tiles</a> (Mapzen, AWS)';
  map.addSource('dem', { type: 'raster-dem', tiles: [DEM], encoding: 'terrarium', tileSize: 256, maxzoom: 15, attribution: att });
  map.addSource('dem-hs', { type: 'raster-dem', tiles: [DEM], encoding: 'terrarium', tileSize: 256, maxzoom: 15 });
  map.addLayer({ id: 'b-hs', type: 'hillshade', source: 'dem-hs', paint: { 'hillshade-exaggeration': 0.5, 'hillshade-shadow-color': dark ? '#000000' : '#5a5a66', 'hillshade-highlight-color': dark ? '#3a3d43' : '#ffffff' } }, before);
  map.addSource('b-farbe', { type: 'raster', tiles: [WMTS('ch.swisstopo.pixelkarte-farbe') + '.jpeg'], tileSize: 256, maxzoom: 18, bounds: [5.9, 45.8, 10.5, 47.9], attribution: SWISS });
  map.addSource('b-grau', { type: 'raster', tiles: [WMTS('ch.swisstopo.pixelkarte-grau') + '.jpeg'], tileSize: 256, maxzoom: 18, bounds: [5.9, 45.8, 10.5, 47.9], attribution: SWISS });
  map.addSource('b-ww', { type: 'raster', tiles: [WMTS('ch.swisstopo.swisstlm3d-wanderwege') + '.png'], tileSize: 256, maxzoom: 18, bounds: [5.9, 45.8, 10.5, 47.9], attribution: SWISS });
  map.addSource('b-wl', { type: 'raster', tiles: [WMTS('ch.astra.wanderland') + '.png'], tileSize: 256, maxzoom: 18, bounds: [5.9, 45.8, 10.5, 47.9], attribution: 'Wanderland: ASTRA, SchweizMobil' });
  map.addSource('b-foto', { type: 'raster', tiles: [WMTS('ch.swisstopo.swissimage') + '.jpeg'], tileSize: 256, maxzoom: 19, bounds: [5.9, 45.8, 10.5, 47.9], attribution: SWISS });
  map.addLayer({ id: 'b-farbe', type: 'raster', source: 'b-farbe' }, before);
  map.addLayer({ id: 'b-foto', type: 'raster', source: 'b-foto' }, before);
  map.addLayer({ id: 'b-grau', type: 'raster', source: 'b-grau', paint: { 'raster-brightness-min': 0.72, 'raster-brightness-max': 0.1, 'raster-contrast': -0.2 } }, before);
  map.addLayer({ id: 'b-ww', type: 'raster', source: 'b-ww', paint: { 'raster-opacity': 0.9 } }, before);
  map.addLayer({ id: 'b-wl', type: 'raster', source: 'b-wl', paint: { 'raster-opacity': 0.55 } }, before);
  map.addSource('own', { type: 'geojson', data: fc() });
  const isSel = ['==', ['get', '_id'], selId || -1];
  map.addLayer({ id: 'own-poly', type: 'fill', source: 'own', filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'fill-color': ['get', '_c'], 'fill-opacity': 0.3 } });
  map.addLayer({ id: 'own-case', type: 'line', source: 'own', filter: ['!=', ['geometry-type'], 'Point'], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#ffffff', 'line-width': ['case', isSel, 8, 6], 'line-opacity': 0.85 } });
  map.addLayer({ id: 'own-line', type: 'line', source: 'own', filter: ['!=', ['geometry-type'], 'Point'], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ['get', '_c'], 'line-width': ['case', isSel, 5, 3.5] } });
  map.addLayer({ id: 'own-pt', type: 'circle', source: 'own', filter: ['==', ['geometry-type'], 'Point'], paint: { 'circle-radius': 6, 'circle-color': ['get', '_c'], 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 2 } });
  if (map.getStyle().glyphs) {
    const font = (map.getStyle().layers.find(l => l.layout && Array.isArray(l.layout['text-font'])) || { layout: { 'text-font': ['Noto Sans Regular'] } }).layout['text-font'];
    map.addLayer({ id: 'own-lab', type: 'symbol', source: 'own', filter: ['==', ['geometry-type'], 'Point'], layout: { 'text-field': ['get', 'name'], 'text-font': font, 'text-size': 12, 'text-offset': [0, 1.1], 'text-anchor': 'top' }, paint: { 'text-color': dark ? '#f0f0f0' : '#222', 'text-halo-color': dark ? '#000' : '#fff', 'text-halo-width': 1.5 } });
  }
  try { map.setSky({ 'sky-color': dark ? '#0b0d12' : '#bfd8ef', 'horizon-color': dark ? '#1c2030' : '#eef3f8', 'fog-color': dark ? '#15171c' : '#eef1f4', 'sky-horizon-blend': 0.6, 'horizon-fog-blend': 0.5, 'fog-ground-blend': 0.6 }); } catch (e) {}
  applyOpt();
}
function applyOpt() {
  if (!map || !map.getSource('dem')) return;
  const dark = GS.theme === 'dark', vis = (id, on) => map.getLayer(id) && map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
  vis('b-farbe', opt.base === 'lk' && !dark); vis('b-grau', opt.base === 'lk' && dark); vis('b-foto', opt.base === 'foto'); vis('b-wl', opt.wl); vis('b-ww', opt.ww);
  map.setTerrain(opt.three ? { source: 'dem', exaggeration: opt.ex } : null);
}
function fc() {
  const fs = [];
  items.forEach(it => it.fc.features.forEach(f => fs.push({ type: 'Feature', properties: { name: f.properties.name || '', _id: it.id, _c: it.color }, geometry: f.geometry })));
  return { type: 'FeatureCollection', features: fs };
}
function refresh() {
  if (map && map.getSource('own')) {
    map.getSource('own').setData(fc());
    const isSel = ['==', ['get', '_id'], selId || -1];
    map.setPaintProperty('own-line', 'line-width', ['case', isSel, 5, 3.5]);
    map.setPaintProperty('own-case', 'line-width', ['case', isSel, 8, 6]);
  }
  $('bList').innerHTML = items.length ? items.map(it => `<li data-id="${it.id}" class="${it.id === selId ? 'act' : ''}"><i class="k LineString" style="--c:${esc(it.color)}"></i><span>${esc(it.name)}</span><button type="button" data-del="${it.id}" aria-label="Entfernen">×</button></li>`).join('')
    : '<li class="empty">Noch keine Daten.</li>';
  const it = items.find(x => x.id === selId);
  $('bStyle').hidden = !it;
  if (it) {
    if (document.activeElement !== $('bLabel')) $('bLabel').value = it.name;
    $('bSw').innerHTML = COLORS.map(h => `<button type="button" class="sw${h === it.color ? ' on' : ''}" data-c="${h}" style="background:${h}" aria-label="${esc((GS.SPEZ.find(c => c[1] === h) || [''])[0])}"></button>`).join('');
  }
  const text = exportText();
  $('bN').textContent = GS.fmtN(items.reduce((a, x) => a + x.fc.features.length, 0));
  $('bB').textContent = items.length ? GS.fmtB(new Blob([text]).size) : '0 KB';
  $('bDl').disabled = $('bCp').disabled = !items.length;
  profile();
}

// ---------- Eigene Dateien: GPX, KML, GeoJSON ----------
const num = v => { const n = parseFloat(v); return isFinite(n) ? n : null; };
function parseGPX(xml) {
  const fs = [], txt = (el, t) => { const x = el.getElementsByTagName(t)[0]; return x ? x.textContent.trim() : ''; };
  const pts = list => [...list].map(p => { const e = num(txt(p, 'ele')); const c = [+p.getAttribute('lon'), +p.getAttribute('lat')]; if (e !== null) c.push(e); return c; }).filter(c => isFinite(c[0]) && isFinite(c[1]));
  for (const trk of xml.getElementsByTagName('trk')) {
    const segs = [...trk.getElementsByTagName('trkseg')].map(s => pts(s.getElementsByTagName('trkpt'))).filter(s => s.length > 1);
    if (segs.length) fs.push({ type: 'Feature', properties: { name: txt(trk, 'name') }, geometry: segs.length === 1 ? { type: 'LineString', coordinates: segs[0] } : { type: 'MultiLineString', coordinates: segs } });
  }
  for (const rte of xml.getElementsByTagName('rte')) { const c = pts(rte.getElementsByTagName('rtept')); if (c.length > 1) fs.push({ type: 'Feature', properties: { name: txt(rte, 'name') }, geometry: { type: 'LineString', coordinates: c } }); }
  for (const w of xml.getElementsByTagName('wpt')) { const c = pts([w]); if (c.length) fs.push({ type: 'Feature', properties: { name: txt(w, 'name') }, geometry: { type: 'Point', coordinates: c[0] } }); }
  return fs;
}
function parseKML(xml) {
  const fs = [], cs = s => s.trim().split(/\s+/).map(t => t.split(',').map(Number)).filter(c => c.length >= 2 && isFinite(c[0]) && isFinite(c[1])).map(c => c.length > 2 && isFinite(c[2]) ? [c[0], c[1], c[2]] : [c[0], c[1]]);
  for (const pm of xml.getElementsByTagName('Placemark')) {
    const nm = (pm.getElementsByTagName('name')[0] || {}).textContent || '';
    const geoms = [];
    for (const g of pm.getElementsByTagName('LineString')) { const c = cs((g.getElementsByTagName('coordinates')[0] || {}).textContent || ''); if (c.length > 1) geoms.push({ type: 'LineString', coordinates: c }); }
    for (const g of pm.getElementsByTagName('Polygon')) { const o = g.getElementsByTagName('outerBoundaryIs')[0] || g; const c = cs((o.getElementsByTagName('coordinates')[0] || {}).textContent || ''); if (c.length > 3) geoms.push({ type: 'Polygon', coordinates: [c] }); }
    for (const g of pm.getElementsByTagName('Point')) { const c = cs((g.getElementsByTagName('coordinates')[0] || {}).textContent || ''); if (c.length) geoms.push({ type: 'Point', coordinates: c[0] }); }
    const tr = pm.getElementsByTagNameNS('*', 'coord');
    if (tr.length > 1) geoms.push({ type: 'LineString', coordinates: [...tr].map(t => t.textContent.trim().split(/\s+/).map(Number)).filter(c => isFinite(c[0]) && isFinite(c[1])) });
    geoms.forEach(geometry => fs.push({ type: 'Feature', properties: { name: nm.trim() }, geometry }));
  }
  return fs;
}
function parseGeoJSON(j) {
  const fs = j.type === 'FeatureCollection' ? j.features : j.type === 'Feature' ? [j] : j.type && j.coordinates ? [{ type: 'Feature', properties: {}, geometry: j }] : [];
  return fs.filter(f => f && f.geometry).map(f => ({ type: 'Feature', properties: { name: (f.properties && (f.properties.label || f.properties.name)) || '' }, geometry: f.geometry }));
}
async function loadFiles(files) {
  for (const file of files) {
    let fs = [];
    try {
      const t = await file.text(), low = file.name.toLowerCase();
      if (/\.(geo)?json$/.test(low) || /^\s*[{[]/.test(t)) fs = parseGeoJSON(JSON.parse(t));
      else { const xml = new DOMParser().parseFromString(t, 'application/xml'); fs = /\.gpx$/.test(low) || xml.getElementsByTagName('gpx').length ? parseGPX(xml) : parseKML(xml); }
    } catch (e) { fs = []; }
    if (!fs.length) { $('bMsg').textContent = file.name + ': keine Geodaten gefunden (GPX, KML oder GeoJSON).'; continue; }
    addItem(file.name.replace(/\.[^.]+$/, ''), fs);
    $('bMsg').textContent = '';
  }
}
function addItem(name, fs, color) {
  const it = { id: nextId++, name, color: color || COLORS[(nextId - 2) % COLORS.length], fc: { type: 'FeatureCollection', features: fs } };
  items.push(it); selId = it.id; refresh(); fitItem(it);
}
function bbox(fs) {
  let x0 = 180, y0 = 90, x1 = -180, y1 = -90;
  const walk = c => { if (typeof c[0] === 'number') { x0 = Math.min(x0, c[0]); x1 = Math.max(x1, c[0]); y0 = Math.min(y0, c[1]); y1 = Math.max(y1, c[1]); } else c.forEach(walk); };
  fs.forEach(f => walk(f.geometry.coordinates)); return [[x0, y0], [x1, y1]];
}
function fitItem(it) { if (!map) return; map.fitBounds(bbox(it.fc.features), { padding: 80, maxZoom: 15, pitch: opt.three ? 60 : 0, duration: 900 }); map.once('idle', profile); }
function setupDrop() {
  const zone = document.querySelector('main.mapbox'), dz = $('bDrop');
  const over = e => { if (GS.mode !== 'berg' || !e.dataTransfer || ![...e.dataTransfer.types].includes('Files')) return; e.preventDefault(); dz.classList.add('on'); zone.classList.add('dropping'); };
  const leave = () => { dz.classList.remove('on'); zone.classList.remove('dropping'); };
  [zone, dz].forEach(el => { el.addEventListener('dragover', over); el.addEventListener('dragleave', leave); el.addEventListener('drop', e => { if (GS.mode !== 'berg') return; e.preventDefault(); leave(); loadFiles(e.dataTransfer.files); }); });
}

// ---------- Wanderland-Route per Klick übernehmen ----------
async function clickRoute(e) {
  if (!opt.wl || GS.mode !== 'berg') return;
  if (map.queryRenderedFeatures(e.point, { layers: ['own-line', 'own-pt'] }).length) {
    const f = map.queryRenderedFeatures(e.point, { layers: ['own-line', 'own-pt'] })[0]; selId = f.properties._id; refresh(); return;
  }
  const b = map.getBounds(), cv = map.getCanvas();
  const q = new URLSearchParams({ geometry: e.lngLat.lng + ',' + e.lngLat.lat, geometryType: 'esriGeometryPoint', sr: 4326, layers: 'all:ch.astra.wanderland', tolerance: 8, mapExtent: [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()].join(','), imageDisplay: cv.clientWidth + ',' + cv.clientHeight + ',96', returnGeometry: true, geometryFormat: 'geojson', lang: 'de' });
  try {
    const j = await (await fetch(GEOADMIN + 'identify?' + q)).json();
    const h = (j.results || []).find(x => x.layerBodId === 'ch.astra.wanderland'); if (!h || !h.geometry) return;
    const name = (h.properties && (h.properties.chmobil_title || h.properties.label)) || 'Wanderroute';
    if (items.some(it => it.name === name)) return;
    addItem(name, [{ type: 'Feature', properties: { name }, geometry: h.geometry }]);
  } catch (err) {}
}

// ---------- Höhenprofil ----------
const hav = (a, b) => { const R = 6371, r = Math.PI / 180, dLat = (b[1] - a[1]) * r, dLon = (b[0] - a[0]) * r; const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * r) * Math.cos(b[1] * r) * Math.sin(dLon / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(h)); };
let prof = null;
function profile() {
  const it = items.find(x => x.id === selId), box = $('bProf');
  const lines = it ? it.fc.features.filter(f => /LineString/.test(f.geometry.type)) : [];
  if (!lines.length) { box.innerHTML = '<p class="empty">Eine Linie (z. B. GPX-Track) wählen, dann erscheint hier das Höhenprofil.</p>'; prof = null; return; }
  let coords = [];
  lines.forEach(f => (f.geometry.type === 'LineString' ? [f.geometry.coordinates] : f.geometry.coordinates).forEach(c => { coords = coords.concat(c); }));
  const step = Math.max(1, Math.floor(coords.length / 400)), pts = [];
  let d = 0, prev = null, missing = 0;
  coords.forEach((c, i) => {
    if (prev) d += hav(prev, c); prev = c;
    if (i % step && i !== coords.length - 1) return;
    let z = c.length > 2 && isFinite(c[2]) ? c[2] : null;
    if (z === null && map && map.getTerrain()) { const q = map.queryTerrainElevation([c[0], c[1]]); z = q == null ? null : q / (opt.ex || 1); }
    if (z === null) missing++;
    pts.push({ d, z, c });
  });
  const ok = pts.filter(p => p.z !== null);
  if (ok.length < 2) { box.innerHTML = '<p class="empty">Höhen werden geladen … (3D einschalten und kurz warten)</p>'; prof = null; return; }
  let up = 0, down = 0, last = ok[0].z;
  ok.forEach(p => { const dz = p.z - last; if (Math.abs(dz) >= 5) { if (dz > 0) up += dz; else down -= dz; last = p.z; } });
  const zmin = Math.min(...ok.map(p => p.z)), zmax = Math.max(...ok.map(p => p.z)), D = pts[pts.length - 1].d || 1;
  const W = 300, H = 120, pad = 4, rng = Math.max(50, zmax - zmin);
  const X = v => pad + (v / D) * (W - 2 * pad), Y = z => H - pad - ((z - zmin) / rng) * (H - 2 * pad - 10);
  const path = ok.map((p, i) => (i ? 'L' : 'M') + X(p.d).toFixed(1) + ',' + Y(p.z).toFixed(1)).join('');
  const col = it.color;
  box.innerHTML = `<svg id="bSvg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Höhenprofil">
    <path d="${path}L${X(D)},${H - pad}L${X(0)},${H - pad}Z" fill="${col}" fill-opacity=".22"/><path d="${path}" fill="none" stroke="${col}" stroke-width="2" vector-effect="non-scaling-stroke"/>
    <line id="bCur" x1="0" x2="0" y1="0" y2="${H}" stroke="var(--ink)" stroke-width="1" vector-effect="non-scaling-stroke" opacity="0"/></svg>
    <div class="bpx"><span>tiefster Punkt ${GS.fmtN(Math.round(zmin))} m</span><span id="bCurTxt"></span><span>höchster ${GS.fmtN(Math.round(zmax))} m</span></div>
    <div class="stats bst"><div class="stat"><b>${D.toFixed(1).replace('.', ',')} km</b><span>Distanz</span></div><div class="stat"><b>↑ ${GS.fmtN(Math.round(up))} m</b><span>Aufstieg · ↓ ${GS.fmtN(Math.round(down))} m</span></div></div>
    ${missing ? '<p class="pov">Höhen teils aus dem Geländemodell (ungefähr).</p>' : ''}`;
  prof = { pts, D, X, W };
  const svg = $('bSvg');
  svg.addEventListener('pointermove', e => {
    const r = svg.getBoundingClientRect(), dd = ((e.clientX - r.left) / r.width) * D;
    let best = pts[0]; for (const p of pts) if (Math.abs(p.d - dd) < Math.abs(best.d - dd)) best = p;
    $('bCur').setAttribute('x1', X(best.d)); $('bCur').setAttribute('x2', X(best.d)); $('bCur').setAttribute('opacity', 1);
    $('bCurTxt').textContent = best.d.toFixed(1).replace('.', ',') + ' km' + (best.z != null ? ' · ' + GS.fmtN(Math.round(best.z)) + ' m' : '');
    if (!marker) { const el = document.createElement('div'); el.className = 'bmark'; marker = new maplibregl.Marker({ element: el }); }
    marker.setLngLat([best.c[0], best.c[1]]).addTo(map);
  });
  svg.addEventListener('pointerleave', () => { $('bCur').setAttribute('opacity', 0); $('bCurTxt').textContent = ''; marker && marker.remove(); });
}

// ---------- Export für Q (2D) ----------
const r6 = c => typeof c[0] === 'number' ? [Math.round(c[0] * 1e6) / 1e6, Math.round(c[1] * 1e6) / 1e6] : c.map(r6);
function exportText() {
  const fs = [];
  items.forEach(it => it.fc.features.forEach(f => {
    const t = f.geometry.type, label = f.properties.name || it.name, p = { label };
    if (/Point/.test(t)) p.type = 'point';
    else if (/Polygon/.test(t)) Object.assign(p, { fill: it.color, 'fill-opacity': 0.35, stroke: it.color, 'stroke-width': 1 });
    else Object.assign(p, { stroke: it.color, 'stroke-width': 2 });
    fs.push({ type: 'Feature', properties: p, geometry: { type: t, coordinates: r6(f.geometry.coordinates) } });
  }));
  return JSON.stringify({ type: 'FeatureCollection', features: fs });
}

// ---------- UI ----------
$('bFile').addEventListener('change', e => { loadFiles(e.target.files); e.target.value = ''; });
$('bDrop').addEventListener('click', () => $('bFile').click());
$('bDrop').addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('bFile').click(); } });
$('bList').addEventListener('click', e => {
  const del = e.target.closest('[data-del]');
  if (del) { items = items.filter(x => x.id !== +del.dataset.del); if (selId === +del.dataset.del) selId = items.length ? items[items.length - 1].id : null; refresh(); return; }
  const li = e.target.closest('li[data-id]'); if (!li) return;
  selId = +li.dataset.id; refresh(); fitItem(items.find(x => x.id === selId));
});
$('bSw').addEventListener('click', e => { const b = e.target.closest('.sw[data-c]'); const it = items.find(x => x.id === selId); if (!b || !it) return; it.color = b.dataset.c; refresh(); });
$('bLabel').addEventListener('input', () => { const it = items.find(x => x.id === selId); if (!it) return; it.name = $('bLabel').value; it.fc.features.forEach(f => { if (it.fc.features.length === 1) f.properties.name = it.name; }); refresh(); });
$('bBase').addEventListener('change', () => { opt.base = $('bBase').value; applyOpt(); });
[['bWl', 'wl'], ['bWw', 'ww'], ['b3d', 'three']].forEach(([id, k]) => $(id).addEventListener('change', () => { opt[k] = $(id).checked; applyOpt(); if (k === 'three' && map) map.easeTo({ pitch: opt.three ? 60 : 0, duration: 600 }); }));
$('bEx').addEventListener('input', () => { opt.ex = +$('bEx').value; $('bExTxt').textContent = '×' + opt.ex.toFixed(1).replace('.', ','); applyOpt(); });
$('bNorth').addEventListener('click', () => map && map.easeTo({ bearing: 0, pitch: opt.three ? 60 : 0, duration: 600 }));
$('bCp').addEventListener('click', async () => {
  const b = $('bCp'), old = b.textContent;
  try { await navigator.clipboard.writeText(exportText()); b.textContent = 'Kopiert ✓'; } catch (e) { $('bMsg').textContent = 'Kopieren hat nicht geklappt. Bitte herunterladen.'; }
  setTimeout(() => { b.textContent = old; }, 1500);
});
$('bDl').addEventListener('click', async () => { const err = await GS.saveText((GS.slug($('bFn').value) || 'bergtour') + '.geojson', exportText()); if (err) $('bMsg').textContent = err; });

GS.onMode(m => { if (m !== 'berg') { marker && marker.remove(); return; } start(); if (map) setTimeout(() => map.resize(), 0); });
GS.onTheme(async t => {
  if (!map) return;
  const st = await getStyle(t); if (GS.theme !== t) return;
  map.setStyle(st, { diff: false });
});
if (GS.mode === 'berg') start();
refresh();
}
