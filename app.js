// GeoJSON Studio – Länder & Regionen
{
const $ = id => document.getElementById(id);
const R = 6371008.8;                     // Erdradius in m
const TMAX = 20000, TMIN = 10;           // Regler: 10 m … 20 km (log)
const DATA = {
  voelkerrecht: { file: 'data/laender_voelkerrecht.json',
    txt: 'Sicht Deutschland: Krim bei der Ukraine, Nordzypern bei Zypern, Somaliland bei Somalia. Kosovo, Taiwan, Westsahara und Palästina eigenständig.' },
  defacto: { file: 'data/laender_defacto.json',
    txt: 'Natural-Earth-Standard nach tatsächlicher Kontrolle: Krim bei Russland, Nordzypern und Somaliland eigenständig.' },
};
const EU = 'AUT BEL BGR HRV CYP CZE DNK EST FIN FRA DEU GRC HUN IRL ITA LVA LTU LUX MLT NLD POL PRT ROU SVK SVN ESP SWE'.split(' ');
const PRESETS = [
  ['Europa', f => f.k === 'Europe'],
  ['EU-27', EU],
  ['DACH', ['DEU', 'AUT', 'CHE', 'LIE']],
  ['Schweiz + Nachbarn', ['CHE', 'DEU', 'FRA', 'ITA', 'AUT', 'LIE']],
  ['Balkan', ['ALB', 'BIH', 'BGR', 'HRV', 'KOS', 'MNE', 'MKD', 'SRB', 'SVN', 'ROU', 'GRC']],
  ['Westbalkan', ['ALB', 'BIH', 'KOS', 'MNE', 'MKD', 'SRB']],
  ['Ukraine + Nachbarn', ['UKR', 'RUS', 'BLR', 'POL', 'SVK', 'HUN', 'ROU', 'MDA']],
  ['Naher Osten', ['ISR', 'PSX', 'LBN', 'SYR', 'JOR', 'IRQ', 'IRN', 'SAU', 'YEM', 'OMN', 'ARE', 'QAT', 'BHR', 'KWT', 'TUR', 'EGY', 'CYP']],
  ['Afrika', f => f.k === 'Africa'],
  ['Asien', f => f.k === 'Asia'],
  ['Nordamerika', f => f.k === 'North America'],
  ['Südamerika', f => f.k === 'South America'],
  ['Ozeanien', f => f.k === 'Oceania'],
  ['Welt', f => f.k !== 'Antarctica'],
];
const TICKS = [['Original', 0], ['100 m', 100], ['500 m', 500], ['1 km', 1000], ['5 km', 5000]];
const FAR_KM = 2000;       // Teile weiter weg vom Hauptland gelten als Überseegebiet

// Farben aus J's Farbsystem. STD = Standard Map colors, SPEZ = Level 1: Spezifische Farben
const STD = [['Highlighted region', '#d7cddc'], ['Main country', '#ffffff'], ['Countries basemap', '#f0f0f2'], ['Water', '#d0e2ec'], ['Water print', '#bed3df'], ['Forested areas', '#99c7a3']];
const SPEZ = [['Nacht', '#374e8e'], ['Lagune', '#1b87aa'], ['Aquamarin', '#4fbbae'], ['Moos', '#006d64'], ['Pesto', '#478c5b'], ['Guacamole', '#93a345'],
  ['Nachos', '#e3b13e'], ['Mandarine', '#df7c18'], ['Sugo', '#ce4631'], ['Chianti', '#ac004f'], ['Amethyst', '#ae49a2'], ['Flieder', '#a07bde'], ['Himmel', '#8aabfd'],
  ['Schokolade', '#704600'], ['Sand', '#a08962'], ['Latte Macchiato', '#d5cdb9'], ['Aubergine', '#383751'], ['Regen', '#7e7e8f'], ['Nebel', '#cdcdd1']];
const LINES = [['Ländergrenzen', '#a88ea8'], ['Regionsgrenzen', '#c9c4e0'], ['Gemeindegrenzen', '#d4c1ee'], ['Text', '#92929e'], ['Weiss', '#ffffff']];
const MULTI = SPEZ.slice(0, 13).map(c => c[1]);   // bunte Farben für «Jedes Land eigene Farbe»
const CNAME = new Map([...STD, ...SPEZ, ...LINES].map(([n, h]) => [h, n]));
const st = { col: { tgt: 'fill', fill: '#d7cddc', stroke: '#a88ea8', op: 1, multi: false, pal: MULTI }, mode: 'laender', pov: 'voelkerrecht', sel: new Set(), preset: null, fnTouched: false, out: null };
const cache = {};          // pov -> {raw, pre, byId, geoms, nb, display}
let D = null, map = null, mapReady = false, dlNs = null, hoverId = null;

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const tolOf = s => s <= 0 ? 0 : TMIN * Math.pow(TMAX / TMIN, s / 100);
const sOf = t => t <= 0 ? 0 : Math.round(100 * Math.log(t / TMIN) / Math.log(TMAX / TMIN));
const nice = t => { if (!t) return 0; const p = Math.pow(10, Math.floor(Math.log10(t)) - 1); return Math.round(t / p) * p; };
const curT = () => { const v = +$('tol').value; const k = TICKS.find(x => sOf(x[1]) === v); return k ? k[1] : nice(tolOf(v)); };
const fmtT = t => !t ? 'Original' : t < 1000 ? nice(t) + ' m' : (nice(t) / 1000).toLocaleString('de-CH') + ' km';
const fmtB = b => b < 1e6 ? Math.max(1, Math.round(b / 1024)) + ' KB' : (b / 1048576).toLocaleString('de-CH', { maximumFractionDigits: 1 }) + ' MB';
const fmtN = n => n.toLocaleString('de-CH');
const slug = s => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '');

