/* Motore di calcolo del riordino.
   Funzioni pure, senza interfaccia: le usano l'app, i test e il backtest.
   Convenzioni: i giorni sono indici interi (0 = primo giorno di storico);
   "asOf" è il primo giorno NON ancora noto (si usano solo i giorni < asOf). */

export const DEFAULTS = {
  serviceLevel: 0.95,   // livello di servizio
  reviewDays: 7,        // giorni tra un ordine e il successivo allo stesso fornitore
  newDays: 84,          // meno di 12 settimane di vendite = articolo nuovo
  obsoleteDays: 180,    // nessuna vendita da 6 mesi = fermo / possibile obsoleto
  levelDays: 91,        // finestra per il livello attuale della domanda (13 settimane)
};

/* ---------- statistica ---------- */

// Inversa della normale standard (algoritmo di Acklam, errore < 1.2e-9).
export function zScore(p) {
  if (!(p > 0 && p < 1)) throw new RangeError('livello di servizio fuori da (0,1)');
  const a = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716, 2.506628277459239];
  const b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572];
  const c = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
  const pl = 0.02425;
  if (p < pl) { const q = Math.sqrt(-2 * Math.log(p)); return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); }
  if (p > 1 - pl) { const q = Math.sqrt(-2 * Math.log(1 - p)); return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); }
  const q = p - 0.5, r = q * q;
  return (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
}
export const mean = (xs) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0);
export function stdev(xs) {
  if (xs.length < 2) return 0;
  const m = mean(xs);
  return Math.sqrt(xs.reduce((s, x) => s + (x - m) ** 2, 0) / (xs.length - 1));
}
export function quantile(xs, p) {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b), pos = (s.length - 1) * p, lo = Math.floor(pos);
  return s[lo] + (s[Math.min(lo + 1, s.length - 1)] - s[lo]) * (pos - lo);
}

/* ---------- formule di base (testate una per una) ---------- */

// Scorta di sicurezza: SS = z × σ_giornaliera × √(lead time)
export const safetyStock = (z, sigmaDay, leadTime) => Math.max(0, z * sigmaDay * Math.sqrt(leadTime));
// Punto di riordino: ROP = domanda prevista nel lead time + SS
export const reorderPoint = (demandLT, ss) => demandLT + ss;
// Quantità suggerita: porta la posizione (giacenza + in arrivo) alla scorta obiettivo,
// arrotondata per eccesso al multiplo della confezione e almeno al lotto minimo.
export function suggestedQty({ target, stock, onOrder, rop, mult = 1, minLot = 0 }) {
  const position = stock + onOrder;
  if (position > rop) return 0;
  const raw = target - position;
  if (raw <= 0) return 0;
  const m = mult > 0 ? mult : 1;
  return Math.max(minLot, Math.ceil(raw / m - 1e-9) * m);
}
// Giorni di copertura: quanti giorni dura la giacenza al ritmo previsto (giorno per giorno).
export function coverageDays(stock, forecastAt, maxDays = 730) {
  if (stock <= 0) return 0;
  let left = stock;
  for (let t = 0; t < maxDays; t++) {
    const f = forecastAt(t);
    if (f >= left) return t + left / f;
    left -= f;
  }
  return Infinity;
}

/* ---------- calendario ---------- */

// Prepara mese (0-11) e giorno della settimana (0 = lunedì) per ogni indice di giorno, futuro compreso.
export function makeCalendar(startISO, nDays) {
  const start = new Date(startISO + 'T12:00:00Z');
  const month = new Uint8Array(nDays), dow = new Uint8Array(nDays), year = new Uint16Array(nDays);
  for (let i = 0; i < nDays; i++) {
    const d = new Date(start.getTime() + i * 86400000);
    month[i] = d.getUTCMonth(); dow[i] = (d.getUTCDay() + 6) % 7; year[i] = d.getUTCFullYear();
  }
  return { start, month, dow, year, date: (i) => new Date(start.getTime() + i * 86400000) };
}

