'use strict';
/* Horizon Atlas – Reiter Planeten-DB (#/planeten…, D4 der Cockpit-Aufteilung = plan-planeten-db.md P4, 17.10.2026).
   Nachbau der Ansicht aus horizon-system-planet-database.user.js: DB-Browser (9722 ff.: Filter, Vorlagen, Sortierung in bis zu
   drei Stufen, Favoriten, Vergleich, Statistik), Planet-Detail mit den 15 Prospektionswerten (Farben 16407–16530, Bauzeit-Faktor
   16351), Spieler (18597) und Verlauf über alle Systeme (Ersatz für den Ereignis-Browser 16654 ff.).
   Daten: planets, planet_prospect, prospect_reports, planet_changes, planet_players – nur lesend. Favoriten, Vergleich, Filter und
   Vorlagen je Browser in localStorage. Seit 28.12.2026 (Nutzer: „gleiche Ansicht wie im alten Skript“) wie dort: Typ-Mehrfachauswahl mit
   Anzahl, beliebig viele Wertfilter, System vor/zurück und eigenes System, Favoriten/Umlaufbahnen in drei Stufen, Sammelauswahl und
   mehrstufige Sortierung im Vergleich; dazu die Ansicht „Prospektierungswerte“ mit allen 16 Werten als Spalten. Seit P1 (Migration 20261018150001 Planeten-DB 2): Berichte aktiv/inaktiv/leer nach der
   Kennung des Planeten, „verschoben“/„neue Planet-ID“/„Bild“ im Verlauf, Spieler aus der View planet_players.
   Typnamen, Status und Verlaufsarten aus galaxie.js (PL_TYPE, PL_STATUS, PL_FIELD, plChgText). */

const PD_GROUPS = [
  ['Grundressourcen', ['Metallvorkommen', 'Mineralvorkommen', 'Treibstoffvorkommen']],
  ['Orbital', ['Orbital ausbeutbare Metallvorkommen', 'Orbital ausbeutbare Mineralvorkommen', 'Orbital ausbeutbare Treibstoffvorkommen']],
  ['Eigenschaften', ['Nutzbare Bodenfläche', 'Nutzbare Mondoberfläche', 'Kosten für Wohnraum', 'Forschungskosten', 'Gebäudekosten',
    'Baugeschwindigkeit', 'Geschätzte Besiedelbarkeit', 'Häufigkeit von Artefakten', 'Atmosphärendichte']],
];
const PD_BZF = 'Bauzeit-Faktor';
const PD_KEYS = [...PD_GROUPS.flatMap(g => g[1]), PD_BZF];
const PD_SHORT = { Metallvorkommen: 'Metall', Mineralvorkommen: 'Mineral', Treibstoffvorkommen: 'Treibstoff',
  'Orbital ausbeutbare Metallvorkommen': 'Orb. Metall', 'Orbital ausbeutbare Mineralvorkommen': 'Orb. Mineral',
  'Orbital ausbeutbare Treibstoffvorkommen': 'Orb. Treibstoff', 'Nutzbare Bodenfläche': 'Boden', 'Nutzbare Mondoberfläche': 'Mond',
  'Kosten für Wohnraum': 'Wohnraum', Forschungskosten: 'Forschung', Gebäudekosten: 'Gebäude', Baugeschwindigkeit: 'Baugeschw.',
  'Geschätzte Besiedelbarkeit': 'Besiedelbarkeit', 'Häufigkeit von Artefakten': 'Artefakte', Atmosphärendichte: 'Atmosphäre',
  [PD_BZF]: 'Bauzeit-Faktor' };
// Bewertung wie im Altskript: [Standard, +1 höher besser / −1 niedriger besser, erwartetes Minimum, Maximum]
const PD_RATE = { Metallvorkommen: [100, 1, 0, 300], Mineralvorkommen: [100, 1, 0, 300], Treibstoffvorkommen: [100, 1, 0, 300],
  'Orbital ausbeutbare Metallvorkommen': [100, 1, 0, 4000], 'Orbital ausbeutbare Mineralvorkommen': [100, 1, 0, 4000],
  'Orbital ausbeutbare Treibstoffvorkommen': [100, 1, 0, 4000], 'Nutzbare Bodenfläche': [100, 1, 0, 300],
  'Nutzbare Mondoberfläche': [100, 1, 0, 200], 'Kosten für Wohnraum': [100, -1, 40, 200], Forschungskosten: [100, -1, 30, 200],
  Gebäudekosten: [100, -1, 40, 200], Baugeschwindigkeit: [100, 1, 50, 250], 'Geschätzte Besiedelbarkeit': [100, 1, 0, 200],
  'Häufigkeit von Artefakten': [0, 1, 0, 15e6], Atmosphärendichte: [100, -1, 50, 200], [PD_BZF]: [1, 1, 0.25, 4] };

const pdKey = p => `${p.galaxy}:${p.system}:${p.orbit}`;
const pdGet = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const pdPut = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* egal */ } };
const pdFmt = (k, v) => v == null ? '–' : k === PD_BZF ? fmt(v, 2) : `${fmt(v, v < 10 ? 1 : 0)} %`;

// Farbe wie Altskript: grün in der guten, rot in der schlechten Richtung; Stärke = Abstand zum Standard / Abstand zur Bereichsgrenze
function pdTone(k, v) {
  const r = PD_RATE[k];
  if (!r || v == null || !isFinite(v)) return '';
  const [std, dir, min, max] = r;
  const good = dir > 0 ? v > std : v < std;
  const t = Math.min(Math.abs(v - std) / (Math.abs(good === dir > 0 ? max - std : std - min) || 1), 1);
  return t < 0.1 ? '' : ` style="background:color-mix(in srgb, var(${good ? '--ok' : '--bad'}) ${Math.round(10 + t * 30)}%, transparent)"`;
}

// Werte eines Planeten aus planet_prospect (gewichtetes Mittel) + Bauzeit-Faktor = Baugeschwindigkeit / Gebäudekosten
function pdVals(pr) {
  if (!pr?.vals) return null;
  const v = {};
  for (const [k, x] of Object.entries(pr.vals)) if (isFinite(+x)) v[k] = +x;
  if (v.Gebäudekosten > 0 && v.Baugeschwindigkeit != null) v[PD_BZF] = v.Baugeschwindigkeit / v.Gebäudekosten;
  return v;
}

// alle Planeten des Accounts (seitenweise, PostgREST gibt höchstens 1 000 je Abfrage) + Prospektion; 60 s zwischengespeichert
async function pdPages(table, q) {
  const out = [];
  for (let off = 0; off < 50000; off += 1000) {
    const page = await Cloud.q(table, { ...q, limit: 1000, offset: off });
    out.push(...page);
    if (page.length < 1000) break;
  }
  return out;
}
async function pdData(force) {
  if (!force && S.pd?.acc === S.acc && Date.now() - S.pd.at < 60e3) return S.pd;
  const a = `eq.${S.acc}`;
  const planets = await pdPages('planets', { account_id: a, order: 'galaxy,system,orbit' });
  const prospect = await pdPages('planet_prospect', { account_id: a, order: 'galaxy,system,orbit', select: 'galaxy,system,orbit,reports,probes,last_report,vals,inactive_reports,empty_reports' }).catch(() => []);
  const pr = new Map(prospect.map(x => [pdKey(x), x]));
  // Prospektiert, aber das System wurde nie gelesen: Der Planet stünde sonst nirgends → Zeile aus dem Bericht (Typ, Name), Besitzer unbekannt
  const known = new Set(planets.map(pdKey)), only = prospect.filter(x => x.reports > 0 && !known.has(pdKey(x)));
  if (only.length) {
    const reps = await pdPages('prospect_reports', { account_id: a, order: 'report_at.desc', select: 'galaxy,system,orbit,planet_type,planet_name' }).catch(() => []);
    for (const x of only) {
      const r = reps.find(y => pdKey(y) === pdKey(x) && y.planet_type) || {};
      planets.push({ galaxy: x.galaxy, system: x.system, orbit: x.orbit, type: r.planet_type || null, name: r.planet_name || '', owner: '', alliance: '', status: '',
        present: true, first_seen: x.last_report, last_seen: x.last_report, nurBericht: true });
    }
  }
  // pr nur mit aktiven Berichten (sonst gilt der Planet als nicht prospektiert); prAll zeigt auch die inaktiven
  for (const p of planets) { p.coords = pdKey(p); p.prAll = pr.get(p.coords) || null; p.pr = p.prAll?.reports > 0 ? p.prAll : null; p.v = pdVals(p.pr); }
  return (S.pd = { acc: S.acc, at: Date.now(), planets, byKey: new Map(planets.map(p => [p.coords, p])) });
}