// ---------- Daten laden ----------
async function fetchJSON(url, onProg) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(url + ': ' + r.status);
  const total = +r.headers.get('Content-Length') || 4.6e6;
  const rd = r.body.getReader(); const parts = []; let got = 0;
  for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); got += value.length; onProg && onProg(got, total); }
  const buf = new Uint8Array(got); let o = 0; for (const p of parts) { buf.set(p, o); o += p.length; }
  return JSON.parse(new TextDecoder().decode(buf));
}

async function loadPov(pov) {
  if (cache[pov]) return cache[pov];
  $('load').style.display = 'flex';
  const raw = await fetchJSON(DATA[pov].file, (g, t) => {
    $('loadBar').style.width = Math.min(100, g / t * 100) + '%';
    $('loadTxt').textContent = 'Lade Länderdaten … ' + fmtB(g);
  });
  $('loadTxt').textContent = 'Bereite Geometrien vor …';
  await new Promise(r => setTimeout(r, 20));
  const geoms = raw.objects.c.geometries;
  const byId = new Map(geoms.map((g, i) => [g.id, i]));
  const nb = topojson.neighbors(geoms);
  const pre = topojson.presimplify(raw, topojson.sphericalTriangleArea);
  keepShapes(pre, geoms);
  const display = topojson.feature(raw, raw.objects.c);
  display.features.forEach(f => { f.properties.aid = f.id; });
  let total = 0; for (const a of raw.arcs) total += a.length;
  $('load').style.display = 'none';
  return cache[pov] = { raw, pre, geoms, byId, nb, display, total, pts: {}, core: {} };
}

// Kleine Länder und Inseln dürfen beim Vereinfachen nicht verschwinden:
// jeder Ring behält mindestens drei Eckpunkte (wie mapshaper «keep-shapes»).
function keepShapes(pre, geoms) {
  const pin = (i, k) => {
    const a = pre.arcs[i]; if (a.length < 3) return;
    a.slice(1, -1).map((p, j) => [p[2], j + 1]).sort((x, y) => y[0] - x[0]).slice(0, k).forEach(([, j]) => { a[j][2] = Infinity; });
  };
  for (const g of geoms) {
    const polys = g.type === 'Polygon' ? [g.arcs] : g.type === 'MultiPolygon' ? g.arcs : [];
    for (const poly of polys) for (const ring of poly) {
      const ix = ring.map(a => a < 0 ? ~a : a);
      if (ix.length === 1) pin(ix[0], 2);
      else if (ix.length === 2) pin(pre.arcs[ix[0]].length >= pre.arcs[ix[1]].length ? ix[0] : ix[1], 1);
    }
  }
}

// ---------- Hauptland / Überseegebiete ----------
const rad = Math.PI / 180;
function hav(a, b) { const dLat = (b[1] - a[1]) * rad, dLon = (b[0] - a[0]) * rad; const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * rad) * Math.cos(b[1] * rad) * Math.sin(dLon / 2) ** 2; return 2 * 6371 * Math.asin(Math.sqrt(h)); }
function sample(r, n) { const st = Math.max(1, Math.floor(r.length / n)); const o = []; for (let i = 0; i < r.length; i += st) o.push(r[i]); return o; }
function core(id) {
  if (D.core[id]) return D.core[id];
  const g = D.geoms[D.byId.get(id)];
  const parts = g.type === 'MultiPolygon' ? g.arcs : g.type === 'Polygon' ? [g.arcs] : [];
  const rings = parts.map(a => topojson.feature(D.raw, { type: 'Polygon', arcs: a }).geometry.coordinates[0]);
  let big = 0; rings.forEach((r, i) => { if (Math.abs(ringArea(r)) > Math.abs(ringArea(rings[big]))) big = i; });
  const ref = rings.length ? sample(rings[big], 1500) : [];
  const keep = rings.map((r, i) => {
    if (i === big) return true;
    const ps = sample(r, 40); let m = Infinity;
    for (const p of ps) for (const q of ref) { const d = hav(p, q); if (d < m) m = d; if (m < FAR_KM) return true; }
    return m < FAR_KM;
  });
  // Zoom-Rahmen: Hauptteil plus nahe Teile auf derselben Seite der Datumsgrenze
  const cx = r => r.reduce((a, p) => a + p[0], 0) / r.length;
  const mx = rings.length ? cx(rings[big]) : 0;
  let bb = [180, 90, -180, -90];
  rings.forEach((r, i) => { if (keep[i] && Math.abs(cx(r) - mx) < 90) for (const p of r) { bb[0] = Math.min(bb[0], p[0]); bb[1] = Math.min(bb[1], p[1]); bb[2] = Math.max(bb[2], p[0]); bb[3] = Math.max(bb[3], p[1]); } });
  const dropped = keep.filter(k => !k).length;
  const geom = !dropped ? g : (() => { const kept = parts.filter((_, i) => keep[i]); return Object.assign({}, g, kept.length === 1 ? { type: 'Polygon', arcs: kept[0] } : { type: 'MultiPolygon', arcs: kept }); })();
  return D.core[id] = { geom, bb, dropped };
}