/* ---------- analisi di un articolo ---------- */

export function seasonalIndex(sales, from, to, cal) {
  const sum = new Array(12).fill(0), days = new Array(12).fill(0);
  const y0 = cal.year[0], perYear = new Uint16Array(12 * 16);   // giorni per (mese, anno)
  for (let t = from; t < to; t++) {
    const m = cal.month[t];
    sum[m] += sales[t]; days[m]++;
    perYear[m * 16 + Math.min(15, cal.year[t] - y0)]++;
  }
  const yearsSeen = Array.from({ length: 12 }, (_, m) => ({ values: () => perYear.slice(m * 16, m * 16 + 16) }));
  const total = sum.reduce((a, b) => a + b, 0), totDays = days.reduce((a, b) => a + b, 0);
  if (!total) return null;
  const overall = total / totDays;
  // indice grezzo attenuato verso 1 in base a quanti anni coprono quel mese (meno anni = meno fiducia)
  const idx = sum.map((s, m) => {
    if (!days[m]) return 1;
    const n = [...yearsSeen[m].values()].filter((c) => c >= 20).length;   // anni in cui quel mese è coperto
    return 1 + (s / days[m] / overall - 1) * (n / (n + 1));
  });
  const k = mean(idx);
  return idx.map((x) => Math.max(0.2, x / k));
}

function weekdayIndex(sales, from, to, cal) {
  const sum = new Array(7).fill(0), n = new Array(7).fill(0);
  for (let t = from; t < to; t++) { sum[cal.dow[t]] += sales[t]; n[cal.dow[t]]++; }
  const avg = sum.map((s, i) => (n[i] ? s / n[i] : 0)), m = mean(avg);
  return m > 0 ? avg.map((a) => a / m) : new Array(7).fill(1);
}

// Croston-SBA sulle settimane: domanda media settimanale per articoli a domanda irregolare.
function crostonSBA(weekly, alpha = 0.1) {
  let z = null, p = null, q = 1;
  for (const y of weekly) {
    if (y > 0) {
      if (z === null) { z = y; p = q; } else { z += alpha * (y - z); p += alpha * (q - p); }
      q = 1;
    } else q++;
  }
  if (z === null) return 0;
  return (1 - alpha / 2) * z / p;
}

/**
 * Analizza un articolo con i dati noti fino al giorno asOf (escluso).
 * opt: { cal, stock, onOrder, arrivals:[{day, qty}], leadTime, serviceLevel, reviewDays,
 *        mult, minLot, newDays, obsoleteDays, levelDays, catSeason }
 */