// Filterzustand. types: Typcodes ('?' = unbekannt), leer = alle · fav '' | nur | ohne · bahn '' alle | belegt | leer ·
// vals: Wertfilter [{k, op, v}], alle müssen passen · view '' Planeten | werte · col = Wertspalte der Planetenansicht
const PD_DEF = { q: '', types: [], g: '', s1: '', s2: '', occ: '', status: '', prosp: '', fav: '', bahn: 'belegt', vals: [],
  view: '', col: PD_BZF, sort: [{ k: 'coords', d: 1 }] };
const PD_OPS = { gt: ['>', (a, b) => a > b], ge: ['≥', (a, b) => a >= b], lt: ['<', (a, b) => a < b], le: ['≤', (a, b) => a <= b],
  eq: ['=', (a, b) => Math.abs(a - b) < 0.01], ne: ['≠', (a, b) => Math.abs(a - b) >= 0.01] };
// gespeicherte Filter und Vorlagen von vor dem 28.12.2026 übernehmen (ein Typ, ein Wertfilter, Häkchen statt Auswahl)
function pdNorm(x) {
  const { type, vk, vop, vv, gone, ...o } = { ...x };
  if (!Array.isArray(o.types)) o.types = type ? [type] : [];
  if (!Array.isArray(o.vals)) o.vals = vk && vv !== '' && vv != null ? [{ k: vk, op: vop || 'ge', v: String(vv) }] : [];
  if (typeof o.fav === 'boolean') o.fav = o.fav ? 'nur' : '';
  if (gone && o.bahn == null) o.bahn = '';
  return { ...PD_DEF, ...o };
}
const pdF = () => pdNorm(pdGet('hz.pldb.f', {}));
const PD_CMP_MAX = 20;
const pdFav = () => new Set(pdGet('hz.pldb.fav', []));
const pdCmpList = () => pdGet('hz.pldb.cmp', []);
const PD_NAV = [['', 'Suche'], ['statistik', 'Statistik'], ['verlauf', 'Verlauf'], ['spieler', 'Spieler'], ['vergleich', 'Vergleich']];

async function viewPlanetDb(rest = []) {
  const sub = rest[0] || '';
  const d = await pdData();
  const nav = `<div class="card pdnav row">${PD_NAV.map(([k, t]) => `<a href="#/planeten${k ? '/' + k : ''}"${k === sub || (!k && sub === 'p') ? ' class="on"' : ''}>${t}${k === 'vergleich' ? '<span id="pdCmpN"></span>' : ''}</a>`).join('')}
    <span class="small muted">${fmt(d.planets.length)} Planeten erfasst · ${fmt(d.planets.filter(p => p.pr).length)} prospektiert · zuletzt gelesen ${esc(ago(d.planets.map(p => p.last_seen).sort().pop()))} · Seite geladen ${esc(clockT(d.at))}</span>
    <button id="pdReload" class="small" title="Daten neu laden">↻</button></div>`;
  if (sub === 'verlauf') await pdVerlauf(d, nav);
  else if (sub === 'spieler') await pdSpieler(d, nav);
  else if (sub === 'statistik') pdStatistik(d, nav);
  else if (sub === 'vergleich') pdVergleich(d, nav);
  else pdBrowser(d, nav, sub === 'p' ? rest[1] : null);
  pdCmpCount();
  $('#pdReload')?.addEventListener('click', async () => { await pdData(true); route(true); });
}

// Typauswahl schließt beim Klick daneben
document.addEventListener('click', e => { const t = document.querySelector('.pdtypes[open]'); if (t && !t.contains(e.target)) t.open = false; });

const pdCmpCount = () => { const n = pdCmpList().length, el = $('#pdCmpN'); if (el) el.textContent = n ? ` (${n})` : ''; };

/* ---------- Suche (DB-Browser) ---------- */
const PD_COLS = [['coords', 'Koordinaten'], ['name', 'Name'], ['type', 'Typ'], ['owner', 'Besitzer'], ['alliance', 'Allianz'], ['status', 'Status'],
  ['prosp', 'Prospektiert'], ['val', null], ['seen', 'Aktualisiert']];
// Ansicht „Prospektierungswerte“: ein Spaltenkopf je Wert (Sortierschlüssel v:<Wert>)
const PD_VCOLS = [['coords', 'Koordinaten'], ['name', 'Name'], ['type', 'Typ'], ['owner', 'Besitzer'], ['prosp', 'Sonden'], ...[PD_BZF, ...PD_KEYS.filter(k => k !== PD_BZF)].map(k => ['v:' + k, PD_SHORT[k]])];
const PD_ICON = { geschuetzt: '🛡️', aktiv: '✅', inaktiv: '💤', gesperrt: '🚫', urlaub: '🏖️' };
const pdStatus = s => s ? `${PD_ICON[s] ? PD_ICON[s] + ' ' : ''}${PL_STATUS[s] || s}` : '';
const pdBest = k => -PD_RATE[k][1];   // Sortierrichtung „beste zuerst“
function pdSortVal(p, k, f) {
  if (k.startsWith('v:')) return p.v?.[k.slice(2)] ?? null;
  switch (k) {
    case 'coords': return [p.galaxy, p.system, p.orbit];
    case 'name': return p.name ? p.name.toLowerCase() : null;
    case 'type': return p.type || null;
    case 'owner': return p.owner ? p.owner.toLowerCase() : null;
    case 'alliance': return p.alliance ? p.alliance.toLowerCase() : null;
    case 'status': return p.status || null;
    case 'prosp': return p.pr ? p.pr.probes : null;
    case 'val': return p.v?.[f.col] ?? null;
    case 'seen': return p.last_seen;
  }
  return null;
}
function pdCompare(a, b) {
  if (Array.isArray(a)) { for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1; return 0; }
  return a < b ? -1 : a > b ? 1 : 0;
}
// ohne: Teil des Filters, der nicht gelten soll ('types' für die Anzahl je Typ, 'sys' für System vor/zurück)
function pdFilter(list, f, ohne = '') {
  const q = f.q.trim().toLowerCase(), me = account()?.player || '', fav = pdFav();
  const vals = f.vals.filter(x => PD_RATE[x.k] && PD_OPS[x.op] && x.v !== '' && isFinite(+x.v));
  const val = (p, k) => k === PD_BZF && p.v?.[k] != null ? Math.round(p.v[k] * 100) / 100 : p.v?.[k];
  return list.filter(p => (!f.bahn || (f.bahn === 'leer') === !p.present)
    && (!q || [p.name, p.owner, p.alliance, p.coords, p.type, typeLabel(p), PL_STATUS[p.status] || p.status].some(x => (x || '').toLowerCase().includes(q)))
    && (ohne === 'types' || !f.types.length || f.types.includes(p.type || '?'))
    && (!f.g || p.galaxy === +f.g) && (ohne === 'sys' || ((!f.s1 || p.system >= +f.s1) && (!f.s2 || p.system <= +f.s2)))
    && (!f.occ || (f.occ === 'frei' ? !p.owner && !p.nurBericht : f.occ === 'belegt' ? !!p.owner : !!me && p.owner === me))
    && (!f.status || p.status === f.status)
    && (!f.prosp || (f.prosp === 'ja') === !!p.pr)
    && vals.every(x => val(p, x.k) != null && PD_OPS[x.op][1](val(p, x.k), +x.v))
    && (!f.fav || (f.fav === 'nur') === fav.has(p.coords)));
}
function pdSorted(list, f) {
  const keys = f.sort.length ? f.sort : PD_DEF.sort;
  return list.map(p => ({ p, s: keys.map(x => pdSortVal(p, x.k, f)) })).sort((A, B) => {
    for (let i = 0; i < keys.length; i++) {
      const a = A.s[i], b = B.s[i];
      if (a == null || b == null) { if (a !== b) return a == null ? 1 : -1; continue; }   // leer immer ans Ende
      const c = pdCompare(a, b) * keys[i].d;
      if (c) return c;
    }
    return pdCompare(pdSortVal(A.p, 'coords', f), pdSortVal(B.p, 'coords', f));
  }).map(x => x.p);
}
// Text aller Werte eines Planeten (Hinweis beim Überfahren)
const pdValText = p => p.pr ? `${p.pr.reports} Bericht${p.pr.reports === 1 ? '' : 'e'}, ${fmt(p.pr.probes)} Sonden (⌀ ${fmt(p.pr.probes / p.pr.reports)})\n`
  + PD_KEYS.filter(k => p.v?.[k] != null).map(k => `${k}: ${pdFmt(k, p.v[k])}`).join('\n') : '';