// ---------- Export berechnen ----------
function ringArea(c) { let a = 0; for (let i = 0, n = c.length - 1; i < n; i++) a += c[i][0] * c[i + 1][1] - c[i + 1][0] * c[i][1]; return a; }
function cleanGeom(g, dec) {
  const m = Math.pow(10, dec), r = v => Math.round(v * m) / m;
  const ring = c => {
    const o = []; for (const p of c) { const q = [r(p[0]), r(p[1])]; const l = o[o.length - 1]; if (!l || l[0] !== q[0] || l[1] !== q[1]) o.push(q); }
    return o.length >= 4 && ringArea(o) !== 0 ? o : null;
  };
  const poly = p => { const ext = ring(p[0]); if (!ext) return null; return [ext, ...p.slice(1).map(ring).filter(Boolean)]; };
  if (!g) return null;
  if (g.type === 'Polygon') { const p = poly(g.coordinates); return p ? { type: 'Polygon', coordinates: p } : null; }
  if (g.type === 'MultiPolygon') {
    const ps = g.coordinates.map(poly).filter(Boolean);
    return !ps.length ? null : ps.length === 1 ? { type: 'Polygon', coordinates: ps[0] } : { type: 'MultiPolygon', coordinates: ps };
  }
  return null;
}
const countPts = g => !g ? 0 : g.type === 'Polygon' ? g.coordinates.reduce((a, r) => a + r.length, 0) : g.coordinates.reduce((a, p) => a + p.reduce((b, r) => b + r.length, 0), 0);

function compute() {
  if (!D || !st.sel.size) return null;
  const t = curT();
  const merge = document.querySelector('[name=geo]:checked').value === 'merge';
  const fmt = document.querySelector('[name=fmt]:checked').value;
  const far = $('far').checked;
  const ids = [...st.sel].filter(id => D.byId.has(id));
  const sel = ids.map(id => far ? core(id).geom : D.geoms[D.byId.get(id)]);
  const farN = far ? ids.reduce((a, id) => a + core(id).dropped, 0) : 0;
  if (!sel.length) return null;
  // Teil-Topologie nur mit den gewählten Ländern (Arcs bleiben geteilt -> keine Lücken)
  let sub = topojson.filter({ type: 'Topology', arcs: D.pre.arcs, objects: { c: { type: 'GeometryCollection', geometries: sel } } }, null);
  if (t > 0) sub = topojson.simplify(sub, t * t / 2 / (R * R));
  if ($('isl').checked) {
    const km2 = Math.max(0, +$('islKm').value || 0);
    sub = topojson.filter(sub, topojson.filterWeight(sub, km2 * 1e6 / (R * R), topojson.sphericalRingArea));
  }
  const geoms = sub.objects.c.geometries.filter(g => g.type);
  const dec = t === 0 ? 6 : t < 50 ? 5 : 4;
  let fc;
  if (merge) {
    const g = cleanGeom(topojson.merge(sub, geoms), dec);
    fc = { type: 'FeatureCollection', features: g ? [{ type: 'Feature', properties: { name: st.preset || 'Auswahl', label: st.preset || 'Auswahl', laender: geoms.map(x => x.properties.iso_a3 || x.id).join(',') }, geometry: g }] : [] };
  } else {
    fc = { type: 'FeatureCollection', features: geoms.map(x => {
      const p = x.properties;
      return { type: 'Feature', properties: { _id: x.id, name: p.name, label: p.name, name_en: p.name_en, iso_a2: p.iso_a2, iso_a3: p.iso_a3 }, geometry: cleanGeom(topojson.feature(sub, x).geometry, dec) };
    }).filter(f => f.geometry) };
  }
  const pts = fc.features.reduce((a, f) => a + countPts(f.geometry), 0);
  const full = sel.reduce((a, g) => a + (D.pts[g.id] ??= countPts(topojson.feature(D.raw, g).geometry)), 0);
  return paint({ fc, pts, full, t, fmt, merge, farN, lost: sel.length - geoms.length });
}

// ---------- Farben ----------
// Farben stehen als simplestyle-Properties (fill, stroke …) in jedem Feature:
// die Karte zeigt sie an, und geojson.io, GitHub, Mapbox, QGIS-Plugins u. a. lesen sie.
function colorFor(f, i, used) {
  if (!st.col.multi || st.col.pal.length < 2) return st.col.fill; // null = ohne Farbe
  // Nachbarländer bekommen möglichst verschiedene Farben
  const id = f.properties._id, gi = D.byId.get(id), taken = new Set();
  if (gi != null) for (const j of D.nb[gi]) { const c = used.get(D.geoms[j].id); if (c) taken.add(c); }
  const cnt = new Map(); for (const c of used.values()) cnt.set(c, (cnt.get(c) || 0) + 1);
  const free = st.col.pal.filter(c => !taken.has(c)), pool = free.length ? free : st.col.pal;
  // die bisher seltenste freie Farbe, bei Gleichstand reihum
  return pool.reduce((b, c, k) => ((cnt.get(c) || 0) < (cnt.get(b) || 0) ? c : b), pool[i % pool.length]);
}
function paint(o) {
  const used = new Map();
  o.fc.features.forEach((f, i) => {
    const c = colorFor(f, i, used); if (f.properties._id) used.set(f.properties._id, c);
    ['fill', 'fill-opacity', 'stroke', 'stroke-width'].forEach(k => delete f.properties[k]);
    if (c) Object.assign(f.properties, { fill: c, 'fill-opacity': st.col.op }); else f.properties['fill-opacity'] = 0;
    if (st.col.stroke) Object.assign(f.properties, { stroke: st.col.stroke, 'stroke-width': 1 }); else f.properties['stroke-width'] = 0;
  });
  const keep = $('colSave').checked;
  const out = { type: 'FeatureCollection', features: o.fc.features.map(f => {
    const p = { ...f.properties }; delete p._id;
    if (!keep) ['fill', 'fill-opacity', 'stroke', 'stroke-width'].forEach(k => delete p[k]);
    return { type: 'Feature', properties: p, geometry: f.geometry };
  }) };
  if (o.fmt === 'topojson') {
    const obj = slug($('fn').value || 'laender') || 'laender';
    o.text = JSON.stringify(topojson.topology({ [obj]: out }, 1e6));
  } else o.text = JSON.stringify(out);
  return o;
}