export function analyze(sales, asOf, opt) {
  const o = { ...DEFAULTS, ...opt };
  const { cal } = o;
  const LT = Math.max(1, Math.round(o.leadTime)), R = Math.max(1, Math.round(o.reviewDays));
  const z = zScore(o.serviceLevel);
  let first = -1, last = -1;
  for (let t = 0; t < asOf; t++) if (sales[t] > 0) { if (first < 0) first = t; last = t; }
  const res = { asOf, leadTime: LT, reviewDays: R, z, serviceLevel: o.serviceLevel, stock: o.stock, onOrder: o.onOrder, first, last };

  // statistiche descrittive sull'ultimo anno (o sul periodo disponibile)
  const from365 = Math.max(first < 0 ? asOf : first, asOf - 365);
  const span = Math.max(1, asOf - from365);
  let tot365 = 0;
  for (let t = from365; t < asOf; t++) tot365 += sales[t];
  const weeksRaw = [];
  for (let e = asOf; e - 7 >= from365; e -= 7) { let s = 0; for (let t = e - 7; t < e; t++) s += sales[t]; weeksRaw.unshift(s); }
  res.avgDay = tot365 / span; res.avgWeek = res.avgDay * 7; res.avgMonth = res.avgDay * 30.44;
  res.sdWeek = stdev(weeksRaw);
  res.cv = res.avgWeek > 0 ? res.sdWeek / res.avgWeek : 0;
  const nz = weeksRaw.filter((x) => x > 0).length;
  res.adi = nz ? weeksRaw.length / nz : Infinity;              // intervallo medio tra settimane con vendite
  if (asOf >= 730 && first >= 0 && first <= asOf - 730) {
    let prev = 0; for (let t = asOf - 730; t < asOf - 365; t++) prev += sales[t];
    res.trend = prev > 0 ? tot365 / prev - 1 : null;            // variazione sull'anno precedente
  } else res.trend = null;

  // tipo di articolo
  const age = first < 0 ? 0 : asOf - first, idle = last < 0 ? Infinity : asOf - 1 - last;
  if (first < 0 || idle > o.obsoleteDays) res.kind = 'fermo';
  else if (age < o.newDays) res.kind = 'nuovo';
  else if (res.adi > 1.32) res.kind = 'irregolare';
  else res.kind = 'regolare';
  res.idleDays = idle;

  // profili di stagionalità e giorno della settimana
  let season = new Array(12).fill(1), dow = new Array(7).fill(1);
  if (res.kind === 'regolare' && age >= 365) season = seasonalIndex(sales, first, asOf, o.cal) || season;
  else if ((res.kind === 'nuovo' || res.kind === 'regolare') && o.catSeason) season = o.catSeason;
  if (res.kind !== 'fermo' && res.kind !== 'irregolare' && age >= 56) dow = weekdayIndex(sales, Math.max(first, asOf - 365), asOf, cal);
  res.season = season; res.dow = dow;
  res.seasonal = res.kind === 'regolare' && age >= 365;

  // livello attuale della domanda (destagionalizzato) e variabilità
  let level = 0, sigmaDay = 0;
  if (res.kind === 'fermo') {
    level = 0;
  } else if (res.kind === 'irregolare') {
    const weekly = [];
    for (let e = asOf; e - 7 >= first; e -= 7) { let s = 0; for (let t = e - 7; t < e; t++) s += sales[t]; weekly.unshift(s); }
    level = crostonSBA(weekly) / 7;
    season = res.season = new Array(12).fill(1); dow = res.dow = new Array(7).fill(1);
  } else {
    const win = Math.min(o.levelDays, Math.max(1, age));
    // media delle vendite "pulite" da stagione e giorno della settimana; i giorni in cui
    // normalmente non si vende (es. domenica) non entrano nella media
    let s = 0, w = 0;
    for (let t = asOf - win; t < asOf; t++) {
      const f = season[cal.month[t]] * dow[cal.dow[t]];
      if (dow[cal.dow[t]] > 0.05) { s += sales[t] / f; w++; }
    }
    level = s / Math.max(1, w);
    // σ giornaliera: dalle settimane destagionalizzate (ultime 52) se ci sono, altrimenti dai giorni
    const ws = [];
    for (let e = asOf; e - 7 >= Math.max(first, asOf - 364); e -= 7) { let x = 0; for (let t = e - 7; t < e; t++) x += sales[t] / season[cal.month[t]]; ws.push(x); }
    if (ws.length >= 8) sigmaDay = stdev(ws) / Math.sqrt(7);
    else { const ds = []; for (let t = Math.max(first, asOf - win); t < asOf; t++) ds.push(sales[t] / season[cal.month[t]]); sigmaDay = stdev(ds); }
  }
  res.level = level; res.sigmaDay = sigmaDay;
  if (asOf + 800 > cal.month.length) throw new RangeError('calendario troppo corto per la previsione');
  const forecastAt = (k) => level * season[cal.month[asOf + k]] * dow[cal.dow[asOf + k]];
  res.forecastAt = forecastAt;
  const demandOver = (h) => { let s = 0; for (let k = 0; k < h; k++) s += forecastAt(k); return s; };
  res.demandLT = demandOver(LT);
  res.dailyForecast = res.demandLT / LT;

  // scorta di sicurezza e punto di riordino
  if (res.kind === 'fermo') {
    res.ss = 0; res.rop = 0; res.target = 0;
  } else if (res.kind === 'irregolare') {
    // domanda a picchi: la scorta viene dal quantile storico della domanda in LT giorni
    const sums = []; let s = 0;
    const from = Math.max(first, asOf - 730);
    for (let t = from; t < asOf; t++) { s += sales[t]; if (t - from >= LT) s -= sales[t - LT]; if (t - from >= LT - 1) sums.push(s); }
    const q = quantile(sums, o.serviceLevel);
    res.ss = Math.max(0, q - res.demandLT);
    res.rop = reorderPoint(res.demandLT, res.ss);
    res.target = res.rop + demandOver(LT + R) - res.demandLT;
  } else {
    res.ss = safetyStock(z, sigmaDay, LT);
    // opzionale: anche i ritardi del fornitore consumano scorta. σ della domanda nel lead time =
    // √(LT·σ_d² + d²·σ_LT²); con σ_LT = 0 si torna esattamente alla formula di base.
    if (o.ltVariability && o.leadTimeSd > 0) {
      const d = res.demandLT / LT;
      res.ssBase = res.ss;
      res.ss = Math.max(0, z * Math.sqrt(LT * sigmaDay ** 2 + d ** 2 * o.leadTimeSd ** 2));
    }
    res.rop = reorderPoint(res.demandLT, res.ss);
    res.target = demandOver(LT + R) + res.ss;
  }

  // posizione, quantità, copertura, urgenza
  const stock = o.stock ?? 0, onOrder = o.onOrder ?? 0;
  res.position = stock + onOrder;
  res.suggested = res.kind === 'fermo' ? 0 : suggestedQty({ target: res.target, stock, onOrder, rop: res.rop, mult: o.mult, minLot: o.minLot });
  res.coverage = coverageDays(stock, forecastAt);
  res.coverageWithOrders = coverageDays(stock + onOrder, forecastAt);
  const arrivingInLT = (o.arrivals || []).filter((a) => a.day < asOf + LT).reduce((s, a) => s + a.qty, 0);
  if (res.kind === 'fermo') res.status = 'fermo';
  else if (level <= 0) res.status = 'verde';
  else if (stock < res.ss || (stock <= 0) || (res.coverage < LT && stock + arrivingInLT < res.demandLT)) res.status = 'rosso';
  else if (res.position <= res.rop) res.status = 'arancio';
  else res.status = 'verde';
  return res;
}

