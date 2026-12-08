/* Dati dell'app: storico (file JSON), modifiche dell'utente (salvate nel browser),
   calcolo per tutti gli articoli e import da CSV/Excel. */
import * as E from './engine.js';

const KEY = 'gherardi_riordino_v1';
export let D, N, cal, today, todayISO;
const sales = new Map(), purchasesBy = new Map();
export const art = new Map(), sup = new Map();
export let U = loadUser();
let cache = null, catSeason = {};

function loadUser() {
  try { const u = JSON.parse(localStorage.getItem(KEY)); if (u && u.v === 1) return u; } catch { /* storage non disponibile */ }
  return { v: 1, settings: {}, sup: {}, art: {}, stock: {}, orders: [], qty: {}, imports: [], extraSales: {} };
}
export function saveUser() { try { localStorage.setItem(KEY, JSON.stringify(U)); } catch { /* */ } cache = null; }
export function resetUser() { U = { v: 1, settings: {}, sup: {}, art: {}, stock: {}, orders: [], qty: {}, imports: [], extraSales: {} }; saveUser(); }

export async function load() {
  D = await fetch('data/dati.json').then((r) => { if (!r.ok) throw new Error('dati.json: ' + r.status); return r.json(); });
  N = D.meta.days;
  cal = E.makeCalendar(D.meta.start, N + 1000);
  today = cal.date(N); todayISO = today.toISOString().slice(0, 10);
  for (const s of D.suppliers) sup.set(s.id, { ...s, arts: [] });
  for (const a of D.articles) { art.set(a.c, a); sup.get(a.sup).arts.push(a.c); }
  for (const p of D.purchases) { if (!purchasesBy.has(p[0])) purchasesBy.set(p[0], []); purchasesBy.get(p[0]).push(p); }
  for (const a of D.articles) sales.set(a.c, E.decodeSales(D.sales[a.c], N));
  // lead time storico per fornitore
  for (const s of sup.values()) s.ltHist = E.leadTimeStats(s.arts.flatMap((c) => purchasesBy.get(c) || []), N);
  // stagionalità media di categoria (per gli articoli nuovi)
  const byCat = {};
  for (const a of D.articles) {
    const s = sales.get(a.c);
    let first = s.findIndex((x) => x > 0);
    if (first < 0 || first > N - 730) continue;
    const m = s.reduce((x, y) => x + y, 0) / (N - first) || 1;
    const acc = (byCat[a.cat] ||= new Float64Array(N));
    for (let t = 0; t < N; t++) acc[t] += s[t] / m;
  }
  for (const [c, arr] of Object.entries(byCat)) catSeason[c] = E.seasonalIndex(arr, 0, N, cal);
}

export const salesOf = (c) => {
  const base = sales.get(c), extra = U.extraSales[c];
  if (!extra) return base;
  const s = Float64Array.from(base);
  for (const [d, q] of Object.entries(extra)) if (+d < N) s[+d] = Math.max(0, s[+d] + q);
  return s;
};
export const purchasesOf = (c) => purchasesBy.get(c) || [];
export const dateOf = (i) => cal.date(i);

/* ---------- parametri effettivi (impostazioni globali < fornitore < articolo) ---------- */
export const settings = () => ({ serviceLevel: 0.95, reviewDays: 7, obsoleteDays: 180, newDays: 84, ltVariability: false, ...U.settings });
export function paramsFor(c) {
  const a = art.get(c), s = sup.get(a.sup), g = settings(), us = U.sup[a.sup] || {}, ua = U.art[c] || {};
  const ltHist = Math.max(1, Math.ceil(s.ltHist.mean || 7));
  let lt = ltHist, ltSource = `storico fornitore (${s.ltHist.n} consegne, media ${s.ltHist.mean.toLocaleString('it-IT', { maximumFractionDigits: 1 })} gg)`;
  if (us.lt) { lt = us.lt; ltSource = 'impostato sul fornitore'; }
  if (ua.lt) { lt = ua.lt; ltSource = 'impostato sull\'articolo'; }
  return {
    leadTime: lt, ltSource, ltHist,
    serviceLevel: ua.sl || us.sl || g.serviceLevel,
    slSource: ua.sl ? 'articolo' : us.sl ? 'fornitore' : 'generale',
    reviewDays: us.reviewDays || g.reviewDays,
    mult: ua.mult || a.mult, minLot: ua.minLot ?? a.minLot,
    obsoleteDays: g.obsoleteDays, newDays: g.newDays,
    ltVariability: g.ltVariability, leadTimeSd: us.lt || ua.lt ? 0 : s.ltHist.sd,
  };
}