// ---------- Dateiname ----------
function autoName() {
  const t = curT(), merge = document.querySelector('[name=geo]:checked').value === 'merge';
  const names = [...st.sel].filter(id => D && D.byId.has(id)).map(id => D.geoms[D.byId.get(id)].properties.name);
  if (!names.length) return 'laender';
  let base = st.preset ? st.preset : names.length === 1 ? names[0] : names.length && names.length <= 3 ? names.join('-') : names.length + '-laender';
  base = slug(base) + (merge ? '_flaeche' : '');
  if (t > 0) base += '_' + (t < 1000 ? nice(t) + 'm' : nice(t) / 1000 + 'km');
  return base || 'laender';
}
function ext() { return document.querySelector('[name=fmt]:checked').value === 'topojson' ? '.topojson' : '.geojson'; }

// ---------- Umstrittene Gebiete (neutraler Hinweis, kein Export) ----------
const DISPUTE = {
  UKR: 'Krim 2014 von Russland annektiert, Teile im Osten und Süden seit 2022 von Russland besetzt. Der Frontverlauf ändert sich laufend. International gehören diese Gebiete zur Ukraine.',
  RUS: 'Russland beansprucht ukrainische Gebiete (u. a. die Krim), die international zur Ukraine gehören. Japan beansprucht die südlichen Kurilen.',
  GEO: 'Abchasien und Südossetien sind de facto abgespalten und werden von Russland als Staaten anerkannt.',
  MDA: 'Transnistrien ist de facto abgespalten, international nicht anerkannt.',
  CYP: 'Der Norden (Nordzypern) ist de facto abgespalten und nur von der Türkei anerkannt.',
  CYN: 'Nur von der Türkei anerkannt, international Teil Zyperns.',
  KOS: 'Von vielen, aber nicht allen Staaten anerkannt. Serbien betrachtet Kosovo als Teil Serbiens.',
  SRB: 'Serbien erkennt die Unabhängigkeit Kosovos nicht an.',
  ISR: 'Golanhöhen und Ostjerusalem von Israel annektiert, international mehrheitlich nicht anerkannt. Das Westjordanland ist besetzt.',
  PSX: 'Westjordanland und Gaza: Status und Grenzen umstritten, teilweise von Israel besetzt oder kontrolliert.',
  SYR: 'Die Golanhöhen sind seit 1967 von Israel besetzt und annektiert, international mehrheitlich als syrisch betrachtet.',
  MAR: 'Kontrolliert den Grossteil der Westsahara, deren Status ungeklärt ist.',
  SAH: 'Status ungeklärt: grösstenteils von Marokko kontrolliert, von der Polisario als eigener Staat beansprucht.',
  IND: 'Kaschmir ist zwischen Indien, Pakistan und China umstritten. China beansprucht Arunachal Pradesh.',
  PAK: 'Kaschmir ist zwischen Pakistan, Indien und China umstritten.',
  KAS: 'Siachen-Gletscher: zwischen Indien und Pakistan umstritten.',
  CHN: 'Beansprucht Taiwan und Arunachal Pradesh. Indien beansprucht Aksai Chin.',
  TWN: 'Von der Volksrepublik China beansprucht, nur von wenigen Staaten offiziell anerkannt.',
  SOM: 'Somaliland im Norden ist de facto unabhängig, international kaum anerkannt.',
  SOL: 'De facto unabhängig, international kaum anerkannt, offiziell Teil Somalias.',
  JPN: 'Beansprucht die südlichen Kurilen, die Russland kontrolliert.',
  FLK: 'Britisches Überseegebiet, von Argentinien beansprucht.',
  ARG: 'Beansprucht die Falklandinseln (Malwinen).',
  GUY: 'Die Region Essequibo wird von Venezuela beansprucht.',
  VEN: 'Beansprucht die Region Essequibo in Guyana.',
};

