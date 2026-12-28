'use strict';
/* Horizon Atlas – Datenstand (28.12.2026, doku/stand/atlas-aktualitaet.md Paket 3/4): Zeile unter den Reitern mit dem Alter der Daten, auf
   denen die Seite beruht, und Karte „Datenstand“ unter Verbrauch. Quelle rpc/datenalter (Migration 20261228150002): Alter des INHALTS
   je Quelle und Grenze; dieselbe Funktion meldet stündlich Veraltetes als Ereignis. Dazu der Kreislauf aus dem Lebenszeichen des
   Autobuilders (S.kreis): Solange er zurücksetzt, sagen Stufen und Rohstoffe des Live-Stands nichts. Nur lesend; fehlt die Funktion
   oder die Verbindung, bleibt die Zeile leer. */

// Quellen je Reiter (Schlüssel aus private.datenalter_zeilen)
const DS_TAB = { imperium: ['live', 'eigen'], statistik: ['live', 'highscore', 'stan'], galaxie: ['eigen', 'system', 'zeitung'], planeten: ['eigen', 'system'],
  plaene: ['live'], werft: ['live'], einheiten: ['live'], kampf: ['live'], wissen: ['live', 'stan'], ascension: ['ascension'], verbrauch: ['verbrauch', 'actions'] };
// Reiter, deren Zahlen im Kreislauf vom letzten Reset abhängen
const DS_KREIS = ['imperium', 'einheiten', 'kampf', 'wissen'];

async function dsLoad() {
  const now = Date.now(), alt = S.ds?.acc === S.acc ? S.ds : null;
  if (alt && now - alt.at < 60e3) return alt;
  const [rows, hb] = await Promise.all([
    alt?.rows && now - alt.rowsAt < 5 * 60e3 ? null : Cloud.rpc('datenalter', { p_account: S.acc }).catch(() => null),
    Cloud.q('heartbeats', { account_id: `eq.${S.acc}`, script: 'eq.autobuilder', order: 'at.desc', limit: 1, select: 'at,st:state->>status,lauf:state->running' }).catch(() => []),
  ]);
  const h = hb?.[0], m = h?.lauf === true && now - Date.parse(h.at) < 10 * 60e3 && /^Kreislauf: Aufstieg (\d+)(?:, AP-Summe ([\d.,]+))?/.exec(h.st || '');
  S.kreis = m ? { n: +m[1], ap: m[2] ? parseFloat(m[2].replace(/\.(?=\d{3})/g, '').replace(',', '.')) : null, at: h.at } : null;
  S.ds = { acc: S.acc, at: now, rows: rows || alt?.rows || null, rowsAt: rows ? now : alt?.rowsAt || 0 };
  return S.ds;
}
const dsRow = k => S.ds?.rows?.find(r => r.key === k) || null;

// Zeile unter den Reitern (#dsbar): neu bei jedem Seitenaufbau
function dsBar(tab) {
  const el = $('#dsbar');
  if (!el) return;
  // Warnfarbe nur, wo man etwas tun kann oder die Seite falsch wäre; „eigenes System“ ist ohne Sternwarte immer alt
  const w = r => r.alt && (r.melden || r.key === 'ascension');
  const teile = (DS_TAB[tab] || []).map(dsRow).filter(Boolean).map(r => `<span class="${w(r) ? 'warn' : ''}" title="${esc(r.hinweis)}${r.grenze_h ? ` · erlaubt ${esc(fmt(r.grenze_h, 0))} h` : ''}">${w(r) ? '⚠ ' : ''}${esc(r.label)}: ${
    r.stand ? esc(ago(r.stand)) : 'nie'}${r.key === 'ascension' && r.alt ? ' (überholt)' : ''}</span>`);
  if (S.kreis && DS_KREIS.includes(tab)) teile.unshift(`<span class="warn" title="Stufen, Rohstoffe und Forschung im Live-Stand gelten nur für den Augenblick der Erfassung">Kreislauf läuft (Aufstieg ${esc(fmt(S.kreis.n))}): Stufen und Rohstoffe ändern sich ständig</span>`);
  el.innerHTML = teile.join(' · ');
  el.hidden = !teile.length;
}