/* ---------- giacenza e ordini aperti ---------- */
export function stockOf(c) { return U.stock[c] ? U.stock[c].qty : D.stock[c]; }
export function openOrders(c) {
  const hist = purchasesOf(c).filter((p) => p[3] < 0).map((p) => ({ id: 'OF' + p[1], qty: p[4], day: p[6], src: 'storico' }));
  const mine = U.orders.filter((o) => o.c === c && !o.done).map((o) => ({ id: o.id, qty: o.qty, day: o.eta, src: 'app' }));
  return [...hist.filter((h) => !(U.closed || []).includes(h.id)), ...mine];
}

/* ---------- calcolo per tutti gli articoli ---------- */
export function compute() {
  if (cache) return cache;
  const rows = [];
  for (const a of D.articles) {
    const p = paramsFor(a.c), open = openOrders(a.c);
    const onOrder = open.reduce((s, o) => s + o.qty, 0);
    const r = E.analyze(salesOf(a.c), N, { cal, ...p, stock: stockOf(a.c), onOrder, arrivals: open.map((o) => ({ day: o.day, qty: o.qty })), catSeason: catSeason[a.cat] });
    const qty = U.qty[a.c] ?? r.suggested;
    rows.push({ a, p, r, open, onOrder, qty, s: sup.get(a.sup) });
  }
  cache = rows;
  return rows;
}
export const rowOf = (c) => compute().find((x) => x.a.c === c);
export function invalidate() { cache = null; }

/* ---------- ordini creati dalla lista "Da ordinare" ---------- */
export function placeOrder(supId, lines) {
  const n = (U.orders.length ? Math.max(...U.orders.map((o) => +o.id.slice(3))) : 5000) + 1;
  for (const l of lines) {
    const p = paramsFor(l.c);
    U.orders.push({ id: 'ORD' + n, c: l.c, qty: l.qty, day: N, eta: N + p.leadTime, sup: supId, at: new Date().toISOString() });
    delete U.qty[l.c];
  }
  saveUser();
  return 'ORD' + n;
}

/* ---------- import ---------- */
const norm = (c) => String(c ?? '').trim().toUpperCase().replace(/\s+/g, ' ');
const codeIndex = () => { const m = new Map(); for (const a of D.articles) m.set(norm(a.c), a.c); return m; };
export function parseNumber(v) {
  if (typeof v === 'number') return v;
  let s = String(v ?? '').trim().replace(/\s/g, '');
  if (!s) return NaN;
  if (/,\d{1,3}$/.test(s) && s.includes('.')) s = s.replace(/\./g, '');   // 1.234,5
  return parseFloat(s.replace(',', '.'));
}
export function parseDate(v) {
  if (v instanceof Date) return v;
  if (typeof v === 'number') return new Date(Math.round((v - 25569) * 86400000)); // data Excel
  const s = String(v ?? '').trim();
  let m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/);
  if (m) return new Date(Date.UTC(m[3].length === 2 ? 2000 + +m[3] : +m[3], m[2] - 1, +m[1], 12));
  m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return new Date(Date.UTC(+m[1], m[2] - 1, +m[3], 12));
  return null;
}
export function parseCSV(text) {
  text = text.replace(/^﻿/, '');
  const first = text.split(/\r?\n/)[0];
  const sep = [';', '\t', ','].sort((x, y) => first.split(y).length - first.split(x).length)[0];
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') q = false; else cell += ch; continue; }
    if (ch === '"') q = true;
    else if (ch === sep) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => String(c).trim()));
}
const COLS = {
  codice: ['codice', 'cod', 'codice articolo', 'articolo', 'cod. articolo', 'cod articolo', 'sku'],
  qty: ['quantita', 'quantità', 'qta', 'q.tà', 'qtà', 'giacenza', 'esistenza', 'qty'],
  data: ['data', 'data documento', 'data doc', 'data movimento', 'data arrivo', 'data prevista'],
};
function headerMap(h) {
  const hn = h.map((x) => String(x).trim().toLowerCase());
  const find = (keys) => hn.findIndex((x) => keys.includes(x));
  return { c: find(COLS.codice), q: find(COLS.qty), d: find(COLS.data) };
}
/**
 * type: giacenze | vendite | ordini | arrivi.  rows: array di array (prima riga = intestazione).
 * Ritorna un riepilogo con righe applicate, avvisi ed errori; applica le modifiche se apply = true.
 */