// ---------- UI ----------
function renderSel() {
  const ids = [...st.sel].filter(id => D && D.byId.has(id));
  ids.sort((a, b) => D.geoms[D.byId.get(a)].properties.name.localeCompare(D.geoms[D.byId.get(b)].properties.name, 'de'));
  $('selHead').textContent = ids.length ? `Auswahl (${ids.length})` : 'Auswahl';
  $('sel').innerHTML = ids.length ? ids.map(id => {
    const p = D.geoms[D.byId.get(id)].properties;
    const dn = DISPUTE[id];
    return `<li><div>${esc(p.name)}<span>${esc(p.iso_a3 || id)}</span>${dn ? `<em class="disp" title="${esc(dn)}">umstritten</em>` : ''}</div><button type="button" data-rm="${esc(id)}" aria-label="${esc(p.name)} entfernen">×</button></li>`;
  }).join('') : '<li class="empty" style="display:block">Noch nichts gewählt. Land suchen, Region wählen oder auf die Karte klicken.</li>';
  const dis = ids.filter(id => DISPUTE[id]);
  $('selDisp').hidden = !dis.length;
  $('selDisp').innerHTML = dis.length ? '<b>Hinweis: umstrittene Gebiete in der Auswahl</b>' + dis.map(id => `<p><strong>${esc(D.geoms[D.byId.get(id)].properties.name)}:</strong> ${esc(DISPUTE[id])}</p>`).join('') + '<p class="src">Grenzen je nach Schalter «Völkerrechtlich» oder «De facto» (rechts). Stand Dez. 2026, ohne Gewähr.</p>' : '';
  document.querySelectorAll('.chip').forEach(c => c.classList.toggle('on', c.dataset.p === st.preset));
}

let upTimer = 0;
function update(fit) {
  clearTimeout(upTimer);
  upTimer = setTimeout(() => {
    $('tolTxt').innerHTML = esc(fmtT(curT())) + (curT() ? '<small>Toleranz</small>' : '');
    document.querySelectorAll('#ticks button').forEach(b => b.classList.toggle('on', sOf(+b.dataset.t) === +$('tol').value));
    if (!st.fnTouched) $('fn').value = autoName();
    const o = st.out = compute();
    $('dl').disabled = $('cp').disabled = !o || !o.fc.features.length;
    $('sN').textContent = o ? fmtN(o.merge ? st.sel.size : o.fc.features.length) : 0;
    $('sP').textContent = o ? fmtN(o.pts) : 0;
    $('sB').textContent = o ? fmtB(new Blob([o.text]).size) : '0 KB';
    $('sR').textContent = o && o.full ? (o.pts >= o.full ? '–' : '−' + Math.round(100 - o.pts / o.full * 100) + ' %') : '–';
    $('msg').textContent = o && o.lost ? `${o.lost} Land/Länder fallen wegen der Insel-Schwelle ganz weg.` : '';
    $('farTxt').textContent = o && o.farN ? `${o.farN} entfernte Teile weggelassen (z. B. Französisch-Guayana, Hawaii).` : 'Teile, die über 2000 km vom Hauptland entfernt liegen.';
    if (mapReady) {
      map.getSource('prev').setData(o ? o.fc : { type: 'FeatureCollection', features: [] });
      if (fit && o && o.fc.features.length) fitTo();
    }
  }, 30);
}

function fitTo() {
  // Zoomt auf die Hauptländer, ferne Überseegebiete zählen nicht
  let x0 = 180, y0 = 90, x1 = -180, y1 = -90;
  for (const id of st.sel) { if (!D.byId.has(id)) continue; const b = core(id).bb; x0 = Math.min(x0, b[0]); y0 = Math.min(y0, b[1]); x1 = Math.max(x1, b[2]); y1 = Math.max(y1, b[3]); }
  if (x0 > x1) return;
  y0 = Math.max(y0, -80); y1 = Math.min(y1, 84);
  map.fitBounds([[x0, y0], [x1, y1]], { padding: 40, maxZoom: 7, duration: 600 });
}

function setSel(ids, preset, add) {
  if (!add) st.sel.clear();
  ids.forEach(id => st.sel.add(id));
  st.preset = add ? null : preset;
  renderSel(); update(true);
}
function toggle(id) {
  st.sel.has(id) ? st.sel.delete(id) : st.sel.add(id);
  st.preset = null; renderSel(); update(false);
}
function presetIds(p) {
  if (typeof p[1] === 'function') return D.geoms.filter(g => p[1](g.properties)).map(g => g.id);
  const s = new Set(p[1]); return D.geoms.filter(g => s.has(g.id)).map(g => g.id);
}

// Suche
let hits = [], act = 0;
function search() {
  const q = $('q').value.trim().toLowerCase();
  if (!q || !D) { hits = []; $('res').innerHTML = ''; return; }
  hits = D.geoms.map(g => {
    const p = g.properties, n = p.name.toLowerCase(), e = (p.name_en || '').toLowerCase();
    const iso = [p.iso_a2, p.iso_a3, g.id].filter(Boolean).map(s => s.toLowerCase());
    const sc = iso.includes(q) ? 0 : n.startsWith(q) ? 1 : e.startsWith(q) ? 2 : n.includes(q) || e.includes(q) ? 3 : 9;
    return [sc, g];
  }).filter(x => x[0] < 9).sort((a, b) => a[0] - b[0] || a[1].properties.name.localeCompare(b[1].properties.name, 'de')).slice(0, 8).map(x => x[1]);
  act = 0; drawHits();
}
function drawHits() {
  $('res').innerHTML = hits.map((g, i) => `<li role="option" data-id="${esc(g.id)}" class="${i === act ? 'act' : ''}">${esc(g.properties.name)}<span>${st.sel.has(g.id) ? '✓ gewählt' : esc(g.properties.iso_a3 || g.id)}</span></li>`).join('');
}
function pickHit(id) {
  if (!st.sel.has(id)) { st.sel.add(id); st.preset = null; renderSel(); update(true); }
  $('q').value = ''; hits = []; $('res').innerHTML = ''; $('q').focus();
}