function pdBrowser(d, nav, sel) {
  const f = pdF(), presets = pdGet('hz.pldb.presets', {});
  const types = [...new Set(d.planets.map(p => p.type || '?'))].sort((a, b) => (a === '?') - (b === '?') || (a < b ? -1 : 1));
  const stats = [...new Set(d.planets.map(p => p.status).filter(Boolean))].sort();
  const gals = [...new Set([...Object.keys(PD_GAL).map(Number), ...d.planets.map(p => p.galaxy)])].sort((a, b) => a - b);
  const opt = (v, t, cur) => `<option value="${esc(v)}"${String(v) === String(cur) ? ' selected' : ''}>${esc(t)}</option>`;
  $('#view').innerHTML = `${nav}<div class="card pdfilter"><form id="pdForm" class="pdf">
      <label>Suche<input name="q" value="${esc(f.q)}" placeholder="Name, Koordinaten, Besitzer …"></label>
      <label>Galaxie<select name="g">${opt('', 'alle Galaxien', f.g)}${gals.map(g => opt(g, `${g}${PD_GAL[g] ? ' ' + PD_GAL[g] : ''}`, f.g)).join('')}</select></label>
      <label>System<span class="row nowrap"><button type="button" data-sys="-1" title="vorheriges erfasstes System">◀</button><input name="s1" type="number" min="1" max="9999" value="${esc(f.s1)}" class="pdn" placeholder="von">–<input name="s2" type="number" min="1" max="9999" value="${esc(f.s2)}" class="pdn" placeholder="bis"><button type="button" data-sys="1" title="nächstes erfasstes System">▶</button><button type="button" id="pdHome" title="eigenes System zeigen (leert die übrigen Filter)">📍</button></span></label>
      <div class="pdlab">Typ<details class="pdtypes"><summary id="pdTypSum"></summary><div class="pdtypbox"><button type="button" class="link" id="pdTypAll">alle Typen</button>
        ${types.map(t => `<label><input type="checkbox" name="t" value="${esc(t)}"${f.types.includes(t) ? ' checked' : ''}> ${t === '?' ? 'unbekannt' : `<span class="ptype t-${esc(t)}">${esc(t)}</span> ${esc(PL_TYPE[t] || '')}`} <span class="muted" data-tc="${esc(t)}"></span></label>`).join('')}</div></details></div>
      <label>Favoriten<select name="fav">${opt('', 'alle', f.fav)}${opt('nur', 'nur Favoriten', f.fav)}${opt('ohne', 'keine Favoriten', f.fav)}</select></label>
      <label>Prospektiert<select name="prosp">${opt('', 'alle', f.prosp)}${opt('ja', 'prospektiert', f.prosp)}${opt('nein', 'nicht prospektiert', f.prosp)}</select></label>
      <label>Planeten<select name="occ">${opt('', 'alle', f.occ)}${opt('belegt', 'besetzt', f.occ)}${opt('frei', 'frei', f.occ)}${opt('eigen', 'eigene', f.occ)}</select></label>
      <label>Spielerstatus<select name="status">${opt('', 'alle', f.status)}${stats.map(s => opt(s, pdStatus(s), f.status)).join('')}</select></label>
      <label>Umlaufbahnen<select name="bahn">${opt('belegt', 'nur besetzte', f.bahn)}${opt('leer', 'nur leere', f.bahn)}${opt('', 'alle', f.bahn)}</select></label>
      <div class="pdvals"><span class="small">🔬 Prospektierungsfilter</span> <button type="button" id="pdVAdd" class="small">+ Filter hinzufügen</button> <button type="button" id="pdVDel" class="small">alle löschen</button><div id="pdVals"></div></div>
    </form>
    <div class="row pdpre small"><span class="muted">Vorlage</span><select id="pdPreset"><option value="">–</option>${Object.keys(presets).sort().map(n => `<option>${esc(n)}</option>`).join('')}</select>
      <button id="pdPreSave" type="button">speichern …</button><button id="pdPreDel" type="button">löschen</button><button id="pdReset" type="button">alle Filter entfernen</button>
      <span class="muted">Sortieren: Spaltenkopf antippen, mit Umschalt bis zu drei Stufen.</span></div></div>
    <div class="pdgrid${f.view === 'werte' ? ' breit' : ''}"><div class="pdmain"><div class="card pdlist" id="pdList"></div>${window.HzPlanetwerte?.card(d.planets) || ''}</div><div class="pdside" id="pdDet"></div></div>`;   // Planetenwerte: details/planetwerte.js
  window.HzPlanetwerte?.bind($('#view'));
  const form = $('#pdForm');
  const read = () => {
    const n = { ...pdF() };
    for (const el of form.elements) if (['q', 'g', 's1', 's2', 'fav', 'prosp', 'occ', 'status', 'bahn'].includes(el.name)) n[el.name] = el.value;
    n.types = [...form.querySelectorAll('[name=t]:checked')].map(x => x.value);
    n.vals = [...form.querySelectorAll('.pdvr')].map(r => ({ k: r.querySelector('[name=vk]').value, op: r.querySelector('[name=vop]').value, v: r.querySelector('[name=vv]').value }));
    return n;
  };
  const vals = list => {
    $('#pdVals').innerHTML = list.map(x => `<div class="pdvr row nowrap"><select name="vk">${opt('', 'Wert wählen …', x.k)}${PD_KEYS.map(k => opt(k, k, x.k)).join('')}</select>
      <select name="vop">${Object.entries(PD_OPS).map(([k, o]) => opt(k, o[0], x.op)).join('')}</select><input name="vv" type="number" step="any" value="${esc(x.v)}" class="pdn" placeholder="${x.k === PD_BZF ? 'Faktor' : '%'}"><button type="button" data-vdel title="Filter entfernen">✕</button></div>`).join('');
  };
  const typSum = () => {
    const x = pdF(), n = pdCount(pdFilter(d.planets, x, 'types'), p => p.type || '?');
    $('#pdTypSum').textContent = !x.types.length ? 'alle Typen' : x.types.length === 1 ? (x.types[0] === '?' ? 'unbekannt' : x.types[0]) : `${x.types.length} Typen`;
    form.querySelectorAll('[data-tc]').forEach(el => { el.textContent = `(${n[el.dataset.tc] || 0})`; });
  };
  let tm;
  const show = () => { S.pdShow = 200; typSum(); pdList(d); };
  const apply = () => { pdPut('hz.pldb.f', read()); show(); };
  const put = o => { pdPut('hz.pldb.f', { ...read(), ...o }); route(true); };
  vals(f.vals);
  form.addEventListener('change', apply);
  form.addEventListener('input', e => { if (['q', 'vv'].includes(e.target.name)) { clearTimeout(tm); tm = setTimeout(apply, 250); } });
  form.addEventListener('submit', e => { e.preventDefault(); apply(); });
  form.addEventListener('click', async e => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.id === 'pdVAdd') { vals([...read().vals, { k: '', op: 'ge', v: '' }]); form.elements.prosp.value = 'ja'; apply(); }
    else if (b.id === 'pdVDel') { vals([]); apply(); }
    else if ('vdel' in b.dataset) { b.closest('.pdvr').remove(); apply(); }
    else if (b.id === 'pdTypAll') { form.querySelectorAll('[name=t]').forEach(x => { x.checked = false; }); apply(); }
    else if (b.dataset.sys) {      // nächstes System, in dem der übrige Filter etwas findet (am Ende von vorn)
      const x = read(), all = [...new Map(pdFilter(d.planets, x, 'sys').map(p => [`${p.galaxy}:${p.system}`, [p.galaxy, p.system]])).values()].sort(pdCompare), dir = +b.dataset.sys;
      if (!all.length) return toast('Kein erfasstes System passt zu den übrigen Filtern');
      const cur = x.s1 ? [+x.g || all.find(y => y[1] >= +x.s1)?.[0] || 0, dir > 0 ? +(x.s2 || x.s1) : +x.s1] : null;
      const next = !cur ? all.at(dir > 0 ? 0 : -1) : dir > 0 ? all.find(y => pdCompare(y, cur) > 0) || all[0] : all.findLast(y => pdCompare(y, cur) < 0) || all.at(-1);
      [form.elements.g.value, form.elements.s1.value, form.elements.s2.value] = [next[0], next[1], next[1]];
      apply();
    } else if (b.id === 'pdHome') {
      const m = String(await homeCoords().catch(() => '') || '').match(/^(\d+):(\d+):/);
      if (!m) return toast('Eigenes System unbekannt');
      put({ g: m[1], s1: m[2], s2: m[2], q: '', fav: '', prosp: '', occ: '', status: '', types: [] });
    }
  });
  $('#pdPreset').onchange = e => { const p = presets[e.target.value]; if (p) { pdPut('hz.pldb.f', pdNorm(p)); route(true); } };
  $('#pdPreSave').onclick = () => {
    const n = (prompt('Name der Vorlage', $('#pdPreset').value || '') || '').trim().slice(0, 40);
    if (!n || (presets[n] && !confirm(`Vorlage „${n}“ gibt es schon. Überschreiben?`))) return;
    pdPut('hz.pldb.presets', { ...presets, [n]: read() }); toast(`Vorlage „${n}“ gespeichert`); route(true);
  };
  $('#pdPreDel').onclick = () => {
    const n = $('#pdPreset').value;
    if (!n || !confirm(`Vorlage „${n}“ löschen?`)) return;
    const { [n]: _, ...restP } = presets; pdPut('hz.pldb.presets', restP); route(true);
  };
  $('#pdReset').onclick = () => { const x = pdF(); pdPut('hz.pldb.f', { ...PD_DEF, col: x.col, view: x.view }); route(true); };
  S.pdSel = sel && d.byKey.has(sel) ? sel : null;
  show();
  if (S.pdSel) pdShowSide(d);
}