/* ---------- lead time dallo storico ---------- */
// purchases: [codice, nOrdine, giornoOrdine, giornoArrivo, qOrd, qArr, arrivoPrevisto]
export function leadTimeStats(purchases, asOf, lastN = 30) {
  const lts = purchases.filter((p) => p[3] >= 0 && p[3] < asOf).sort((a, b) => a[3] - b[3]).slice(-lastN).map((p) => p[3] - p[2]);
  return { n: lts.length, mean: mean(lts), sd: stdev(lts), samples: lts };
}

/* ---------- giacenza storica ricostruita ---------- */
// Giacenza a fine giornata: si parte da quella attuale e si va all'indietro (giacenza(t-1) = giacenza(t) − arrivi(t) + vendite(t)).
export function reconstructStock(sales, purchases, stockNow, nDays) {
  const rec = new Float64Array(nDays);
  for (const p of purchases) if (p[3] >= 0 && p[3] < nDays) rec[p[3]] += p[5];
  const h = new Float64Array(nDays);
  h[nDays - 1] = stockNow;
  for (let t = nDays - 1; t > 0; t--) h[t - 1] = h[t] - rec[t] + sales[t];
  return { stock: h, receipts: rec };
}

/* ---------- backtest ---------- */
/**
 * Rigioca il periodo [from, to) con il metodo proposto usando solo i dati precedenti a ogni decisione.
 * Confronta con la gestione reale (giacenza storica ricostruita).
 * Domanda simulata = vendite registrate; nei giorni in cui lo storico era a zero si aggiunge la
 * domanda prevista, perché in quei giorni le vendite registrate sottostimano la domanda vera.
 */