export function importRows(type, rows, fileName, apply = true) {
  const res = { type, file: fileName, at: new Date().toISOString(), ok: 0, skipped: 0, warnings: [], errors: [] };
  if (rows.length < 2) { res.errors.push('Il file è vuoto o ha solo l\'intestazione.'); return res; }
  const h = headerMap(rows[0]);
  if (h.c < 0) res.errors.push('Manca la colonna del codice articolo (es. "codice").');
  if (h.q < 0) res.errors.push('Manca la colonna della quantità (es. "quantita" o "giacenza").');
  if (type === 'vendite' && h.d < 0) res.errors.push('Per le vendite serve la colonna "data".');
  if (res.errors.length) return res;
  const idx = codeIndex(), unknown = new Set(), changes = [];
  rows.slice(1).forEach((r, i) => {
    const line = i + 2, raw = r[h.c], c = idx.get(norm(raw));
    const q = parseNumber(r[h.q]);
    if (!String(raw ?? '').trim()) { res.skipped++; return; }
    if (!c) { unknown.add(String(raw).trim()); res.skipped++; return; }
    if (!Number.isFinite(q)) { res.warnings.push(`Riga ${line}: quantità non valida (${r[h.q]}), scartata.`); res.skipped++; return; }
    if (norm(raw) !== raw) res.warnings.push(`Riga ${line}: codice "${raw}" normalizzato in "${c}".`);
    if (type === 'giacenze') {
      if (q < 0) { res.warnings.push(`Riga ${line}: giacenza negativa per ${c} (${q}), impostata a 0.`); }
      changes.push(() => { U.stock[c] = { qty: Math.max(0, q), at: todayISO, src: fileName }; });
    } else if (type === 'vendite') {
      const d = parseDate(r[h.d]);
      if (!d) { res.warnings.push(`Riga ${line}: data non valida (${r[h.d]}), scartata.`); res.skipped++; return; }
      const day = Math.round((d - cal.start) / 86400000);
      if (q < 0) res.warnings.push(`Riga ${line}: quantità negativa per ${c}: trattata come reso (rientra in giacenza).`);
      changes.push(() => {
        if (day < N) { const e = (U.extraSales[c] ||= {}); e[day] = (e[day] || 0) + q; }
        U.stock[c] = { qty: Math.max(0, stockOf(c) - q), at: todayISO, src: fileName };
      });
    } else if (type === 'ordini') {
      if (q <= 0) { res.warnings.push(`Riga ${line}: quantità ordinata non positiva per ${c}, scartata.`); res.skipped++; return; }
      const d = h.d >= 0 ? parseDate(r[h.d]) : null;
      const eta = d ? Math.round((d - cal.start) / 86400000) : N + paramsFor(c).leadTime;
      changes.push(() => { const n = 'IMP' + (U.orders.length + 1); U.orders.push({ id: n, c, qty: q, day: N, eta, sup: art.get(c).sup, at: res.at }); });
    } else if (type === 'arrivi') {
      changes.push(() => {
        U.stock[c] = { qty: stockOf(c) + q, at: todayISO, src: fileName };
        let left = q;
        for (const o of U.orders.filter((x) => x.c === c && !x.done)) { if (left <= 0) break; o.done = true; left -= o.qty; }
        const hist = purchasesOf(c).filter((p) => p[3] < 0);
        U.closed ||= [];
        for (const p of hist) { if (left <= 0) break; if (!U.closed.includes('OF' + p[1])) { U.closed.push('OF' + p[1]); left -= p[4]; } }
      });
    }
    res.ok++;
  });
  if (unknown.size) res.warnings.unshift(`${unknown.size} codici non trovati in anagrafica: ${[...unknown].slice(0, 8).join(', ')}${unknown.size > 8 ? '…' : ''}`);
  if (apply && !res.errors.length) {
    changes.forEach((f) => f());
    U.imports.unshift({ ...res, warnings: res.warnings.slice(0, 20) });
    U.imports = U.imports.slice(0, 20);
    saveUser();
  }
  return res;
}