function pdList(d) {
  const f = pdF(), fav = pdFav(), cmpL = pdCmpList(), cmp = new Set(cmpL), me = account()?.player || '', werte = f.view === 'werte';
  const list = pdSorted(pdFilter(d.planets, f), f);
  S.pdLast = list;
  pdCmpCount();
  const arrow = k => { const i = f.sort.findIndex(x => x.k === k); return i < 0 ? '' : ` ${f.sort[i].d > 0 ? '▲' : '▼'}${f.sort.length > 1 ? i + 1 : ''}`; };
  const head = (werte ? PD_VCOLS : PD_COLS).map(([k, t]) => `<th data-sort="${esc(k)}"${k.startsWith('v:') ? ` title="${esc(k.slice(2))}"` : ''}${['prosp', 'val', 'seen'].includes(k) || k.startsWith('v:') ? ' class="num"' : ''}>${esc(t ?? PD_SHORT[f.col])}${arrow(k)}</th>`).join('');
  const typ = p => p.type ? `<span class="ptype t-${esc(p.type)}">${esc(p.type)}</span>${werte ? '' : ` <span class="small muted">${esc(PL_TYPE[p.type] || p.type_name || '')}</span>`}` : '<span class="muted">?</span>';
  const own = p => p.owner ? `<a href="#/planeten/verlauf" data-vl="${esc(p.owner)}" title="Verlauf dieses Spielers">${esc(p.owner)}</a>` : `<span class="muted">${p.nurBericht ? '?' : 'frei'}</span>`;
  const rows = list.slice(0, S.pdShow).map(p => `<tr data-k="${p.coords}" class="${p.present ? '' : 'gone'}${p.coords === S.pdSel ? ' sel' : ''}${me && p.owner === me ? ' own' : ''}">
      <td class="pdstar${fav.has(p.coords) ? ' on' : ''}" data-fav title="Favorit">${fav.has(p.coords) ? '★' : '☆'}</td>
      <td><input type="checkbox" data-cmp title="${p.pr ? 'zum Vergleich' : 'keine Prospektierungsdaten'}"${cmp.has(p.coords) ? ' checked' : p.pr ? '' : ' disabled'}></td>
      <td class="nowrap"><a href="#/galaxie/${p.galaxy}/${p.system}" title="System in der Galaxie">${p.coords}</a></td>
      <td class="nowrap">${esc(p.name || '–')}</td><td class="nowrap">${typ(p)}</td><td>${own(p)}</td>
      ${werte ? `<td class="num small" title="${esc(pdValText(p))}">${p.pr ? fmt(p.pr.probes) : '<span class="muted">–</span>'}</td>
        ${PD_VCOLS.filter(([k]) => k.startsWith('v:')).map(([c]) => { const k = c.slice(2); return `<td class="num"${pdTone(k, p.v?.[k])}>${pdFmt(k, p.v?.[k])}</td>`; }).join('')}`
      : `<td>${esc(p.alliance)}</td><td class="small nowrap">${esc(pdStatus(p.status))}${p.present ? '' : ' <b>Bahn leer</b>'}</td>
      <td class="num small nowrap" title="${esc(pdValText(p))}">${p.pr ? `<span class="tag ok">✅ ${p.pr.reports} Bericht${p.pr.reports === 1 ? '' : 'e'} (⌀ ${fmt(p.pr.probes / p.pr.reports)})</span>` : '<span class="muted">nicht prospektiert</span>'}</td>
      <td class="num"${pdTone(f.col, p.v?.[f.col])}>${pdFmt(f.col, p.v?.[f.col])}</td>
      <td class="num small muted nowrap" title="${esc(ago(p.last_seen))}">${esc(dt(p.last_seen))}</td>`}</tr>`).join('');
  $('#pdList').innerHTML = `<div class="row between"><h2>Planeten <span class="muted small">${fmt(list.length)} Treffer${list.length > S.pdShow ? `, ${fmt(S.pdShow)} gezeigt` : ''}</span></h2>
      <span class="row small"><span class="pdsw"><button data-view=""${werte ? '' : ' class="on"'}>Planeten</button><button data-view="werte"${werte ? ' class="on"' : ''}>Prospektierungswerte</button></span>
        ${werte ? '' : `<label class="row nowrap">Wertspalte <select id="pdCol">${PD_KEYS.map(k => `<option value="${esc(k)}"${k === f.col ? ' selected' : ''}>${esc(PD_SHORT[k])}</option>`).join('')}</select></label>`}</span></div>
    <div class="row small pdcbar"><span>🔬 Vergleich: ${cmpL.length} Planet${cmpL.length === 1 ? '' : 'en'} ausgewählt</span><button data-c="go"${cmpL.length < 2 ? ' disabled' : ''}>⚖️ Planeten vergleichen</button>
      <button data-c="all">alle Treffer wählen</button><button data-c="none"${cmpL.length ? '' : ' disabled'}>Auswahl löschen</button><span class="muted">Zeile antippen = alle Werte und Berichte</span></div>
    ${list.length ? `<div class="pdscroll"><table class="wide pdtab small${werte ? ' pdwerte' : ''}"><thead><tr><th title="Favorit">⭐</th><th title="Vergleich">⚖️</th>${head}</tr></thead><tbody>${rows}</tbody></table></div>
      ${list.length > S.pdShow ? `<p><button id="pdMore">weitere ${fmt(Math.min(200, list.length - S.pdShow))} zeigen</button></p>` : ''}`
      : `<p class="muted">${d.planets.length ? 'Kein Planet passt zum Filter.' : 'Noch keine Planeten erfasst. Systeme liest „System lesen“ im Reiter Galaxie oder der Autobuilder im Spiel unter „Sonden“.'}</p>`}`;
  const L = $('#pdList');
  L.querySelectorAll('th[data-sort]').forEach(th => th.addEventListener('click', e => {
    const k = th.dataset.sort, cur = pdF(), first = k === 'val' ? pdBest(cur.col) : k.startsWith('v:') ? pdBest(k.slice(2)) : 1;   // Werte: beste zuerst
    let s = [...cur.sort];
    const i = s.findIndex(x => x.k === k);
    if (e.shiftKey) { if (i >= 0) s[i] = { k, d: -s[i].d }; else if (s.length < 3) s.push({ k, d: first }); }
    else s = [{ k, d: i === 0 && s.length === 1 ? -s[0].d : first }];
    pdPut('hz.pldb.f', { ...cur, sort: s }); pdList(d);
  }));
  L.querySelectorAll('[data-view]').forEach(b => b.addEventListener('click', () => {
    pdPut('hz.pldb.f', { ...pdF(), view: b.dataset.view }); L.closest('.pdgrid').classList.toggle('breit', b.dataset.view === 'werte'); pdList(d);
  }));
  $('#pdCol')?.addEventListener('change', e => { pdPut('hz.pldb.f', { ...pdF(), col: e.target.value }); pdList(d); });
  const setCmp = c => { pdPut('hz.pldb.cmp', c); window.HzPlanetwerte?.refresh($('#view')); pdList(d); };
  L.querySelectorAll('[data-c]').forEach(b => b.addEventListener('click', () => {
    if (b.dataset.c === 'go') location.hash = '#/planeten/vergleich';
    else if (b.dataset.c === 'none') setCmp([]);
    else {
      const all = [...new Set([...cmpL, ...list.filter(p => p.pr).map(p => p.coords)])];
      if (all.length === cmpL.length) return toast('Keine weiteren Treffer mit Prospektierungsdaten');
      if (all.length > PD_CMP_MAX) toast(`Vergleich zeigt höchstens ${PD_CMP_MAX} Planeten – die ersten ${PD_CMP_MAX} gewählt`);
      setCmp(all.slice(0, PD_CMP_MAX));
    }
  }));
  $('#pdMore')?.addEventListener('click', () => { S.pdShow += 200; pdList(d); });
  L.querySelector('tbody')?.addEventListener('click', e => {
    const tr = e.target.closest('tr[data-k]'), vl = e.target.closest('[data-vl]');
    if (vl) pdPut('hz.pldb.vf', { ...pdGet('hz.pldb.vf', {}), q: vl.dataset.vl });   // der Link öffnet den Verlauf
    if (!tr || e.target.closest('a')) return;
    const k = tr.dataset.k;
    if (e.target.closest('[data-fav]')) {
      const s = pdFav(); s.has(k) ? s.delete(k) : s.add(k); pdPut('hz.pldb.fav', [...s]); return pdList(d);
    }
    if (e.target.closest('[data-cmp]')) {
      const c = pdCmpList().filter(x => x !== k);
      if (e.target.checked) { if (c.length >= PD_CMP_MAX) { e.target.checked = false; return toast(`Höchstens ${PD_CMP_MAX} Planeten im Vergleich`); } c.push(k); }
      return setCmp(c);
    }
    S.pdSel = S.pdSel === k ? null : k;
    history.replaceState(null, '', S.pdSel ? `#/planeten/p/${k}` : '#/planeten');
    L.querySelectorAll('tr.sel').forEach(x => x.classList.remove('sel'));
    if (S.pdSel) tr.classList.add('sel');
    pdShowSide(d);
    if (S.pdSel && werte) $('#pdDet').scrollIntoView({ behavior: 'smooth', block: 'start' });   // steht dort unter der Tabelle
  });
  if (!S.pdSel) pdShowSide(d);       // Übersicht rechts gehört zu den Treffern
}