// Zwischenspeicher ohne eigenes Ablaufdatum alle 10 min leeren (Heimat, Kompendium-Texte; der Live-Stand im Kompendium)
function dsFrisch(tab) {
  if (Date.now() - (dsFrisch.at || 0) < 10 * 60e3) return;
  dsFrisch.at = Date.now();
  S.home = null; S.pwHome = null; S.kTexts = null;
  if (tab === 'wissen') S.snap = null;
}

// Karte „Datenstand“ (Verbrauch): alle Quellen
function dsCard() {
  const rows = S.ds?.rows;
  if (!rows) return '<div class="card"><h2>Datenstand</h2><p class="small muted">Noch keine Angaben zum Alter der Daten.</p></div>';
  return `<div class="card"><h2>Datenstand <span class="muted small">Alter des Inhalts je Quelle</span></h2><table class="small"><tr><th>Quelle</th><th>Stand</th><th class="num">erlaubt</th><th></th></tr>${rows.map(r =>
    `<tr><td>${esc(r.label)}</td><td class="nowrap">${r.stand ? `${esc(dt(r.stand))} <span class="muted">(${esc(ago(r.stand))})</span>` : 'nie'}</td><td class="num">${r.grenze_h ? (r.grenze_h >= 72 ? `${esc(fmt(r.grenze_h / 24, 0))} Tage` : `${esc(fmt(r.grenze_h, 0))} h`) : '–'}</td>
     <td>${r.alt ? (r.melden || r.key === 'ascension' ? `<span class="tag warn">${r.key === 'ascension' ? 'überholt' : 'veraltet'}</span> ` : '<span class="tag">alt</span> ') : ''}<span class="muted">${esc(r.hinweis)}</span></td></tr>`).join('')}</table>
    <p class="small muted">Geprüft wird stündlich; Veraltetes erscheint einmal unter Ereignisse.</p></div>`;
}

// Ascension: Karte „Kreislauf“ aus den 15-min-Meldungen des Autobuilders („Kreislauf: 58 Aufstiege in 15 min (16 s …), Aufstieg 240, AP-Summe …“)
async function dsKreisCard() {
  const ev = await Cloud.q('events', { account_id: `eq.${S.acc}`, kind: 'eq.aufstieg', text: 'like.Kreislauf:*AP-Summe*', order: 't.desc', limit: 100, select: 't,text' }).catch(() => []);
  const p = ev.map(e => { const m = /\((\d+) s und ([\d.,]+) Seiten.*Aufstieg (\d+), AP-Summe ([\d.]+)/.exec(e.text || ''); return m && { t: Date.parse(e.t), s: +m[1], n: +m[3], ap: +m[4] }; }).filter(Boolean);
  if (!p.length) return '';
  const jetzt = p[0], tag = p.filter(x => jetzt.t - x.t <= 24 * 3600e3 && x.ap <= jetzt.ap).pop(), h = (jetzt.t - tag.t) / 3600e3;
  const k = (l, v, sub) => `<div class="ascK"><span class="muted small">${esc(l)}</span><b>${v}</b>${sub ? `<span class="small muted">${esc(sub)}</span>` : ''}</div>`;
  const ap = S.kreis?.ap ?? jetzt.ap, n = S.kreis?.n ?? jetzt.n;
  return `<div class="card"><h2>Kreislauf <span class="muted small">${S.kreis ? 'läuft' : 'läuft gerade nicht'} · letzte Meldung ${esc(ago(new Date(jetzt.t).toISOString()))}</span></h2>
    <div class="ascKs">${k('AP-Summe', esc(fmt(ap, 0)))}${k('Aufstiege seit dem Start', esc(fmt(n)))}${k('Tempo', `${esc(fmt(jetzt.s))} s`, 'je Aufstieg')}${h >= 0.4 ? k('AP je Stunde', esc(fmt((jetzt.ap - tag.ap) / h, 0)), `Schnitt über ${fmt(h, 1)} h`) : ''}</div></div>
    ${dsRow('ascension')?.alt ? '<div class="card warn"><p class="small"><b>Der Zeitplan darunter ist überholt:</b> Er wurde vor dem aktiven Plan gerechnet und kennt den Kreislauf nicht.</p></div>' : ''}`;
}