// Download / Kopieren
async function save() {
  const o = st.out; if (!o) return;
  $('msg').textContent = '';
  const err = await saveText(($('fn').value.trim() || autoName()) + ext(), o.text);
  if (err) $('msg').textContent = err;
}
// Gibt bei Fehler einen Text zurück, sonst null
async function saveText(name, text) {
  name = name.replace(/[<>:"/\\|?*\x00-\x1f]/g, '');
  if (dlNs) {
    // In der Claude-Vorschau sind nur .json-Downloads erlaubt
    name = name.replace(/\.(geo|topo)json$/, '.$1.json');
    try { await dlNs.save({ filename: name, data: text }); return null; }
    catch (e) { return e && e.code === 'declined' ? null : 'Download nicht möglich (' + (e.code || e) + '). Nutze «Kopieren».'; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'application/geo+json' }));
  a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  return null;
}
async function copy() {
  if (!st.out) return;
  try { await navigator.clipboard.writeText(st.out.text); $('cp').textContent = 'Kopiert ✓'; }
  catch (e) { $('cp').textContent = 'Nicht erlaubt'; }
  setTimeout(() => { $('cp').textContent = 'Kopieren'; }, 1600);
}

// ---------- Karte ----------
// Farben der Weltkarte je nach Hell/Dunkel (hell = J's Standardfarben)
const WCOL = { dark: { bg: '#0e0f11', land: '#2b2d31', hov: '#3a3d43', line: '#4a4d54' }, light: { bg: '#d0e2ec', land: '#f0f0f2', hov: '#e3e3e8', line: '#b9b9c4' } };
const wFill = () => ['case', ['boolean', ['feature-state', 'hover'], false], WCOL[GS.theme].hov, WCOL[GS.theme].land];
function themeMap() {
  if (!map || !mapReady) return; const c = WCOL[GS.theme];
  map.setPaintProperty('bg', 'background-color', c.bg); map.setPaintProperty('w-fill', 'fill-color', wFill()); map.setPaintProperty('w-line', 'line-color', c.line);
}
function initMap() {
  map = new maplibregl.Map({
    container: 'map', attributionControl: false, renderWorldCopies: false, dragRotate: false, pitchWithRotate: false,
    center: [15, 35], zoom: 1.3, minZoom: 0.5, maxZoom: 16,
    style: { version: 8, sources: {}, layers: [{ id: 'bg', type: 'background', paint: { 'background-color': WCOL[GS.theme].bg } }] },
  });
  map.touchZoomRotate.disableRotation();
  map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
  map.on('load', () => {
    map.addSource('world', { type: 'geojson', data: D.display, promoteId: 'aid', tolerance: 0.3 });
    map.addSource('prev', { type: 'geojson', data: { type: 'FeatureCollection', features: [] }, tolerance: 0 });
    map.addLayer({ id: 'w-fill', type: 'fill', source: 'world', paint: { 'fill-color': wFill() } });
    map.addLayer({ id: 'w-line', type: 'line', source: 'world', paint: { 'line-color': WCOL[GS.theme].line, 'line-width': 0.6 } });
    map.addLayer({ id: 'p-fill', type: 'fill', source: 'prev', paint: { 'fill-color': ['coalesce', ['get', 'fill'], '#5b9dff'], 'fill-opacity': ['coalesce', ['get', 'fill-opacity'], 0.3] } });
    map.addLayer({ id: 'p-line', type: 'line', source: 'prev', paint: { 'line-opacity': ['case', ['==', ['get', 'stroke-width'], 0], 0, 1], 'line-color': ['coalesce', ['get', 'stroke'], '#7db2ff'], 'line-width': ['interpolate', ['linear'], ['zoom'], 1, 0.8, 6, 1.6] } });
    mapReady = true; renderSel(); update(st.sel.size > 0);
    GS._ready.forEach(f => f(map)); GS._ready = [];
  });
  map.on('mousemove', 'w-fill', e => {
    const f = e.features[0]; if (!f || st.mode !== 'laender') return;
    if (hoverId !== f.id) { if (hoverId) map.setFeatureState({ source: 'world', id: hoverId }, { hover: false }); hoverId = f.id; map.setFeatureState({ source: 'world', id: hoverId }, { hover: true }); }
    map.getCanvas().style.cursor = 'pointer';
    const tip = $('tip'); tip.style.display = 'block';
    tip.textContent = f.properties.name + (st.sel.has(f.id) ? '  ✓' : '');
    tip.style.left = (e.point.x + 14) + 'px'; tip.style.top = (e.point.y + 10) + 'px';
  });
  map.on('mouseleave', 'w-fill', () => {
    if (hoverId) map.setFeatureState({ source: 'world', id: hoverId }, { hover: false });
    hoverId = null; $('tip').style.display = 'none'; map.getCanvas().style.cursor = '';
  });
  map.on('click', 'w-fill', e => { const f = e.features[0]; if (!f || st.mode !== 'laender') return; toggle(f.id); $('tip').textContent = f.properties.name + (st.sel.has(f.id) ? '  ✓' : ''); });
}

async function switchPov(pov) {
  st.pov = pov; $('povTxt').textContent = DATA[pov].txt;
  D = await loadPov(pov);
  if (mapReady) { map.getSource('world').setData(D.display); }
  renderSel(); update(false);
}

// ---------- Modus ----------
function setMode(m) {
  st.mode = m;
  document.querySelectorAll('[data-mode]').forEach(el => { el.hidden = !el.dataset.mode.split(' ').includes(m); });
  document.querySelectorAll('.modes button').forEach(b => { const on = b.dataset.m === m; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
  $('legL').hidden = m !== 'laender';
  if (mapReady) ['p-fill', 'p-line'].forEach(l => map.setLayoutProperty(l, 'visibility', m === 'laender' ? 'visible' : 'none'));
  if (hoverId && mapReady) { map.setFeatureState({ source: 'world', id: hoverId }, { hover: false }); hoverId = null; }
  $('tip').style.display = 'none';
  if (m === 'laender' && mapReady) { if (st.sel.size) fitTo(); else map.flyTo({ center: [15, 35], zoom: 1.3, duration: 600 }); }
  GS._mode.forEach(f => f(m));
  try { location.hash = m === 'osm' ? 'osm' : m === 'draw' ? 'zeichnen' : m === 'route' ? 'routen' : m === 'wander' ? 'wanderland' : m === 'berg' ? 'berg' : ''; } catch (e) {}
}
document.querySelectorAll('.modes button').forEach(b => b.addEventListener('click', () => setMode(b.dataset.m)));

// Schnittstelle für den OSM-Teil (osm.js)
window.GS = {
  _ready: [], _mode: [],
  onMap(f) { mapReady ? f(map) : GS._ready.push(f); },
  onMode(f) { GS._mode.push(f); },
  get mode() { return st.mode; },
  get world() { return D ? D.display : null; },
  saveText, esc, fmtB, fmtN, slug, nice, keepShapes, R, STD, SPEZ, LINES, CNAME,
  get preview() { return !!dlNs; },
  // Hell/Dunkel: gewählt im Kopf (Systemeinstellung oder gespeicherte Wahl)
  get theme() { return document.documentElement.dataset.theme === 'light' ? 'light' : 'dark'; },
  _theme: [], onTheme(f) { GS._theme.push(f); },
  setTheme(t) {
    document.documentElement.dataset.theme = t; try { localStorage.setItem('gj-theme', t); } catch (e) {}
    themeBtn(); themeMap(); GS._theme.forEach(f => { try { f(t); } catch (e) { console.error(e); } });
  },
};
function themeBtn() {
  const b = $('themeBtn'), l = GS.theme === 'light'; if (!b) return;
  b.innerHTML = l
    ? '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" aria-hidden="true"><path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5Z"/></svg>'
    : '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4.2"/><path d="M12 2.5v2.3M12 19.2v2.3M2.5 12h2.3M19.2 12h2.3M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M5.3 18.7l1.6-1.6M17.1 6.9l1.6-1.6"/></svg>'; b.title = l ? 'Dunkler Modus' : 'Heller Modus'; b.setAttribute('aria-label', b.title);
}
themeBtn();
$('themeBtn').addEventListener('click', () => GS.setTheme(GS.theme === 'light' ? 'dark' : 'light'));
// Systemeinstellung folgen, solange nichts selbst gewählt wurde
try { matchMedia('(prefers-color-scheme: light)').addEventListener('change', e => { if (!localStorage.getItem('gj-theme')) { GS.setTheme(e.matches ? 'light' : 'dark'); localStorage.removeItem('gj-theme'); } }); } catch (e) {}

// ---------- Start ----------
$('presets').innerHTML = PRESETS.map(p => `<button type="button" class="chip" data-p="${esc(p[0])}">${esc(p[0])}</button>`).join('');
$('ticks').innerHTML = TICKS.map(([l, t]) => `<button type="button" data-t="${t}">${esc(l)}</button>`).join('');
$('presets').addEventListener('click', e => { const b = e.target.closest('.chip'); if (!b || !D) return; const p = PRESETS.find(x => x[0] === b.dataset.p); setSel(presetIds(p), p[0], e.shiftKey || e.metaKey); });
$('ticks').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; $('tol').value = sOf(+b.dataset.t); update(false); });
$('sel').addEventListener('click', e => { const b = e.target.closest('[data-rm]'); if (b) toggle(b.dataset.rm); });
$('nb').addEventListener('click', () => { if (!D) return; const add = []; for (const id of st.sel) { const i = D.byId.get(id); if (i != null) D.nb[i].forEach(j => add.push(D.geoms[j].id)); } setSel(add, null, true); });
$('clr').addEventListener('click', () => setSel([], null, false));
$('tol').addEventListener('input', () => update(false));
$('isl').addEventListener('change', () => update(false));
$('far').addEventListener('change', () => update(false));
$('islKm').addEventListener('input', () => { if ($('isl').checked) update(false); });
document.querySelectorAll('[name=geo],[name=fmt]').forEach(r => r.addEventListener('change', () => update(false)));
document.querySelectorAll('[name=pov]').forEach(r => r.addEventListener('change', () => switchPov(r.value)));
$('fn').addEventListener('input', () => { st.fnTouched = $('fn').value.trim() !== ''; });
$('q').addEventListener('input', search);
$('q').addEventListener('keydown', e => {
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (hits.length) { act = (act + (e.key === 'ArrowDown' ? 1 : hits.length - 1)) % hits.length; drawHits(); } }
  else if (e.key === 'Enter') { e.preventDefault(); if (hits[act]) pickHit(hits[act].id); }
  else if (e.key === 'Escape') { $('q').value = ''; search(); }
});
$('res').addEventListener('mousedown', e => { const li = e.target.closest('li'); if (li) { e.preventDefault(); pickHit(li.dataset.id); } });