// rechte Spalte: Planet-Detail, sonst Statistik der Treffer
function pdShowSide(d) {
  const box = $('#pdDet');
  if (!box) return;
  const p = S.pdSel && d.byKey.get(S.pdSel);
  if (!p) { box.innerHTML = pdStats(S.pdLast || d.planets); return; }
  box.innerHTML = `<div class="card"><p class="muted">Lädt …</p></div>`;
  pdDetail(p).then(h => { if (S.pdSel !== p.coords) return; box.innerHTML = h; pdBindDetail(d, p); })   // inzwischen anderer Planet gewählt → verwerfen
    .catch(e => { if (S.pdSel === p.coords) box.innerHTML = `<div class="card"><p class="err">${esc(e.message)}</p></div>`; });
}

function pdStats(list) {
  const pres = list.filter(p => p.present);
  const by = {};
  for (const p of pres) by[p.type || '?'] = (by[p.type || '?'] || 0) + 1;
  const max = Math.max(1, ...Object.values(by));
  const rows = Object.entries(by).sort((a, b) => b[1] - a[1]).map(([t, n]) => `<tr><td class="nowrap">${t === '?' ? '<span class="muted">unbekannt</span>'
    : `<span class="ptype t-${esc(t)}">${esc(t)}</span> <span class="small">${esc(PL_TYPE[t] || '')}</span>`}</td><td class="num">${n}</td>
    <td style="width:45%"><div class="pdbar" style="width:${Math.round(n / max * 100)}%"></div></td></tr>`).join('');
  const free = pres.filter(p => !p.owner).length;
  return `<div class="card"><h2>Statistik <span class="muted small">der Treffer</span></h2>
    <p class="small">${fmt(pres.length)} Planeten · ${fmt(free)} frei · ${fmt(pres.length - free)} belegt · ${fmt(pres.filter(p => p.pr).length)} prospektiert
      · ${fmt(new Set(pres.map(p => `${p.galaxy}:${p.system}`)).size)} Systeme</p>
    ${rows ? `<table class="wide small"><tr><th>Typ</th><th class="num">Anzahl</th><th>Verteilung</th></tr>${rows}</table>` : ''}
    <p class="small muted">Zeile in der Liste antippen zeigt hier den Planeten: 15 Werte, Berichte, Verlauf.</p></div>${pdValStats(pres)}`;
}
// Prospektierungswerte der Treffer: Durchschnitt und bester Planet je Wert
function pdValStats(list) {
  const pr = list.filter(p => p.v && Object.keys(p.v).length);
  if (!pr.length) return '';
  const rows = PD_KEYS.map(k => {
    const xs = pr.filter(p => p.v[k] != null);
    if (!xs.length) return '';
    const avg = xs.reduce((s, p) => s + p.v[k], 0) / xs.length, b = xs.reduce((a, p) => (p.v[k] - a.v[k]) * PD_RATE[k][1] > 0 ? p : a);
    return `<tr><td title="${esc(k)}">${esc(PD_SHORT[k])}</td><td class="num"${pdTone(k, avg)}>${pdFmt(k, avg)}</td><td class="num"${pdTone(k, b.v[k])}>${pdFmt(k, b.v[k])}</td>
      <td class="nowrap"><a href="#/planeten/p/${b.coords}">${b.coords}</a>${b.type ? ` <span class="ptype t-${esc(b.type)}">${esc(b.type)}</span>` : ''}</td></tr>`;
  }).join('');
  return `<div class="card"><h2>Prospektierungswerte <span class="muted small">${fmt(pr.length)} Planet${pr.length === 1 ? '' : 'en'} der Treffer</span></h2>
    <table class="wide small"><tr><th>Wert</th><th class="num">⌀</th><th class="num">bester</th><th>Planet</th></tr>${rows}</table></div>`;
}

// Bericht passt zum heutigen Planeten? Gleiche Regel wie die View planet_prospect: main_p_id (und Typ nicht umgeformt) → Bild →
// Name+Typ; ohne Kennung gilt der Bericht; Bahn leer → inaktiv. Rückgabe [aktiv, Grund].
function pdRepActive(r, p) {
  if (!p.present) return [false, 'Bahn leer'];
  if (r.main_p_id && p.main_p_id) {
    if (String(r.main_p_id) !== String(p.main_p_id)) return [false, `anderer Planet (ID ${r.main_p_id})`];
    const moved = pdKey(r) !== p.coords ? `verschoben von ${pdKey(r)}` : 'gleiche Planet-ID';
    return r.planet_type && p.type && r.planet_type !== p.type ? [false, `umgeformt (${r.planet_type} → ${p.type})`] : [true, moved];
  }
  if (r.image && p.image) return r.image === p.image ? [true, 'gleiches Bild'] : [false, 'Bild geändert'];
  if (r.planet_name && r.planet_type && p.name && p.type)
    return r.planet_name === p.name && r.planet_type === p.type ? [true, 'Name und Typ gleich'] : [false, 'Name oder Typ geändert'];
  return [true, 'ohne Kennung'];
}