export function backtest(sales, purchases, stockNow, opt) {
  const { cal, from, to, nDays, leadTimeSamples, value = 1 } = opt;
  const hist = reconstructStock(sales, purchases, stockNow, nDays).stock;
  let first = -1, last = -1;
  for (let t = 0; t < nDays; t++) if (sales[t] > 0) { if (first < 0) first = t; last = t; }
  const a = Math.max(from, first + 28), b = Math.min(to, last + 1);
  const out = { active: b - a, hist: { stockoutDays: 0, avgStock: 0, lostEst: 0 }, sys: { stockoutDays: 0, avgStock: 0, lost: 0, orders: 0 } };
  if (first < 0 || b - a < 28) { out.skipped = true; return out; }
  // ordini già in viaggio all'inizio del periodo: arrivano come nella realtà
  const pipe = purchases.filter((p) => p[2] < a && (p[3] >= a || p[3] < 0)).map((p) => ({ day: p[3] >= 0 ? p[3] : p[6], qty: p[3] >= 0 ? p[5] : p[4] }));
  let x = Math.max(0, hist[a - 1]), params = null, k = 0;
  const lts = leadTimeSamples.length ? leadTimeSamples : [opt.leadTime || 7];
  const series = [];
  for (let t = a; t < b; t++) {
    for (let i = pipe.length - 1; i >= 0; i--) if (pipe[i].day === t) { x += pipe[i].qty; pipe.splice(i, 1); }
    const onOrder = pipe.reduce((s, p) => s + p.qty, 0);
    // previsione, scorta di sicurezza e punto di riordino si aggiornano ogni settimana;
    // il confronto con il punto di riordino si fa ogni giorno, come farebbe chi usa l'app
    if (!params || (t - a) % 7 === 0) params = analyze(sales, t, { ...opt, stock: x, onOrder, arrivals: pipe });
    const qty = params.kind === 'fermo' ? 0 : suggestedQty({ target: params.target, stock: x, onOrder, rop: params.rop, mult: opt.mult, minLot: opt.minLot });
    if (qty > 0) {
      const lt = lts[k++ % lts.length];
      pipe.push({ day: t + Math.max(1, lt), qty });
      out.sys.orders++;
    }
    let d = sales[t];
    if (hist[t] <= 0 && params) { const est = params.forecastAt(t - params.asOf); out.hist.lostEst += Math.max(0, est - sales[t]); d = Math.max(d, Math.round(est)); }
    const served = Math.min(x, d);
    out.sys.lost += d - served;
    x -= served;
    if (x <= 0) out.sys.stockoutDays++;
    if (hist[t] <= 0) out.hist.stockoutDays++;
    out.sys.avgStock += x; out.hist.avgStock += Math.max(0, hist[t]);
    series.push([t, Math.max(0, hist[t]), x]);
  }
  const n = b - a;
  out.sys.avgStock /= n; out.hist.avgStock /= n;
  out.sys.avgValue = out.sys.avgStock * value; out.hist.avgValue = out.hist.avgStock * value;
  out.series = series;
  return out;
}

/* ---------- decodifica delle vendite compatte ("z12" = 12 giorni a zero) ---------- */
export function decodeSales(str, nDays) {
  const a = new Float64Array(nDays);
  let i = 0;
  for (const tok of str.split(',')) {
    if (tok[0] === 'z') i += +tok.slice(1);
    else a[i++] = +tok;
  }
  return a;
}