function drawSw() {
  const c = st.col, cur = c.tgt === 'fill' ? (c.multi ? 'multi' : c.fill) : c.stroke;
  const sw = list => list.map(([n, h]) => `<button type="button" class="sw${cur === h ? ' on' : ''}" data-c="${esc(h)}" style="background:${esc(h)}" title="${esc(n)} ${esc(h)}" aria-label="${esc(n)}"></button>`).join('');
  $('swStd').innerHTML = `<button type="button" class="sw none${cur === null ? ' on' : ''}" data-c="" title="Ohne Farbe" aria-label="Ohne Farbe"></button>` + sw(c.tgt === 'fill' ? STD : LINES);
  $('sw').innerHTML = sw(SPEZ);
  $('swStdH').textContent = c.tgt === 'fill' ? 'Standard' : 'Linien';
  const lab = (h, multi) => multi ? 'Bunt' : h ? (CNAME.get(h) || h) : 'Ohne';
  const chip = (h, multi) => `<i class="${h || multi ? '' : 'none'}" style="${multi ? 'background:linear-gradient(90deg,#374e8e,#4fbbae,#e3b13e,#ce4631,#a07bde)' : h ? 'background:' + esc(h) : ''}"></i>`;
  $('tgFill').innerHTML = chip(c.fill, c.multi) + '<span>Fläche<b>' + esc(lab(c.fill, c.multi)) + '</b></span>';
  $('tgStroke').innerHTML = chip(c.stroke) + '<span>Rand<b>' + esc(lab(c.stroke)) + '</b></span>';
  $('tgFill').classList.toggle('on', c.tgt === 'fill'); $('tgStroke').classList.toggle('on', c.tgt === 'stroke');
  $('tgFill').setAttribute('aria-pressed', c.tgt === 'fill'); $('tgStroke').setAttribute('aria-pressed', c.tgt === 'stroke');
  $('fillOnly').hidden = c.tgt !== 'fill';
  $('colMulti').checked = c.multi;
  $('colOp').value = Math.round(c.op * 100); $('colOpTxt').textContent = Math.round(c.op * 100) + ' %';
  $('colOp').disabled = !c.fill && !c.multi;
}
function setCol(h) {
  if (st.col.tgt === 'fill') { st.col.fill = h; st.col.multi = false; } else st.col.stroke = h;
  recolor();
}
function recolor() {
  drawSw();
  if (!st.out) return;
  paint(st.out);
  $('sB').textContent = fmtB(new Blob([st.out.text]).size);
  if (mapReady) map.getSource('prev').setData(st.out.fc);
}
$('colBox').addEventListener('click', e => { const b = e.target.closest('[data-c]'); if (b) setCol(b.dataset.c || null); });
$('tgFill').addEventListener('click', () => { st.col.tgt = 'fill'; drawSw(); });
$('tgStroke').addEventListener('click', () => { st.col.tgt = 'stroke'; drawSw(); });
$('colOp').addEventListener('input', () => { st.col.op = +$('colOp').value / 100; recolor(); });
$('colMulti').addEventListener('change', () => { st.col.multi = $('colMulti').checked; if (!st.col.multi && !st.col.fill) st.col.fill = '#d7cddc'; recolor(); });
$('colSave').addEventListener('change', recolor);
drawSw();
$('dl').addEventListener('click', save);
$('cp').addEventListener('click', copy);