async function pdDetail(p) {
  const where = { account_id: `eq.${S.acc}`, galaxy: `eq.${p.galaxy}`, system: `eq.${p.system}`, orbit: `eq.${p.orbit}` };
  // Berichte dieser Bahn und – nach einer Verschiebung – die Berichte mit derselben Planet-ID von der alten Stelle
  const rw = p.main_p_id ? { account_id: where.account_id, or: `(and(galaxy.eq.${p.galaxy},system.eq.${p.system},orbit.eq.${p.orbit}),main_p_id.eq.${p.main_p_id})` } : where;
  const [reports, changes, pw] = await Promise.all([
    Cloud.q('prospect_reports', { ...rw, select: 'galaxy,system,orbit,report_at,probes,vals,src_id,planet_type,planet_name,main_p_id,image,prospector',
      order: 'report_at.desc', limit: 50 }).catch(() => []),
    Cloud.q('planet_changes', { ...where, order: 't.desc,id.desc', limit: 50 }),
    window.HzPlanetwerte?.section(p).catch(() => '') || '',   // Planetenwerte eigener Planeten: details/planetwerte.js
  ]);
  const fav = pdFav().has(p.coords), cmp = pdCmpList().includes(p.coords);
  const vals = p.v ? PD_GROUPS.map(([g, ks]) => `<tr><th colspan="2" class="pdgrp">${g}</th></tr>${ks.map(k => `<tr><td>${esc(k)}</td>
      <td class="num"${pdTone(k, p.v[k])}>${pdFmt(k, p.v[k])}</td></tr>`).join('')}`).join('')
    + `<tr><th colspan="2" class="pdgrp">Berechnet</th></tr><tr><td title="Baugeschwindigkeit ÷ Gebäudekosten: > 1 baut schneller als ein Standardplanet">${PD_BZF}</td>
      <td class="num"${pdTone(PD_BZF, p.v[PD_BZF])}>${pdFmt(PD_BZF, p.v[PD_BZF])}</td></tr>` : '';
  const rep = reports.map(r => {
    const [on, why] = pdRepActive(r, p), n = Object.keys(r.vals || {}).length;
    return `<tr${on ? '' : ' class="muted"'}><td class="small nowrap">${esc(dt(r.report_at))}</td><td class="num">${fmt(r.probes)}</td>
      <td class="num">${n || '<span class="muted">leer</span>'}</td><td class="small">${on ? 'aktiv' : 'inaktiv'} <span class="muted">· ${esc(why)}</span></td>
      <td class="small">${esc(r.prospector || '')}</td></tr>`;
  }).join('');
  const chg = changes.map(c => `<tr><td class="small muted nowrap">${esc(dt(c.t))}</td><td class="small">${esc(PL_FIELD[c.field] || c.field)}</td>
    <td class="small wrapall">${plChgText(c)}</td></tr>`).join('');
  const pa = p.prAll;
  const prHead = !pa ? '' : `<span class="muted small">${p.pr ? `${pa.reports} aktive${pa.reports === 1 ? 'r' : ''} Bericht${pa.reports === 1 ? '' : 'e'}
    · ${fmt(pa.probes)} Sonden (⌀ ${fmt(pa.probes / pa.reports)}) · zuletzt ${esc(dt(pa.last_report))}` : 'kein aktiver Bericht'}${pa.empty_reports ? ` · ${pa.empty_reports} leer` : ''}${pa.inactive_reports ? ` · ${pa.inactive_reports} inaktiv` : ''}</span>`;
  return `<div class="card pddet"><div class="row between"><h2>${esc(p.name || 'Planet')} <span class="muted small">${p.coords}</span></h2>
      <span class="row"><button data-dfav title="Favorit">${fav ? '★' : '☆'}</button><button data-dcmp>${cmp ? 'aus Vergleich' : 'zum Vergleich'}</button><button data-dclose title="schließen">✕</button></span></div>
    <p class="small">${p.type ? `<span class="ptype t-${esc(p.type)}">${esc(p.type)}</span> ${esc(typeLabel(p))}` : '<span class="muted">Typ unbekannt</span>'}
      · ${p.owner ? `${esc(p.owner)}${p.alliance ? ` [${esc(p.alliance)}]` : ''}${p.status ? ` · ${esc(PL_STATUS[p.status] || p.status)}` : ''}` : p.nurBericht ? 'Besitzer unbekannt – System noch nicht gelesen' : 'frei'}
      ${p.present ? '' : ` · <b>Bahn leer seit ${esc(dt(p.changed_at))}</b>`}</p>
    <p class="small muted">Erstmals ${esc(dt(p.first_seen))} · zuletzt ${esc(dt(p.last_seen))}${p.main_p_id ? ` · Planet-ID ${p.main_p_id}` : ''}
      · <a href="#/galaxie/${p.galaxy}/${p.system}">System ${p.galaxy}:${p.system} in der Galaxie</a></p>
    <h3>Prospektion ${prHead}</h3>
    ${vals ? `<table class="wide small pdvals">${vals}</table><p class="small muted">Gewichtetes Mittel nach Sondenzahl, je Wert nur über die Berichte, die ihn enthalten.
      Grün/rot = besser/schlechter als ein Standardplanet (Farbregeln aus der alten Planeten-DB).</p>`
      : pa ? '<p class="small muted">Alle Berichte gehören zu einem früheren Planeten auf dieser Bahn (inaktiv) – neu prospektieren.</p>'
      : '<p class="small muted">Noch nicht prospektiert. Prospektionssonden (PRDR) brauchen Werft 3, Kommunikationstechnik 13 und Sensortechnik 1 (sonden.md).</p>'}
    ${rep ? `<details class="sub"><summary class="small">Berichte (${reports.length})</summary><table class="wide small"><tr><th>Zeit</th><th class="num">Sonden</th><th class="num">Werte</th><th>Gilt</th><th>von</th></tr>${rep}</table>
      <p class="small muted">Ins Mittel gehen nur aktive Berichte: gleiche Planet-ID (und nicht umgeformt), sonst gleiches Bild, sonst gleicher Name und Typ.
      Leere Berichte zählen als Bericht, liefern aber keine Werte.</p></details>` : ''}
    ${pw}
    <h3>Verlauf</h3>${chg ? `<table class="wide small"><tr><th>Zeit</th><th>Was</th><th>Änderung</th></tr>${chg}</table>` : '<p class="small muted">Keine Änderungen.</p>'}
    ${pdActions(p)}</div>`;
}

// Aktionsbereich (Entscheidung 7.3 neu, 17.10. abends: Spielaktionen im Atlas nur Owner, jede einzeln mit Rückfrage, als Kommando
// ans Skript). Prospektieren: details/sonden.js (Dialog, Kommando „sonden“ an den Autobuilder ab 0.5.33, plan-planeten-db.md P5).
// p = Planet (Planet-Detail) oder null (System in der Galaxie; dort steht der Knopf je Bahn).
function pdActions(p) {
  if (!isOwner()) return '';
  return `<div class="pdact"><h3>Aktionen <span class="muted small">${p ? `Planet ${p.coords}` : 'System'}</span></h3><div class="row">
    ${p ? prbButton(p) || '<span class="small muted">Bahn leer – nichts zu prospektieren</span>' : '<span class="small muted">Prospektieren: Knopf 🛰 an der Bahn</span>'}
    <span class="small muted">Rückfrage mit Sondenzahl, Verbänden und „Nur prüfen“</span></div></div>`;
}

function pdBindDetail(d, p) {
  const box = $('#pdDet');
  box.querySelector('[data-dclose]')?.addEventListener('click', () => { S.pdSel = null; history.replaceState(null, '', '#/planeten'); pdList(d); pdShowSide(d); });
  box.querySelector('[data-dfav]')?.addEventListener('click', () => { const s = pdFav(); s.has(p.coords) ? s.delete(p.coords) : s.add(p.coords); pdPut('hz.pldb.fav', [...s]); pdList(d); pdShowSide(d); });
  box.querySelector('[data-dcmp]')?.addEventListener('click', () => {
    const c = pdCmpList(), i = c.indexOf(p.coords);
    i >= 0 ? c.splice(i, 1) : c.push(p.coords);
    pdPut('hz.pldb.cmp', c.slice(-PD_CMP_MAX)); window.HzPlanetwerte?.refresh($('#view')); pdList(d); pdShowSide(d);
  });
}

/* ---------- Statistik (Altskript createStatisticsDialog 10846 / calculateDetailedStatistics 12820) ----------
   Kacheln, Besiedlung nach Typ und Galaxie, andere Objekte, Typ-Verteilung je Galaxie, Bahn × Typ je Galaxie (Farbverlauf je Zeile
   rot → gelb → grün zwischen kleinster und größter Zahl, größte fett). Hauptplaneten = die 17 Planetentypen; Asteroidenfelder,
   Sprungtore usw. zählen als andere Objekte, Planeten ohne bekannten Typ (Sternwarte < 2) gesondert. Wahlweise nur die Treffer der Suche. */
