// Live-Zeitplan (Nutzer 24.10.2026): erwartete Start- und Endzeiten der Planschritte nach dem letzten Messstand, gemeinsam für
// Autobuilder (analyse/build_userscripts.js setzt die Datei an der Zeile „// __ZEITPLAN__“ ein), Cockpit und Atlas.
// Je Warteschlange (Heimat-Bau, Forschung, Werft, Bau/Werft je Kolonie) ein eigener Versatz gegen die Planzeit:
//   - laufender Schritt: sein echtes Ende (Restzeit); die Folgeschritte behalten ihren Planabstand dazu und starten nie davor
//   - Startschätzung (Rohstoffe, Schlange; anchors) für einen offenen Schritt: ab dort
//   - sonst die Abweichung dieser Schlange (lags, h; positiv = Verzug), sonst lag für alle
// Ein offener Schritt liegt nie in der Vergangenheit: Er rückt auf „jetzt“ (due = ursprünglich erwarteter Start), die
// übrigen Schritte der Schlange rücken mit. Ohne require; Zeiten in ms, Planzeiten (steps[i][3], [4]) in h ab startTime.
// Live-Lager (ab AB 0.7.77, Nutzer 21.12.2026: „immer nach aktuellem Live-Stand vorausrechnen“; Befund 21.12.: Plan 61 rechnete das
// Kolonie-Lager nach „Account zurücksetzen“ leer, live war es voll → Koloniezentrum 6 laut Zeitplan 01:58 statt direkt nach KZ 5):
// Kolonie-Bauschlangen ('b:<Koordinaten>') mit gemessenem Lager (o.lager) starten frühestens am Ende der Schlange und frühestens,
// wenn Lager + Förderung (bis zur Kapazität) die Kosten decken; die Kosten der Schritte davor in der Schlange gehen ab. Den Zuwachs
// der Förderung durch neue Minen kennt nur der Plan: Ab dem ersten Schritt, der auf Förderung wartet, gilt für die folgenden der
// frühere von Planabstand und Lager-Rechnung (die mit gleichbleibender Förderung höchstens zu spät liegt). Ohne Messung, ohne Kosten,
// ohne Förderung des fehlenden Rohstoffs oder Kosten über der Kapazität: ab diesem Schritt wie bisher (Planzeit, Versatz, Startschätzung).
const Zeitplan = (() => {
    const H = 3600e3;
    const ok3 = v => Array.isArray(v) && v.length >= 3 && [0, 1, 2].every(r => v[r] != null && Number.isFinite(+v[r]));
    // Lager R {t, v, rate (je h), cap} bis t fortschreiben: Förderung bis zur Kapazität, ein volleres Lager bleibt, wie es ist
    function grow(R, t) {
        if (!(t > R.t)) return;
        const h = (t - R.t) / H;
        R.v = R.v.map((v, r) => {
            const g = v + (R.rate?.[r] > 0 ? R.rate[r] * h : 0), c = R.cap?.[r];
            return c > 0 ? Math.max(v, Math.min(c, g)) : g;
        });
        R.t = t;
    }
    // Stunden ab R.t, bis das Lager die Kosten deckt (0 = gedeckt); null = nie oder unbekannt (keine Förderung, Kosten über der Kapazität)
    function waitH(R, cost) {
        let w = 0;
        for (let r = 0; r < 3; r++) {
            const k = +cost[r] || 0, miss = k - R.v[r];
            if (miss <= 0) continue;
            if (!(R.rate?.[r] > 0) || (R.cap?.[r] > 0 && k > R.cap[r])) return null;
            w = Math.max(w, miss / R.rate[r]);
        }
        return w;
    }
    // Lager einer Kolonie für die Schlange q aus o.lager, sonst null
    function stockOf(o, q) {
        if (!o.lager || typeof o.kosten !== 'function' || !q.startsWith('b:')) return null;
        const L = o.lager[q.slice(2)];
        if (!L || !isFinite(L.at) || !ok3(L.stock)) return null;
        return { t: +L.at, v: [0, 1, 2].map(r => Math.max(0, +L.stock[r])), rate: ok3(L.rate) ? L.rate.slice(0, 3).map(Number) : null,
            cap: ok3(L.cap) ? L.cap.slice(0, 3).map(Number) : null, wait: false };
    }
    // Schlange eines Schritts (i ab 0): 'r' Forschung (global), 'b' Heimat-Bau, 's' Werft, 'b:<Koordinaten>' / 's:<…>' auf einer Kolonie
    function queueOf(plan, i) {
        const k = plan.steps[i][0], sp = plan.stepPlanet;
        if (k === 'r') return 'r';
        const c = sp && !Array.isArray(sp) && typeof sp[i + 1] === 'string' ? sp[i + 1] : null;
        return c ? `${k}:${c}` : k;
    }
    /**
     * plan     {startTime, steps, stepPlanet}
     * o.state  i => '0' offen | '1' läuft | '2' fertig (Standard: alle offen)
     * o.ends   {i: Ende in ms} laufender Schritte (Restzeit aus dem Spiel bzw. executions.data.end)
     * o.anchors {Schlange: {i, at}} erwarteter Start eines offenen Schritts (Startschätzung des Autobuilders)
     * o.lags   {Schlange: h} Abweichung je Schlange; o.lag Rückfall für alle (h)
     * o.lands  {Koordinaten: {at (ms), h}} erwartetes Ende der Kolonisierung einer noch nicht bestehenden Kolonie (h = Planzeit der Landung)
     * o.slide  false: nicht auf „jetzt“ rücken (Startpunkte fürs Lebenszeichen, ändern sich nicht mit der Uhr)
     * o.scale  i => Faktor auf die Plandauer von Schritt i (AB 0.7.57: gelernte Bauzeit je Kolonie), fehlt = 1
     * o.lager  {Koordinaten: {at (ms, Zeit der Messung), stock [E, M, T], rate [E, M, T] je h | null, cap [E, M, T] | null}}
     *          gemessenes Lager je Kolonie (AB 0.7.77); o.kosten i => Kosten [E, M, T] von Schritt i | null. Beide nötig, sonst wie bisher.
     * Ergebnis {t: [{q, a, s (nur laufend: Start = Ende − Dauer, höchstens jetzt), e, due, run} | null (fertig)], first: {Schlange: {i, at}} erster offener Schritt je Schlange}
     */
    function forecast(plan, o = {}) {
        const t0 = Date.parse(plan.startTime), now = o.now ?? Date.now(), slide = o.slide !== false;
        const state = o.state || (() => '0'), ends = o.ends || {}, anc = o.anchors || {}, lags = o.lags || {};
        const Q = {}, first = {}, t = plan.steps.map(() => null);
        if (!isFinite(t0)) return { t, first };
        plan.steps.forEach((s, i) => {
            const c = state(i);
            if (c === '2') return;
            const f = o.scale ? +o.scale(i) : 1;
            const q = queueOf(plan, i), ps = t0 + s[3] * H, dur = Math.max(0, (s[4] - s[3]) * H) * (f > 0 ? f : 1);
            let x = Q[q];
            if (!x) {
                // end: Ende des letzten Schritts der Schlange (nur für die Lager-Rechnung; last ist bei offenen Schritten ihr Start)
                x = Q[q] = { sh: (isFinite(lags[q]) ? lags[q] : isFinite(o.lag) ? o.lag : 0) * H, last: -Infinity, end: -Infinity, res: stockOf(o, q) };
                // Kolonie, die es noch nicht gibt (o.lands, ab AB 0.7.39): Schlange ab dem erwarteten Ende der Kolonisierung – früher
                // oder später als geplant –, Planabstand zur Landung (Planzeit h) bleibt; vor dem Ende startet nichts
                const L = o.lands?.[q.slice(q.indexOf(':') + 1)];
                if (q.includes(':') && L && isFinite(L.at)) {
                    if (isFinite(L.h)) x.sh = L.at - (t0 + L.h * H);
                    x.last = L.at;
                }
            }
            if (c === '1') {
                let e = isFinite(ends[i]) ? ends[i] : ps + x.sh + dur;
                if (slide && e < now) e = now;
                x.sh = e - ps - dur; x.last = Math.max(x.last, e);   // die Schlange ist bis zum Ende belegt, auch gegen eine frühere Startschätzung
                x.end = Math.max(x.end, e);
                t[i] = { q, a: null, s: Math.min(e - dur, now - 1), e, due: null, run: true };   // s: Start, hat schon begonnen (vor Überfälligem)
                return;
            }
            // Live-Lager (o.lager): Wartezeit ab dem Ende der Schlange; ohne Rechnung (null) gilt ab hier für die Schlange der Plan
            const R = x.res, cost = R ? o.kosten(i) : null, free = Math.max(x.last, x.end);
            let w = null;
            if (R && ok3(cost)) { if (isFinite(free)) grow(R, free); w = waitH(R, cost); }
            if (w == null) x.res = null;
            let a, due = null;
            if (w != null) {
                // gedeckt: frühestens jetzt bzw. am Ende der Schlange (ein überfälliger Planstart bleibt als due); wartet auf Förderung:
                // der erste solche Schritt nach dem Lager, die folgenden höchstens so spät wie das Lager sagt
                const lo = R.t + w * H;
                a = Math.max(free, w > 0 && !R.wait ? lo : Math.min(ps + x.sh, lo));
                if (w > 0) R.wait = true;
            } else {
                const A = anc[q];
                if (A && A.i === i && isFinite(A.at)) x.sh = A.at - ps;
                a = Math.max(ps + x.sh, x.last);
            }
            if (!first[q]) first[q] = { i, at: Math.round(a) };
            if (slide && a < now) { due = a; a = now; }
            x.sh = a - ps; x.last = a; x.end = Math.max(x.end, a + dur);
            if (w != null) { grow(R, Math.max(a, R.t + w * H)); R.v = R.v.map((v, r) => v - (+cost[r] || 0)); }
            t[i] = { q, a, e: a + dur, due, run: false };
        });
        return { t, first };
    }
    // Abweichung je Schlange aus Starts [{i, t (ms)}]: der zuletzt gestartete Schritt jeder Schlange (h, positiv = Verzug)
    function lagsFrom(plan, starts) {
        const t0 = Date.parse(plan.startTime), last = {}, out = {};
        for (const x of starts || []) {
            const s = plan.steps[x.i];
            if (!s || !isFinite(x.t)) continue;
            const q = queueOf(plan, x.i);
            if (!last[q] || x.t >= last[q].t) last[q] = x;
        }
        for (const [q, x] of Object.entries(last)) out[q] = (x.t - t0) / H - plan.steps[x.i][3];
        return out;
    }
    // Live-Zeit einer Planzeit tau (Faktorwechsel der Heimat) in Schlange q: ausgerichtet am nächsten offenen Schritt dieser Schlange
    // ab tau (gleicher Planabstand), sonst Planzeit + lagH. F = Ergebnis von forecast.
    function atTau(plan, F, tau, q = 'b', lagH = 0) {
        let best = null;
        plan.steps.forEach((s, i) => { const x = F.t[i]; if (x && !x.run && x.q === q && s[3] >= tau && (best == null || s[3] < plan.steps[best][3])) best = i; });
        return best != null ? F.t[best].a - (plan.steps[best][3] - tau) * H : Date.parse(plan.startTime) + (tau + lagH) * H;
    }
    // Sortierschlüssel (Nutzer 24.10.: Listen nach Zeit, bei Gleichstand nach #Nr): offen = erwarteter Start, laufend = Start
    // (Ende − Dauer), fertig = fb (z. B. Startzeit der Ausführung, sonst Planzeit). F = Ergebnis von forecast.
    function sortKey(plan, F, i, fb) {
        const x = F.t[i];
        return !x ? (isFinite(fb) ? fb : Date.parse(plan.startTime) + plan.steps[i][3] * H) : x.run ? x.s : x.a;
    }
    return { queueOf, forecast, lagsFrom, atTau, sortKey };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = Zeitplan;