(async () => {
  try {
    $('povTxt').textContent = DATA[st.pov].txt;
    D = await loadPov(st.pov);
    renderSel(); update(false);
    initMap();
  } catch (err) {
    $('loadTxt').textContent = 'Fehler beim Laden: ' + err.message;
  }
  if (location.hash === '#osm') setMode('osm');
  if (location.hash === '#zeichnen') setMode('draw');
  if (location.hash === '#routen') setMode('route');
  if (location.hash === '#wanderland') setMode('wander');
  if (location.hash === '#berg') setMode('berg');
  // Claude-Vorschau: Download über die Plattform
  if (window.claude && window.claude.use) {
    try { dlNs = await window.claude.use('downloads'); } catch (e) { dlNs = null; }
  }
})();
}

// ---------- Easter Egg: 5x aufs Logo klicken ----------
(() => {
  const logo = document.querySelector('.logo'); if (!logo) return;
  let n = 0, t = 0;
  logo.addEventListener('click', () => {
    clearTimeout(t); t = setTimeout(() => { n = 0; }, 1500);
    if (++n < 5) return;
    n = 0; logo.classList.remove('egg'); void logo.getBoundingClientRect(); logo.classList.add('egg');
    setTimeout(() => logo.classList.remove('egg'), 2100);
  });
})();

// ---------- Koordinatenanzeige unter dem Mauszeiger (alle Karten) ----------
GS.coords = m => {
  const el = document.createElement('div'); el.className = 'coord'; el.hidden = true;
  m.getContainer().appendChild(el);
  const f = v => v.toFixed(5);
  m.on('mousemove', e => { const { lng, lat } = e.lngLat.wrap(); el.textContent = 'Lat ' + f(lat) + '  ·  Lon ' + f(lng); el.hidden = false; });
  m.getCanvas().addEventListener('mouseleave', () => { el.hidden = true; });
};
GS.onMap(GS.coords);

// ---------- Kurzanleitung ----------
(() => {
  const $ = id => document.getElementById(id);
  const d = $('help'), open = () => { d.hidden = false; $('helpX').focus(); }, close = () => { d.hidden = true; $('helpBtn').focus(); };
  $('helpBtn').addEventListener('click', open);
  $('helpX').addEventListener('click', close);
  d.addEventListener('click', e => { if (e.target === d) close(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !d.hidden) close(); });
})();