const PD_MAIN = new Set(['STPL', 'VUPL', 'JUPL', 'FOPL', 'HYPL', 'DSPL', 'LVPL', 'MUPL', 'CLPL', 'IDPL', 'MIPL', 'EOPL', 'ACPL', 'ICPL', 'WAPL', 'RKPL', 'CRPL']);
const PD_GAL = { 1: 'Green Heart', 2: 'Blue Heaven', 3: 'Ghost Island', 4: 'Deep Water', 5: 'Fire Starter', 6: 'Pantheon' };   // Namen aus dem Altskript (12873)
const pdTypeCell = t => `<span class="ptype t-${esc(t)}">${esc(t)}</span> <span class="small">${esc(PL_TYPE[t] || '')}</span>`;
const pdCount = (list, f) => { const o = {}; for (const x of list) { const k = f(x); o[k] = (o[k] || 0) + 1; } return o; };
function pdBarTable(head, counts, total, label, sort) {
  const rows = Object.entries(counts).sort(sort || ((a, b) => b[1] - a[1]));
  if (!rows.length) return '<p class="small muted">Keine Daten.</p>';
  const max = Math.max(...rows.map(r => r[1]));   // Balken relativ zum größten Wert, Anteil in der Spalte %
  return `<table class="wide small"><tr><th>${head}</th><th class="num">Anzahl</th><th>Verteilung</th><th class="num">%</th></tr>${rows.map(([k, n]) =>
    `<tr><td class="nowrap">${label(k)}</td><td class="num">${fmt(n)}</td><td style="width:45%"><div class="pdbar" style="width:${(n / max * 100).toFixed(1)}%"></div></td>
      <td class="num muted">${fmt(n / total * 100, 1)}</td></tr>`).join('')}</table>`;
}
// Zelle der Bahn-Tabelle: rot (selten) → gelb → grün (häufig) innerhalb der Zeile
function pdHeat(n, min, max) {
  if (!n) return '';
  const t = max === min ? 1 : (n - min) / (max - min);
  const c = t < 0.5 ? `color-mix(in srgb, var(--warn) ${Math.round(t * 200)}%, var(--bad))` : `color-mix(in srgb, var(--ok) ${Math.round((t - 0.5) * 200)}%, var(--warn))`;
  return ` style="background:color-mix(in srgb, ${c} 35%, transparent)"`;
}
function pdStatistik(d, nav) {
  const useF = !!pdGet('hz.pldb.statf', false);
  const all = useF ? pdFilter(d.planets, { ...pdF(), bahn: '' }) : d.planets;
  const pres = all.filter(p => p.present), gone = all.length - pres.length;
  const main = pres.filter(p => PD_MAIN.has(p.type)), other = pres.filter(p => p.type && !PD_MAIN.has(p.type)), unk = pres.filter(p => !p.type);
  const occ = main.filter(p => p.owner);
  const systems = new Set(pres.map(p => `${p.galaxy}:${p.system}`)).size;
  const gals = [...new Set(main.map(p => p.galaxy))].sort((a, b) => a - b);
  const galName = g => `${g}${PD_GAL[g] ? ` · ${PD_GAL[g]}` : ''}`;
  const tile = (n, t, tip = '') => `<div class="pdtile"${tip ? ` title="${esc(tip)}"` : ''}><b>${n}</b><span class="small muted">${t}</span></div>`;
  const galCards = gals.map(g => {
    const gp = main.filter(p => p.galaxy === g);
    return `<div class="card"><h3>Galaxie ${esc(galName(g))} <span class="muted small">${fmt(gp.length)} Planeten</span></h3>${pdBarTable('Typ', pdCount(gp, p => p.type), gp.length, pdTypeCell)}</div>`;
  }).join('');
  const posCards = gals.map(g => {
    const gp = main.filter(p => p.galaxy === g);
    const types = [...new Set(gp.map(p => p.type))].sort();
    const by = new Map();
    for (const p of gp) { const r = by.get(p.orbit) || {}; r[p.type] = (r[p.type] || 0) + 1; by.set(p.orbit, r); }
    const rows = [...by.keys()].sort((a, b) => a - b).map(o => {
      const r = by.get(o), xs = Object.values(r), min = Math.min(...xs), max = Math.max(...xs);
      return `<tr><th class="num">${o}</th>${types.map(t => `<td class="num"${pdHeat(r[t], min, max)}>${r[t] ? (r[t] === max ? `<b>${r[t]}</b>` : r[t]) : '<span class="muted">–</span>'}</td>`).join('')}
        <td class="num muted">${xs.reduce((a, b) => a + b, 0)}</td></tr>`;
    }).join('');
    return `<div class="card"><h3>Galaxie ${esc(galName(g))} <span class="muted small">Bahn × Typ, ${new Set(gp.map(p => p.system)).size} Systeme</span></h3>
      <div class="pdscroll"><table class="wide small pdheat"><tr><th class="num">Bahn</th>${types.map(t => `<th class="num" title="${esc(PL_TYPE[t] || t)}"><span class="ptype t-${esc(t)}">${esc(t)}</span></th>`).join('')}<th class="num">Σ</th></tr>${rows}</table></div></div>`;
  }).join('');
  $('#view').innerHTML = `${nav}<div class="card"><div class="row between"><h2>Statistik <span class="muted small">${useF ? 'Treffer der Suche' : 'alle erfassten Planeten'}</span></h2>
      <label class="small row"><input type="checkbox" id="pdStatF"${useF ? ' checked' : ''}> Filter der Suche anwenden</label></div>
    <div class="pdtiles">${tile(fmt(systems), 'bekannte Systeme')}${tile(fmt(main.length), 'bekannte Planeten', 'die 17 Planetentypen')}
      ${tile(fmt(occ.length), 'besiedelte Planeten')}${tile(fmt(main.length - occ.length), 'freie Planeten')}${tile(fmt(other.length), 'andere Objekte', 'Asteroidenfelder, Sprungtore, Schreine, Arenen, Mutterschiffe')}
      ${tile(fmt(unk.length), 'Typ unbekannt', 'erst ab Sternwarte 2 sichtbar')}${tile(fmt(all.length), 'erfasste Positionen')}${tile(fmt(gone), 'leere Positionen', 'Bahn war belegt, ist jetzt leer')}
      ${tile(all.length ? `${fmt(pres.length / all.length * 100, 1)} %` : '–', 'Belegungsrate', 'belegte ÷ erfasste Positionen')}</div>
    <p class="small muted">Erfasst wird nur, was gelesen wurde: das eigene System, „System lesen“ im Reiter Galaxie und der Sondenlauf des Autobuilders. Bahnen, die nie belegt waren, kennt die Datenbank nicht.</p></div>
    <div class="cols2"><div class="card"><h3>Besiedlung nach Typ <span class="muted small">${fmt(occ.length)} besiedelt</span></h3>${pdBarTable('Typ', pdCount(occ, p => p.type), occ.length, pdTypeCell)}</div>
      <div class="card"><h3>Besiedlung nach Galaxie</h3>${pdBarTable('Galaxie', pdCount(occ, p => p.galaxy), occ.length, g => esc(galName(g)), (a, b) => a[0] - b[0])}
        ${other.length ? `<h3>Andere Objekte <span class="muted small">${fmt(other.length)}</span></h3>${pdBarTable('Typ', pdCount(other, p => p.type), other.length, pdTypeCell)}` : ''}</div></div>
    <h2 class="pdsec">Typ-Verteilung je Galaxie</h2>${galCards ? `<div class="cols2">${galCards}</div>` : '<p class="muted">Noch keine Planeten mit bekanntem Typ.</p>'}
    <h2 class="pdsec">Typ-Verteilung nach Bahn <span class="muted small">je Zeile rot = selten → grün = häufig, häufigster Typ fett</span></h2>${posCards || '<p class="muted">Noch keine Planeten mit bekanntem Typ.</p>'}`;
  $('#pdStatF').addEventListener('change', e => { pdPut('hz.pldb.statf', e.target.checked); route(true); });
}

/* ---------- Vergleich: gewählte Planeten nebeneinander, bester Wert je Zeile fett. Sortierung wie im Altskript (15555 ff.): bis zu
   fünf Ebenen, je Ebene ein Wert „beste zuerst“ (links) oder „schlechteste zuerst“; ohne Wert immer rechts. ---------- */
function pdVergleich(d, nav) {
  const lv = pdGet('hz.pldb.cmps', []).filter(x => PD_RATE[x?.k]).slice(0, 5);
  const list = pdCmpList().map(k => d.byKey.get(k)).filter(Boolean).sort((a, b) => {
    for (const { k, d: dir } of lv) {
      const x = a.v?.[k], y = b.v?.[k];
      if (x == null || y == null) { if ((x == null) !== (y == null)) return x == null ? 1 : -1; continue; }
      if (x !== y) return (x < y ? -1 : 1) * pdBest(k) * dir;
    }
    return pdCompare([a.galaxy, a.system, a.orbit], [b.galaxy, b.system, b.orbit]);
  });
  const best = k => {
    const xs = list.map(p => p.v?.[k]).filter(v => v != null);
    if (xs.length < 2) return null;
    return PD_RATE[k][1] > 0 ? Math.max(...xs) : Math.min(...xs);
  };
  const row = (lbl, f) => `<tr><td>${lbl}</td>${list.map(p => `<td class="num">${f(p)}</td>`).join('')}</tr>`;
  const vrow = k => { const b = best(k); return `<tr><td>${esc(k)}</td>${list.map(p => { const v = p.v?.[k];
    return `<td class="num"${pdTone(k, v)}>${v != null && v === b ? `<b>${pdFmt(k, v)}</b>` : pdFmt(k, v)}</td>`; }).join('')}</tr>`; };
  const used = new Set(lv.map(x => x.k));
  const sort = `<div class="row small pdcbar"><span>Sortierung:</span>${lv.map((x, i) => `<span class="row nowrap pdlv">${i + 1}. <select data-lk="${i}">${PD_KEYS.filter(k => k === x.k || !used.has(k)).map(k =>
      `<option value="${esc(k)}"${k === x.k ? ' selected' : ''}>${esc(k)}</option>`).join('')}</select><button data-ld="${i}">${x.d > 0 ? '▼ beste zuerst' : '▲ schlechteste zuerst'}</button><button data-lx="${i}" title="Ebene entfernen">✕</button></span>`).join('') || '<span class="muted">nach Koordinaten</span>'}
      <button id="pdLvAdd"${lv.length >= 5 ? ' disabled' : ''}>+ Ebene</button><button id="pdLvNo"${lv.length ? '' : ' disabled'}>zurücksetzen</button></div>`;
  const body = !list.length ? `<p class="muted">Noch nichts gewählt – in der Suche bei einem Planeten ☐ anhaken (bis zu ${PD_CMP_MAX}).</p>`
    : `${sort}<div class="pdscroll"><table class="wide small pdcmp"><tr><th>Koordinaten<br>Planetenname</th>${list.map(p => `<th><a href="#/planeten/p/${p.coords}">${p.coords}</a><br>${esc(p.name || 'Unbenannt')}
        <button class="link small" data-rm="${p.coords}" title="aus dem Vergleich">✕</button></th>`).join('')}</tr>
      ${row('Typ', p => p.type ? `<span class="ptype t-${esc(p.type)}">${esc(p.type)}</span> ${esc(PL_TYPE[p.type] || '')}` : '?')}
      ${row('Besitzer', p => p.owner ? esc(p.owner) + (p.alliance ? ` [${esc(p.alliance)}]` : '') : `<span class="muted">${p.nurBericht ? '?' : 'frei'}</span>`)}
      ${row('Prospektion', p => p.pr ? `${p.pr.reports} Ber. · ${fmt(p.pr.probes)} S.` : '<span class="muted">–</span>')}
      ${[...PD_GROUPS, ['Berechnet', [PD_BZF]]].map(([g, ks]) => `<tr><th colspan="${list.length + 1}" class="pdgrp">${g}</th></tr>${ks.map(vrow).join('')}`).join('')}
      </table></div><p><button id="pdCmpClear">Vergleich leeren</button></p>`;
  $('#view').innerHTML = `${nav}<div class="card"><h2>Vergleich <span class="muted small">${list.length} Planet${list.length === 1 ? '' : 'en'} · bester Wert je Zeile fett</span></h2>${body}</div>`;
  const V = $('#view'), setLv = x => { pdPut('hz.pldb.cmps', x); route(true); };
  V.querySelectorAll('[data-rm]').forEach(b => b.addEventListener('click', () => { pdPut('hz.pldb.cmp', pdCmpList().filter(x => x !== b.dataset.rm)); route(true); }));
  V.querySelectorAll('[data-lk]').forEach(s => s.addEventListener('change', () => setLv(lv.map((x, i) => i === +s.dataset.lk ? { ...x, k: s.value } : x))));
  V.querySelectorAll('[data-ld]').forEach(b => b.addEventListener('click', () => setLv(lv.map((x, i) => i === +b.dataset.ld ? { ...x, d: -x.d } : x))));
  V.querySelectorAll('[data-lx]').forEach(b => b.addEventListener('click', () => setLv(lv.filter((x, i) => i !== +b.dataset.lx))));
  $('#pdLvAdd')?.addEventListener('click', () => setLv([...lv, { k: [PD_BZF, ...PD_KEYS].find(k => !used.has(k)), d: 1 }]));
  $('#pdLvNo')?.addEventListener('click', () => setLv([]));
  $('#pdCmpClear')?.addEventListener('click', () => { pdPut('hz.pldb.cmp', []); route(true); });
}

/* ---------- Spieler: View planet_players (P1); Galaxien aus den geladenen Planeten ---------- */
async function pdSpieler(d, nav) {
  const gal = new Map();
  for (const p of d.planets) if (p.owner && p.present) (gal.get(p.owner) || gal.set(p.owner, new Set()).get(p.owner)).add(p.galaxy);
  const rows = await Cloud.q('planet_players', { account_id: `eq.${S.acc}`, order: 'planets.desc,owner', limit: 2000 }).catch(() => null);
  const me = account()?.player || '';
  const list = (rows || []).map(x => ({ name: x.owner, n: x.planets, gal: gal.get(x.owner) || new Set(), first: x.first_seen, last: x.last_seen,
    ally: x.alliance, status: x.status }));
  $('#view').innerHTML = `${nav}<div class="card"><h2>Spieler <span class="muted small">${list.length} in den erfassten Systemen</span></h2>
    ${rows === null ? '<p class="warn small">Spielerliste nicht lesbar (View planet_players).</p>' : ''}
    ${list.length ? `<table class="wide small"><tr><th>Spieler</th><th>Allianz</th><th>Status</th><th class="num">Planeten</th><th>Galaxien</th><th>erstmals</th><th>zuletzt</th><th></th></tr>
      ${list.map(x => `<tr${x.name === me ? ' class="own"' : x.n ? '' : ' class="muted"'}><td><b>${esc(x.name)}</b></td><td>${esc(x.ally)}</td><td>${esc(PL_STATUS[x.status] || x.status)}</td><td class="num">${x.n}</td>
        <td>${[...x.gal].sort((a, b) => a - b).join(', ')}</td><td class="nowrap">${esc(dt(x.first))}</td><td class="nowrap">${esc(dt(x.last))}</td>
        <td class="nowrap"><button class="link" data-pl="${esc(x.name)}">Planeten</button> · <button class="link" data-vl="${esc(x.name)}">Verlauf</button></td></tr>`).join('')}</table>`
      : rows === null ? '' : '<p class="muted">Noch keine Planeten mit Besitzer erfasst.</p>'}
    <p class="small muted">Allianz und Status vom zuletzt gesehenen Planeten des Spielers; Planeten = heute belegte Bahnen (grau: zurzeit keine).</p></div>`;
  $('#view').querySelectorAll('[data-pl]').forEach(b => b.addEventListener('click', () => {
    pdPut('hz.pldb.f', { ...pdF(), q: b.dataset.pl, occ: '' }); location.hash = '#/planeten';
  }));
  $('#view').querySelectorAll('[data-vl]').forEach(b => b.addEventListener('click', () => {
    pdPut('hz.pldb.vf', { ...pdGet('hz.pldb.vf', {}), q: b.dataset.vl }); location.hash = '#/planeten/verlauf';
  }));
}

/* ---------- Verlauf über alle Systeme (planet_changes, neueste zuerst, höchstens 300) ---------- */
async function pdVerlauf(d, nav) {
  const f = { field: '', g: '', s: '', days: '30', q: '', ...pdGet('hz.pldb.vf', {}) };
  const p = { account_id: `eq.${S.acc}`, order: 't.desc,id.desc', limit: 300 };
  if (f.field) p.field = `eq.${f.field}`;
  if (f.g) p.galaxy = `eq.${+f.g}`;
  if (f.s) p.system = `eq.${+f.s}`;
  if (+f.days) p.t = `gte.${new Date(Date.now() - f.days * 864e5).toISOString()}`;
  const q = f.q.replace(/[,.:()*"\\]/g, ' ').trim().replace(/\s+/g, ' ');   // Sonderzeichen der PostgREST-Logik (or=…) entfernen
  if (q) p.or = `(old.ilike.*${q}*,new.ilike.*${q}*,note.ilike.*${q}*)`;
  const rows = await Cloud.q('planet_changes', p);
  const opt = (v, t, cur) => `<option value="${esc(v)}"${String(v) === String(cur) ? ' selected' : ''}>${esc(t)}</option>`;
  $('#view').innerHTML = `${nav}<div class="card"><form id="pdVf" class="pdf">
      <label>Art<select name="field">${opt('', 'alle', f.field)}${Object.entries(PL_FIELD).map(([k, t]) => opt(k, t, f.field)).join('')}</select></label>
      <label>Galaxie<input name="g" type="number" min="1" max="99" value="${esc(f.g)}" class="pdn"></label>
      <label>System<input name="s" type="number" min="1" max="9999" value="${esc(f.s)}" class="pdn"></label>
      <label>Zeitraum<select name="days">${opt('1', '24 h', f.days)}${opt('7', '7 Tage', f.days)}${opt('30', '30 Tage', f.days)}${opt('0', 'alles', f.days)}</select></label>
      <label>Text<input name="q" value="${esc(f.q)}" placeholder="Spieler, Allianz, Name …"></label></form></div>
    <div class="card"><h2>Verlauf <span class="muted small">${rows.length}${rows.length >= 300 ? '+ (neueste 300)' : ''} Änderungen</span></h2>
    ${rows.length ? `<table class="wide small"><tr><th>Zeit</th><th>Koord.</th><th>Planet</th><th>Was</th><th>Änderung</th><th>Quelle</th></tr>
      ${rows.map(c => { const k = pdKey(c), pl = d.byKey.get(k); return `<tr><td class="nowrap muted">${esc(dt(c.t))}</td><td class="nowrap"><a href="#/planeten/p/${k}">${k}</a></td>
        <td>${esc(pl?.name || '')}${pl?.type ? ` <span class="ptype t-${esc(pl.type)}">${esc(pl.type)}</span>` : ''}</td><td>${esc(PL_FIELD[c.field] || c.field)}</td>
        <td class="wrapall">${plChgText(c)}</td><td class="muted">${esc(c.source)}</td></tr>`; }).join('')}</table>`
      : '<p class="muted">Keine Änderungen im gewählten Zeitraum.</p>'}</div>`;
  const form = $('#pdVf');
  const save = () => {
    const n = {};
    for (const el of form.elements) if (el.name) n[el.name] = el.value;
    pdPut('hz.pldb.vf', n); route(true);
  };
  form.addEventListener('change', save);
  form.addEventListener('submit', e => { e.preventDefault(); save(); });
}
