import * as E from './engine.js';
import * as M from './data.js';

/* ---------- utilità ---------- */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nf = (n, d = 0) => (Number.isFinite(n) ? new Intl.NumberFormat('it-IT', { maximumFractionDigits: d, minimumFractionDigits: 0 }).format(n) : '—');
const eur = (n) => new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR', maximumFractionDigits: n >= 1000 ? 0 : 2 }).format(n || 0);
const fmtD = (d) => d.toLocaleDateString('it-IT', { day: '2-digit', month: '2-digit', year: 'numeric' });
const days = (n) => (n === Infinity ? 'oltre 2 anni' : `${nf(n, n < 10 ? 1 : 0)} gg`);
const IMG = 'https://ordini.gherardi.so/files/img_art/';
const ST = { rosso: ['🔴', 'Rischio rottura'], arancio: ['🟠', 'Da ordinare ora'], verde: ['🟢', 'Ok'], fermo: ['⚪', 'Fermo'] };
const KIND = { regolare: 'Regolare', irregolare: 'Domanda irregolare', nuovo: 'Nuovo, poco storico', fermo: 'Fermo / possibile obsoleto' };
const badge = (s) => `<span class="st st-${s}">${ST[s][0]} ${ST[s][1]}</span>`;
const kindTag = (k) => (k === 'regolare' ? '' : `<span class="kind k-${k}">${KIND[k]}</span>`);
const thumb = (a) => `<span class="th"><img src="${IMG + encodeURIComponent(a.img)}" alt="" loading="lazy" onerror="this.remove()"></span>`;
let charts = [];
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 2600); }
const tick = () => new Promise((r) => { const ch = new MessageChannel(); ch.port1.onmessage = () => r(); ch.port2.postMessage(0); });
function loadScript(src) { return new Promise((ok, ko) => { if ([...document.scripts].some((s) => s.src === src)) return ok(); const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => ko(new Error('Libreria non caricata: ' + src)); document.head.appendChild(s); }); }
const loadChart = () => loadScript('https://cdnjs.cloudflare.com/ajax/libs/Chart.js/4.4.1/chart.umd.min.js').then(() => window.Chart);
const loadXLSX = () => loadScript('https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js').then(() => window.XLSX);

/* ---------- avvio e navigazione ---------- */
async function boot() {
  await M.load();
  $('#asof').innerHTML = `Dati al <b>${fmtD(M.dateOf(M.N - 1))}</b><br>Oggi (demo): ${fmtD(M.today)}`;
  window.addEventListener('hashchange', route);
  document.addEventListener('click', onClick);
  document.addEventListener('change', onChange);
  document.addEventListener('input', onInput);
  route();
}
function parts() { const [p, q] = location.hash.replace(/^#\/?/, '').split('?'); return { path: p.split('/').map(decodeURIComponent), q: new URLSearchParams(q || '') }; }
function route() {
  charts.forEach((c) => c.destroy()); charts = [];
  const { path, q } = parts(), r = path[0] || '';
  $$('#nav a[data-r]').forEach((a) => a.classList.toggle('on', a.dataset.r === r || (r === 'articolo' && a.dataset.r === 'articoli')));
  const n = M.compute().filter((x) => x.qty > 0).length;
  $('#navCount').textContent = n || '';
  const views = { '': dashboard, ordinare, articoli, articolo: () => scheda(path[1]), giacenze, fornitori, backtest, calcoli };
  (views[r] || dashboard)(q);
  window.scrollTo(0, 0);
}
const view = (html) => { $('#main').innerHTML = html; };
const rerender = () => { M.invalidate(); const y = window.scrollY; route(); window.scrollTo(0, y); };

/* ---------- dashboard ---------- */
function dashboard() {
  const rows = M.compute();
  const by = (s) => rows.filter((x) => x.r.status === s);
  const red = by('rosso').sort((a, b) => a.r.coverage - b.r.coverage), orange = by('arancio').sort((a, b) => a.r.coverage - b.r.coverage);
  const toOrder = rows.filter((x) => x.qty > 0), supN = new Set(toOrder.map((x) => x.a.sup)).size;
  const val = toOrder.reduce((s, x) => s + x.qty * x.a.value, 0);
  const stockVal = rows.reduce((s, x) => s + M.stockOf(x.a.c) * x.a.value, 0);
  const fermi = by('fermo'), fermiVal = fermi.reduce((s, x) => s + M.stockOf(x.a.c) * x.a.value, 0);
  const irr = rows.filter((x) => x.r.kind === 'irregolare').length, nuovi = rows.filter((x) => x.r.kind === 'nuovo').length;
  const table = (list) => list.length ? `<div class="tw"><table class="t click"><thead><tr><th>Articolo</th><th>Fornitore</th><th class="r">Giacenza</th><th class="r">In arrivo</th><th class="r">Copertura</th><th class="r">Lead time</th><th class="r">Da ordinare</th></tr></thead><tbody>
    ${list.map((x) => `<tr data-go="#/articolo/${encodeURIComponent(x.a.c)}"><td><div class="art">${thumb(x.a)}<div><b>${esc(x.a.n)}</b><small>${esc(x.a.c)} ${kindTag(x.r.kind)}</small></div></div></td><td>${esc(x.s.name)}</td>
      <td class="r">${nf(M.stockOf(x.a.c))} ${esc(x.a.unit)}</td><td class="r">${x.onOrder ? nf(x.onOrder) : '—'}</td>
      <td class="r ${x.r.coverage < x.p.leadTime ? 'bad' : ''}">${days(x.r.coverage)}</td><td class="r">${x.p.leadTime} gg</td><td class="r"><b>${x.qty ? nf(x.qty) + ' ' + esc(x.a.unit) : '—'}</b></td></tr>`).join('')}
    </tbody></table></div>` : '<p class="empty">Nessun articolo.</p>';
  view(`
    <header class="ph"><div><h1>Dashboard</h1><p>Situazione al ${fmtD(M.today)} · ${rows.length} articoli · livello di servizio ${nf(M.settings().serviceLevel * 100, 1)}%</p></div>
      <a class="btn primary" href="#/ordinare">🛒 Vai alla lista da ordinare (${toOrder.length})</a></header>
    <section class="kpis">
      <a class="kpi red" href="#/articoli?stato=rosso"><span>🔴 Rischio rottura</span><b>${red.length}</b><small>sotto la scorta di sicurezza o senza copertura fino al prossimo arrivo</small></a>
      <a class="kpi orange" href="#/articoli?stato=arancio"><span>🟠 Da ordinare ora</span><b>${orange.length}</b><small>sotto il punto di riordino</small></a>
      <a class="kpi green" href="#/articoli?stato=verde"><span>🟢 Ok</span><b>${by('verde').length}</b><small>giacenza sufficiente</small></a>
      <div class="kpi"><span>🛒 Ordine suggerito</span><b>${eur(val)}</b><small>${toOrder.length} righe · ${supN} fornitori · a prezzo di listino</small></div>
    </section>
    <section class="card"><h2>🔴 Rischio rottura <small>ordinati dal più urgente</small></h2>${table(red)}</section>
    <section class="card"><h2>🟠 Sotto il punto di riordino: da ordinare ora</h2>${table(orange)}</section>
    <section class="grid3">
      <a class="card mini" href="#/articoli?tipo=irregolare"><h3>📈 Domanda irregolare</h3><b>${irr}</b><p>Vendite rare o a picchi: la scorta è calcolata sui picchi storici, non sulla media.</p></a>
      <a class="card mini" href="#/articoli?tipo=nuovo"><h3>🆕 Articoli nuovi</h3><b>${nuovi}</b><p>Meno di 12 settimane di vendite: previsione incerta, da controllare a mano.</p></a>
      <a class="card mini" href="#/articoli?stato=fermo"><h3>⚪ Fermi da oltre 6 mesi</h3><b>${fermi.length}</b><p>Possibili obsoleti: ${eur(fermiVal)} di merce ferma. Non vengono riordinati.</p></a>
    </section>
    <p class="foot-note">Valore del magazzino a prezzo di listino: <b>${eur(stockVal)}</b>.</p>`);
}

/* ---------- da ordinare ---------- */
function ordinare(q) {
  const rows = M.compute().filter((x) => x.qty > 0 || x.r.suggested > 0);
  const groups = {};
  for (const x of rows) (groups[x.a.sup] ||= []).push(x);
  const supIds = Object.keys(groups).sort((a, b) => groups[b].filter((x) => x.r.status === 'rosso').length - groups[a].filter((x) => x.r.status === 'rosso').length || a.localeCompare(b));
  const only = q.get('f');
  const total = rows.reduce((s, x) => s + x.qty * x.a.value, 0);
  const placed = M.U.orders.filter((o) => !o.done);
  view(`
    <header class="ph"><div><h1>Da ordinare</h1><p>Quantità suggerite per fornitore. Puoi modificarle prima di esportare. Totale ${eur(total)} a prezzo di listino.</p></div>
      <div class="btns no-print"><button class="btn" data-a="xls-all">⬇️ Excel (tutti)</button><button class="btn" data-a="print">🖨️ Stampa / PDF</button></div></header>
    ${supIds.length ? '' : '<section class="card"><p class="empty">Niente da ordinare: tutti gli articoli sono sopra il punto di riordino. 🎉</p></section>'}
    ${supIds.filter((s) => !only || s === only).map((sid) => {
      const list = groups[sid].sort((a, b) => ['rosso', 'arancio', 'verde', 'fermo'].indexOf(a.r.status) - ['rosso', 'arancio', 'verde', 'fermo'].indexOf(b.r.status) || a.r.coverage - b.r.coverage);
      const s = M.sup.get(sid), lt = M.paramsFor(list[0].a.c).leadTime;
      const tot = list.reduce((t, x) => t + x.qty * x.a.value, 0);
      return `<section class="card sup" data-sup="${sid}">
        <div class="sup-h"><div><h2>${esc(s.name)}</h2><p>Lead time ${lt} gg · consegna prevista ${fmtD(M.dateOf(M.N + lt))} · ${list.length} righe · <b data-tot="${sid}">${eur(tot)}</b></p></div>
          <div class="btns no-print"><button class="btn" data-a="xls-sup" data-s="${sid}">⬇️ Excel</button><button class="btn primary" data-a="place" data-s="${sid}">✓ Segna come ordinato</button></div></div>
        <div class="tw"><table class="t"><thead><tr><th>Articolo</th><th>Stato</th><th class="r">Giacenza</th><th class="r">In arrivo</th><th class="r">Copertura</th><th class="r">Punto riordino</th><th class="r">Scorta obiettivo</th><th class="r">Suggerita</th><th class="r">Da ordinare</th><th class="r">Valore</th></tr></thead><tbody>
        ${list.map((x) => `<tr><td><a class="art" href="#/articolo/${encodeURIComponent(x.a.c)}">${thumb(x.a)}<div><b>${esc(x.a.n)}</b><small>${esc(x.a.c)}${x.p.mult > 1 ? ` · multipli di ${x.p.mult}` : ''}${x.p.minLot > x.p.mult ? ` · minimo ${x.p.minLot}` : ''}</small></div></a></td>
          <td>${badge(x.r.status)}</td><td class="r">${nf(M.stockOf(x.a.c))}</td><td class="r">${x.onOrder ? nf(x.onOrder) : '—'}</td><td class="r">${days(x.r.coverage)}</td>
          <td class="r">${nf(x.r.rop)}</td><td class="r">${nf(x.r.target)}</td><td class="r muted">${nf(x.r.suggested)}</td>
          <td class="r"><input class="qin" type="number" min="0" step="${x.p.mult}" value="${x.qty}" data-c="${esc(x.a.c)}" aria-label="Quantità da ordinare"> <span class="u">${esc(x.a.unit)}</span></td>
          <td class="r" data-val="${esc(x.a.c)}">${eur(x.qty * x.a.value)}</td></tr>`).join('')}
        </tbody></table></div></section>`;
    }).join('')}
    ${placed.length ? `<section class="card"><h2>Ordini già inviati dall'app <small>in attesa di arrivo</small></h2><div class="tw"><table class="t"><thead><tr><th>N.</th><th>Articolo</th><th>Fornitore</th><th class="r">Quantità</th><th class="r">Arrivo previsto</th></tr></thead><tbody>
      ${placed.map((o) => { const a = M.art.get(o.c); return `<tr><td>${o.id}</td><td>${esc(a.n)}</td><td>${esc(M.sup.get(a.sup).name)}</td><td class="r">${nf(o.qty)} ${esc(a.unit)}</td><td class="r">${fmtD(M.dateOf(o.eta))}</td></tr>`; }).join('')}</tbody></table></div></section>` : ''}`);
}
function orderRows(sid) {
  return M.compute().filter((x) => x.qty > 0 && (!sid || x.a.sup === sid)).map((x) => ({
    Fornitore: x.s.name, Codice: x.a.c, Descrizione: x.a.n, 'Unità': x.a.unit, 'Quantità': x.qty,
    'Giacenza': M.stockOf(x.a.c), 'In arrivo': x.onOrder, 'Punto di riordino': Math.round(x.r.rop), 'Scorta obiettivo': Math.round(x.r.target),
    'Prezzo listino': x.a.value, 'Valore': Math.round(x.qty * x.a.value * 100) / 100, Stato: ST[x.r.status][1],
  }));
}
async function exportXLS(rows, name) {
  if (!rows.length) return toast('Niente da esportare');
  const X = await loadXLSX();
  const ws = X.utils.json_to_sheet(rows), wb = X.utils.book_new();
  ws['!cols'] = Object.keys(rows[0]).map((k) => ({ wch: Math.max(10, Math.min(48, Math.max(k.length, ...rows.map((r) => String(r[k]).length)))) }));
  X.utils.book_append_sheet(wb, ws, 'Ordine');
  X.writeFile(wb, `${name}_${M.todayISO}.xlsx`);
}

/* ---------- articoli ---------- */
let F = { q: '', sup: '', cat: '', stato: '', tipo: '', sort: 'stato', dir: 1 };
function articoli(q) {
  if (q.has('stato') || q.has('tipo')) F = { ...F, stato: q.get('stato') || '', tipo: q.get('tipo') || '' };
  const rows = M.compute();
  const cats = [...new Set(rows.map((x) => x.a.cat))].sort();
  view(`
    <header class="ph"><div><h1>Articoli</h1><p>${rows.length} articoli. Clicca su una riga per la scheda con grafici e calcoli.</p></div></header>
    <section class="card filters">
      <input id="fq" type="search" placeholder="Cerca codice o descrizione" value="${esc(F.q)}">
      <select id="fsup"><option value="">Tutti i fornitori</option>${[...M.sup.values()].map((s) => `<option value="${s.id}" ${F.sup === s.id ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select>
      <select id="fcat"><option value="">Tutte le categorie</option>${cats.map((c) => `<option ${F.cat === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>
      <select id="fst"><option value="">Tutti gli stati</option>${Object.entries(ST).map(([k, v]) => `<option value="${k}" ${F.stato === k ? 'selected' : ''}>${v[0]} ${v[1]}</option>`).join('')}</select>
      <select id="fti"><option value="">Tutti i tipi</option>${Object.entries(KIND).map(([k, v]) => `<option value="${k}" ${F.tipo === k ? 'selected' : ''}>${v}</option>`).join('')}</select>
    </section>
    <section class="card"><div id="alist"></div></section>`);
  renderList();
}
function renderList() {
  const t = F.q.trim().toLowerCase();
  const order = { rosso: 0, arancio: 1, verde: 2, fermo: 3 };
  const key = {
    stato: (x) => order[x.r.status] * 1e6 + Math.min(x.r.coverage, 99999), art: (x) => x.a.n, sup: (x) => x.s.name, stock: (x) => M.stockOf(x.a.c),
    cov: (x) => x.r.coverage, week: (x) => x.r.avgWeek, ss: (x) => x.r.ss, rop: (x) => x.r.rop, qty: (x) => x.qty,
  }[F.sort];
  const rows = M.compute().filter((x) => (!t || x.a.n.toLowerCase().includes(t) || x.a.c.toLowerCase().includes(t)) && (!F.sup || x.a.sup === F.sup) && (!F.cat || x.a.cat === F.cat) && (!F.stato || x.r.status === F.stato) && (!F.tipo || x.r.kind === F.tipo))
    .sort((a, b) => { const x = key(a), y = key(b); return (typeof x === 'string' ? x.localeCompare(y, 'it') : x - y) * F.dir; });
  const th = (k, l, cls = '') => `<th class="sort ${cls} ${F.sort === k ? 'on' : ''}" data-sort="${k}">${l}${F.sort === k ? (F.dir > 0 ? ' ▲' : ' ▼') : ''}</th>`;
  $('#alist').innerHTML = `<p class="count">${rows.length} articoli</p>${rows.length ? `<div class="tw"><table class="t click"><thead><tr>${th('art', 'Articolo')}${th('sup', 'Fornitore')}${th('stato', 'Stato')}${th('stock', 'Giacenza', 'r')}${th('cov', 'Copertura', 'r')}${th('week', 'Domanda/sett.', 'r')}${th('ss', 'Scorta sicurezza', 'r')}${th('rop', 'Punto riordino', 'r')}${th('qty', 'Da ordinare', 'r')}</tr></thead><tbody>
    ${rows.map((x) => `<tr data-go="#/articolo/${encodeURIComponent(x.a.c)}"><td><div class="art">${thumb(x.a)}<div><b>${esc(x.a.n)}</b><small>${esc(x.a.c)} · ${esc(x.a.cat)} ${kindTag(x.r.kind)}</small></div></div></td><td>${esc(x.s.name)}</td><td>${badge(x.r.status)}</td>
      <td class="r">${nf(M.stockOf(x.a.c))} ${esc(x.a.unit)}</td><td class="r">${days(x.r.coverage)}</td><td class="r">${nf(x.r.avgWeek, 1)}</td><td class="r">${nf(x.r.ss)}</td><td class="r">${nf(x.r.rop)}</td><td class="r"><b>${x.qty ? nf(x.qty) : '—'}</b></td></tr>`).join('')}
    </tbody></table></div>` : '<p class="empty">Nessun articolo con questi filtri.</p>'}`;
}

/* ---------- scheda articolo ---------- */
async function scheda(c) {
  const x = M.rowOf(c);
  if (!x) return view('<section class="card"><p class="empty">Articolo non trovato.</p><a class="btn" href="#/articoli">Torna agli articoli</a></section>');
  const { a, r, p } = x, s = M.sup.get(a.sup), ua = M.U.art[c] || {};
  const stock = M.stockOf(c), u = esc(a.unit);
  let why;
  if (r.status === 'fermo') why = `Nessuna vendita da ${r.idleDays === Infinity ? 'sempre' : nf(r.idleDays) + ' giorni'}: possibile articolo obsoleto, non viene riordinato. In magazzino ci sono ${nf(stock)} ${u} (${eur(stock * a.value)}).`;
  else if (r.status === 'rosso') why = `La giacenza (${nf(stock)} ${u}) ${stock < r.ss ? `è sotto la scorta di sicurezza (${nf(r.ss)})` : 'non basta'} e dura circa ${days(r.coverage)}, mentre il fornitore impiega ${p.leadTime} giorni. ${x.qty ? `Ordina subito <b>${nf(x.qty)} ${u}</b>.` : x.onOrder ? `C'è già un ordine in arrivo di ${nf(x.onOrder)} ${u}: sollecitalo.` : ''}`;
  else if (r.status === 'arancio') why = `Giacenza più merce in arrivo (${nf(r.position)} ${u}) è scesa sotto il punto di riordino (${nf(r.rop)}). Ordina ora <b>${nf(x.qty)} ${u}</b> per arrivare alla scorta obiettivo (${nf(r.target)}).`;
  else why = `Giacenza più merce in arrivo (${nf(r.position)} ${u}) è sopra il punto di riordino (${nf(r.rop)}). La giacenza dura circa ${days(r.coverage)}.`;
  const calc = r.kind === 'irregolare'
    ? `<li><b>Domanda media</b> (metodo Croston-SBA, adatto alle vendite a picchi): ${nf(r.level * 7, 2)} ${u}/settimana.</li>
       <li><b>Punto di riordino</b> = quantità che nel ${nf(r.serviceLevel * 100, 1)}% dei casi storici è bastata a coprire ${p.leadTime} giorni di vendite = <b>${nf(r.rop, 1)}</b>.</li>
       <li><b>Scorta di sicurezza</b> = punto di riordino − domanda media nel lead time = ${nf(r.rop, 1)} − ${nf(r.demandLT, 1)} = <b>${nf(r.ss, 1)}</b>.</li>`
    : `<li><b>Domanda prevista</b> nei prossimi ${p.leadTime} giorni (lead time) con stagionalità e giorni della settimana: <b>${nf(r.demandLT, 1)} ${u}</b> (${nf(r.dailyForecast, 2)} al giorno).</li>
       ${r.ssBase !== undefined ? `<li><b>Scorta di sicurezza</b> con i ritardi del fornitore = z × √(LT × σ² + d² × σ_LT²) = ${nf(r.z, 3)} × √(${p.leadTime} × ${nf(r.sigmaDay, 2)}² + ${nf(r.dailyForecast, 2)}² × ${nf(p.leadTimeSd, 1)}²) = <b>${nf(r.ss, 1)}</b> (formula di base: ${nf(r.ssBase, 1)}).</li>`
         : `<li><b>Scorta di sicurezza</b> = z × σ × √LT = ${nf(r.z, 3)} × ${nf(r.sigmaDay, 2)} × √${p.leadTime} = <b>${nf(r.ss, 1)}</b>.</li>`}
       <li><b>Punto di riordino</b> = domanda nel lead time + scorta di sicurezza = ${nf(r.demandLT, 1)} + ${nf(r.ss, 1)} = <b>${nf(r.rop, 1)}</b>.</li>`;
  view(`
    <nav class="crumbs"><a href="#/articoli">Articoli</a> › ${esc(a.c)}</nav>
    <header class="ph art-h"><div class="art big">${thumb(a)}<div><h1>${esc(a.n)}</h1><p>${esc(a.c)} · ${esc(a.cat)} · ${esc(a.sector)} · <a href="#/ordinare?f=${s.id}">${esc(s.name)}</a></p><p>${badge(r.status)} ${kindTag(r.kind)}</p></div></div></header>
    <section class="card why ${r.status}"><p>${why}</p></section>
    <section class="kpis six">
      <div class="kpi"><span>Giacenza</span><b>${nf(stock)}</b><small>${u}${M.U.stock[c] ? ' · aggiornata ' + M.U.stock[c].at.split('-').reverse().join('/') : ''}</small></div>
      <div class="kpi"><span>In arrivo</span><b>${nf(x.onOrder)}</b><small>${x.open.length} ordini aperti</small></div>
      <div class="kpi"><span>Copertura</span><b>${days(r.coverage)}</b><small>con arrivi: ${days(r.coverageWithOrders)}</small></div>
      <div class="kpi"><span>Scorta di sicurezza</span><b>${nf(r.ss)}</b><small>${u}</small></div>
      <div class="kpi"><span>Punto di riordino</span><b>${nf(r.rop)}</b><small>scorta obiettivo ${nf(r.target)}</small></div>
      <div class="kpi accent"><span>Da ordinare</span><b>${nf(x.qty)}</b><small>${u}${x.qty !== r.suggested ? ` (suggerita ${nf(r.suggested)})` : ''}</small></div>
    </section>
    <section class="card"><h2>Vendite, acquisti e previsione <small>settimanale, ultimi 3 anni + prossime 13 settimane</small></h2><div class="chart"><canvas id="c1"></canvas></div></section>
    <div class="grid2">
      <section class="card"><h2>Stessi mesi nei 3 anni <small>vendite mensili</small></h2><div class="chart sm"><canvas id="c2"></canvas></div>
        <p class="note">${r.seasonal ? 'Stagionalità calcolata sui 3 anni: la previsione la applica mese per mese.' : r.kind === 'nuovo' ? 'Storico troppo breve: si usa la stagionalità media della categoria.' : 'Stagionalità non applicata a questo tipo di articolo.'}${r.trend !== null ? ` Ultimi 12 mesi rispetto ai 12 precedenti: <b>${r.trend >= 0 ? '+' : ''}${nf(r.trend * 100, 0)}%</b>.` : ''}</p></section>
      <section class="card"><h2>Giacenza <small>ultimi 12 mesi (ricostruita) e prossimi 60 giorni</small></h2><div class="chart sm"><canvas id="c3"></canvas></div>
        <p class="note">La giacenza passata è ricostruita: giacenza attuale − arrivi + vendite, giorno per giorno all'indietro.</p></section>
    </div>
    <div class="grid2">
      <section class="card"><h2>Come è calcolato</h2>
        <ul class="calc">
          <li><b>Consumo</b> (ultimi 12 mesi): ${nf(r.avgDay, 2)} al giorno · ${nf(r.avgWeek, 1)} a settimana · ${nf(r.avgMonth, 0)} al mese; deviazione standard settimanale ${nf(r.sdWeek, 1)} (variabilità ${nf(r.cv * 100, 0)}%).</li>
          <li><b>Lead time</b>: ${p.leadTime} giorni, ${esc(p.ltSource)}.</li>
          <li><b>Livello di servizio</b>: ${nf(r.serviceLevel * 100, 1)}% (impostazione ${p.slSource}) → z = ${nf(r.z, 3)}.</li>
          ${calc}
          <li><b>Scorta obiettivo</b> = punto di riordino + domanda dei ${p.reviewDays} giorni fino al prossimo ordine = <b>${nf(r.target, 1)}</b>.</li>
          <li><b>Quantità suggerita</b> = scorta obiettivo − giacenza − in arrivo = ${nf(r.target, 1)} − ${nf(stock)} − ${nf(x.onOrder)} → arrotondata a multipli di ${p.mult}${p.minLot > p.mult ? `, minimo ${p.minLot}` : ''} = <b>${nf(r.suggested)}</b>${r.position > r.rop ? ' (zero perché la posizione è sopra il punto di riordino)' : ''}.</li>
        </ul></section>
      <section class="card"><h2>Impostazioni di questo articolo</h2>
        <form class="form" id="artForm" data-c="${esc(c)}">
          <label>Giacenza attuale (${u})<input name="stock" type="number" min="0" step="any" value="${stock}"></label>
          <label>Livello di servizio<select name="sl"><option value="">Come fornitore / generale (${nf((M.U.sup[a.sup]?.sl || M.settings().serviceLevel) * 100, 1)}%)</option>${[0.9, 0.95, 0.975, 0.99].map((v) => `<option value="${v}" ${ua.sl === v ? 'selected' : ''}>${nf(v * 100, 1)}%</option>`).join('')}</select></label>
          <label>Lead time (giorni)<input name="lt" type="number" min="1" placeholder="storico: ${p.ltHist}" value="${ua.lt || ''}"></label>
          <label>Multiplo d'ordine<input name="mult" type="number" min="1" placeholder="${a.mult}" value="${ua.mult || ''}"></label>
          <label>Lotto minimo<input name="minLot" type="number" min="0" placeholder="${a.minLot}" value="${ua.minLot ?? ''}"></label>
          <div class="btns"><button class="btn primary" type="submit">Salva e ricalcola</button><button class="btn" type="button" data-a="art-reset" data-c="${esc(c)}">Ripristina</button></div>
        </form>
        ${x.open.length ? `<h3>Ordini aperti</h3><ul class="plain">${x.open.map((o) => `<li>${esc(o.id)} · ${nf(o.qty)} ${u} · arrivo previsto ${fmtD(M.dateOf(o.day))}</li>`).join('')}</ul>` : ''}
      </section>
    </div>`);
  await drawScheda(x);
}
async function drawScheda(x) {
  const Chart = await loadChart();
  const { a, r } = x, sales = M.salesOf(a.c), N = M.N;
  Chart.defaults.font.family = getComputedStyle(document.body).fontFamily;
  // 1. vendite e acquisti settimanali + previsione
  const weeks = [], sw = [], pw = [], fw = [];
  const rec = new Float64Array(N + 100);
  for (const pp of M.purchasesOf(a.c)) if (pp[3] >= 0) rec[pp[3]] += pp[5];
  for (let e = N; e - 7 >= 0; e -= 7) { let s = 0, q = 0; for (let t = e - 7; t < e; t++) { s += sales[t]; q += rec[t]; } weeks.unshift(M.dateOf(e - 7)); sw.unshift(s); pw.unshift(q); fw.unshift(null); }
  fw[fw.length - 1] = sw[sw.length - 1];
  for (let w = 0; w < 13; w++) { let f = 0; for (let k = w * 7; k < w * 7 + 7; k++) f += r.forecastAt(k); weeks.push(M.dateOf(N + w * 7)); sw.push(null); pw.push(null); fw.push(Math.round(f * 10) / 10); }
  const lbl = weeks.map((d) => d.toLocaleDateString('it-IT', { day: '2-digit', month: 'short', year: '2-digit' }));
  charts.push(new Chart($('#c1'), {
    data: { labels: lbl, datasets: [
      { type: 'bar', label: 'Vendite', data: sw, backgroundColor: '#c8201a', barPercentage: 1, categoryPercentage: 0.9 },
      { type: 'line', label: 'Acquisti arrivati', data: pw, borderColor: '#2f6fb0', backgroundColor: '#2f6fb0', pointRadius: (c) => (c.raw ? 2.5 : 0), showLine: false },
      { type: 'line', label: 'Previsione', data: fw, borderColor: '#1d7a46', borderDash: [6, 4], pointRadius: 0, borderWidth: 2.5, spanGaps: false },
    ] },
    options: { maintainAspectRatio: false, interaction: { mode: 'index', intersect: false }, scales: { x: { ticks: { maxTicksLimit: 12 } }, y: { beginAtZero: true, title: { display: true, text: a.unit } } }, plugins: { legend: { position: 'bottom' } } },
  }));
  // 2. stessi mesi nei diversi anni
  const byYear = {};
  for (let t = 0; t < N; t++) { const y = M.cal.year[t], m = M.cal.month[t]; (byYear[y] ||= new Array(12).fill(null)); byYear[y][m] = (byYear[y][m] || 0) + sales[t]; }
  const years = Object.keys(byYear).filter((y) => byYear[y].filter((v) => v !== null).length >= 6);
  const pal = ['#d9c7bb', '#e08a83', '#c8201a', '#7a1410'];
  charts.push(new Chart($('#c2'), {
    type: 'bar',
    data: { labels: ['Gen', 'Feb', 'Mar', 'Apr', 'Mag', 'Giu', 'Lug', 'Ago', 'Set', 'Ott', 'Nov', 'Dic'], datasets: years.map((y, i) => ({ label: y, data: byYear[y], backgroundColor: pal[(pal.length - years.length + i) % pal.length] })) },
    options: { maintainAspectRatio: false, plugins: { legend: { position: 'bottom' } }, scales: { y: { beginAtZero: true } } },
  }));
  // 3. giacenza ricostruita + proiezione
  const h = E.reconstructStock(sales, M.purchasesOf(a.c), M.stockOf(a.c), N).stock;
  const L = [], hs = [], pr = [];
  for (let t = N - 365; t < N; t++) { L.push(M.dateOf(t)); hs.push(Math.max(0, h[t])); pr.push(null); }
  pr[pr.length - 1] = hs[hs.length - 1];
  let st = M.stockOf(a.c);
  const arr = {}; for (const o of x.open) arr[o.day] = (arr[o.day] || 0) + o.qty;
  for (let k = 0; k < 60; k++) { st += arr[N + k] || 0; st = Math.max(0, st - r.forecastAt(k)); L.push(M.dateOf(N + k)); hs.push(null); pr.push(Math.round(st * 10) / 10); }
  charts.push(new Chart($('#c3'), {
    type: 'line',
    data: { labels: L.map((d) => d.toLocaleDateString('it-IT', { day: '2-digit', month: 'short' })), datasets: [
      { label: 'Giacenza', data: hs, borderColor: '#1f1a17', pointRadius: 0, borderWidth: 1.6, stepped: true },
      { label: 'Proiezione', data: pr, borderColor: '#1d7a46', borderDash: [5, 4], pointRadius: 0, borderWidth: 2 },
      { label: 'Punto di riordino', data: L.map(() => Math.round(r.rop)), borderColor: '#d97a00', pointRadius: 0, borderWidth: 1.2 },
      { label: 'Scorta di sicurezza', data: L.map(() => Math.round(r.ss)), borderColor: '#c8201a', pointRadius: 0, borderWidth: 1.2, borderDash: [2, 3] },
    ] },
    options: { maintainAspectRatio: false, interaction: { mode: 'index', intersect: false }, scales: { x: { ticks: { maxTicksLimit: 8 } }, y: { beginAtZero: true } }, plugins: { legend: { position: 'bottom', labels: { boxWidth: 14 } } } },
  }));
}

/* ---------- giacenze e import ---------- */
let GQ = '';
function giacenze() {
  const imps = M.U.imports;
  view(`
    <header class="ph"><div><h1>Giacenze e import</h1><p>Aggiorna le giacenze a mano o carica un file CSV/Excel esportato dal gestionale. Il ricalcolo è immediato.</p></div>
      <button class="btn" data-a="xls-stock">⬇️ Esporta giacenze in Excel</button></header>
    <section class="card import">
      <h2>Importa da file</h2>
      <div class="imp-row">
        <label>Cosa contiene il file<select id="impType">
          <option value="giacenze">Giacenze (inventario): codice, giacenza</option>
          <option value="vendite">Vendite / scarichi: data, codice, quantità (negativa = reso)</option>
          <option value="ordini">Nuovi ordini a fornitore: codice, quantità, data prevista arrivo</option>
          <option value="arrivi">Merce arrivata: codice, quantità</option></select></label>
        <label class="file">File CSV o Excel<input id="impFile" type="file" accept=".csv,.txt,.xlsx,.xls"></label>
      </div>
      <p class="note">File di esempio da provare: <a href="esempi/giacenze.csv" download>giacenze.csv</a> · <a href="esempi/vendite.csv" download>vendite.csv</a> · <a href="esempi/ordini_fornitore.csv" download>ordini_fornitore.csv</a> · <a href="esempi/arrivi.csv" download>arrivi.csv</a>. Il separatore (; , tab), la virgola decimale e le date gg/mm/aaaa vengono riconosciuti da soli; i codici vengono ripuliti da spazi e maiuscole.</p>
      <div id="impOut"></div>
      ${imps.length ? `<h3>Ultimi import</h3><ul class="imps">${imps.map((i) => `<li><b>${esc(i.file)}</b> · ${esc(i.type)} · ${new Date(i.at).toLocaleString('it-IT')} · ${i.ok} righe applicate${i.skipped ? `, ${i.skipped} scartate` : ''}${i.warnings.length ? `<details><summary>${i.warnings.length} avvisi</summary><ul>${i.warnings.map((w) => `<li>${esc(w)}</li>`).join('')}</ul></details>` : ''}</li>`).join('')}</ul>` : ''}
    </section>
    <section class="card"><h2>Giacenze attuali <small>modifica il numero e premi Invio</small></h2>
      <input id="gq" type="search" placeholder="Cerca codice o descrizione" value="${esc(GQ)}" class="gq"><div id="glist"></div></section>`);
  renderStock();
}
function renderStock() {
  const t = GQ.trim().toLowerCase();
  const rows = M.compute().filter((x) => !t || x.a.n.toLowerCase().includes(t) || x.a.c.toLowerCase().includes(t));
  $('#glist').innerHTML = `<div class="tw"><table class="t"><thead><tr><th>Articolo</th><th>Stato</th><th class="r">Giacenza</th><th>Aggiornata</th><th class="r">Valore</th></tr></thead><tbody>
    ${rows.map((x) => { const u = M.U.stock[x.a.c]; return `<tr><td><a class="art" href="#/articolo/${encodeURIComponent(x.a.c)}">${thumb(x.a)}<div><b>${esc(x.a.n)}</b><small>${esc(x.a.c)}</small></div></a></td><td>${badge(x.r.status)}</td>
      <td class="r"><input class="qin" type="number" min="0" step="any" value="${M.stockOf(x.a.c)}" data-stock="${esc(x.a.c)}" aria-label="Giacenza"> <span class="u">${esc(x.a.unit)}</span></td>
      <td>${u ? `${u.at.split('-').reverse().join('/')}${u.src ? ' · ' + esc(u.src) : ''}` : '<span class="muted">dato iniziale</span>'}</td><td class="r">${eur(M.stockOf(x.a.c) * x.a.value)}</td></tr>`; }).join('')}
    </tbody></table></div>`;
}
async function readFile(file) {
  if (/\.xlsx?$/i.test(file.name)) {
    const X = await loadXLSX();
    const wb = X.read(await file.arrayBuffer(), { cellDates: true });
    return X.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: '' });
  }
  const buf = await file.arrayBuffer();
  let text = new TextDecoder('utf-8').decode(buf);
  if (text.includes('�')) text = new TextDecoder('windows-1252').decode(buf);
  return M.parseCSV(text);
}

/* ---------- fornitori e impostazioni ---------- */
function fornitori() {
  const g = M.settings();
  view(`
    <header class="ph"><div><h1>Fornitori e impostazioni</h1><p>I valori impostati qui prevalgono su quelli ricavati dallo storico. Le impostazioni del singolo articolo si trovano nella sua scheda.</p></div></header>
    <section class="card"><h2>Impostazioni generali</h2>
      <form class="form row" id="gForm">
        <label>Livello di servizio<select name="serviceLevel">${[0.9, 0.95, 0.975, 0.99].map((v) => `<option value="${v}" ${g.serviceLevel === v ? 'selected' : ''}>${nf(v * 100, 1)}%</option>`).join('')}</select></label>
        <label>Giorni tra un ordine e l'altro<input name="reviewDays" type="number" min="1" value="${g.reviewDays}"></label>
        <label>Fermo dopo (giorni senza vendite)<input name="obsoleteDays" type="number" min="30" value="${g.obsoleteDays}"></label>
        <label>Nuovo se venduto da meno di (giorni)<input name="newDays" type="number" min="14" value="${g.newDays}"></label>
        <label class="chk"><input name="ltVariability" type="checkbox" ${g.ltVariability ? 'checked' : ''}> Considera i ritardi dei fornitori nella scorta di sicurezza</label>
        <div class="btns"><button class="btn primary" type="submit">Salva e ricalcola</button></div>
      </form>
      <p class="note"><b>Ritardi dei fornitori</b>: la formula di base (SS = z × σ × √LT) considera solo la variabilità delle vendite. Spuntando la casella la scorta copre anche la variabilità dei tempi di consegna: σ = √(LT × σ vendite² + domanda giornaliera² × σ lead time²). Il backtest mostra l'effetto delle due scelte.</p>
      <p class="note">Il livello di servizio è la probabilità di non restare senza merce durante l'attesa di un ordine. Più è alto, più scorta di sicurezza serve: 95% → z = 1,645; 99% → z = 2,326.</p></section>
    <section class="card"><h2>Fornitori</h2><div class="tw"><table class="t"><thead><tr><th>Fornitore</th><th class="r">Articoli</th><th class="r">Lead time storico</th><th>Lead time impostato</th><th>Giorni tra ordini</th><th>Livello di servizio</th><th class="r">Da ordinare</th></tr></thead><tbody>
      ${[...M.sup.values()].map((s) => { const us = M.U.sup[s.id] || {}, n = M.compute().filter((x) => x.a.sup === s.id && x.qty > 0).length; return `<tr>
        <td><b>${esc(s.name)}</b><small class="block">${s.id}</small></td><td class="r">${s.arts.length}</td>
        <td class="r">${nf(s.ltHist.mean, 1)} gg <small class="block">± ${nf(s.ltHist.sd, 1)} · ${s.ltHist.n} consegne</small></td>
        <td><input class="sin" type="number" min="1" placeholder="${Math.ceil(s.ltHist.mean)}" value="${us.lt || ''}" data-sup="${s.id}" data-k="lt"></td>
        <td><input class="sin" type="number" min="1" placeholder="${g.reviewDays}" value="${us.reviewDays || ''}" data-sup="${s.id}" data-k="reviewDays"></td>
        <td><select class="sin" data-sup="${s.id}" data-k="sl"><option value="">Generale</option>${[0.9, 0.95, 0.975, 0.99].map((v) => `<option value="${v}" ${us.sl === v ? 'selected' : ''}>${nf(v * 100, 1)}%</option>`).join('')}</select></td>
        <td class="r">${n ? `<a href="#/ordinare?f=${s.id}">${n} righe</a>` : '—'}</td></tr>`; }).join('')}
    </tbody></table></div><p class="note">Lead time storico = media dei giorni tra data ordine e data arrivo delle ultime 30 consegne del fornitore.</p></section>
    <section class="card"><h2>Dati della demo</h2><p>Le modifiche (giacenze, impostazioni, ordini, import) sono salvate solo in questo browser.</p><button class="btn danger" data-a="reset">Azzera tutte le modifiche</button></section>`);
}

/* ---------- backtest ---------- */
let BT = null;
function backtest() {
  view(`
    <header class="ph"><div><h1>Backtest</h1><p>Rigioca gli ultimi mesi come se l'app fosse esistita, usando a ogni decisione solo i dati disponibili in quel momento, e confronta con quello che è successo davvero.</p></div></header>
    <section class="card"><form class="form row" id="btForm">
      <label>Periodo<select name="months"><option value="6">Ultimi 6 mesi</option><option value="12" selected>Ultimi 12 mesi</option></select></label>
      <label>Livello di servizio<select name="sl">${[0.9, 0.95, 0.975, 0.99].map((v) => `<option value="${v}" ${v === M.settings().serviceLevel ? 'selected' : ''}>${nf(v * 100, 1)}%</option>`).join('')}</select></label>
      <label class="chk"><input name="ltv" type="checkbox" ${M.settings().ltVariability ? 'checked' : ''}> Considera i ritardi dei fornitori</label>
      <div class="btns"><button class="btn primary" type="submit">▶ Esegui backtest</button></div>
    </form><div class="prog" id="btProg" hidden><i></i><span></span></div></section>
    <div id="btOut">${BT ? '' : '<section class="card"><p class="empty">Premi "Esegui backtest": servono pochi secondi.</p></section>'}</div>
    <section class="card"><h2>Come funziona</h2><ul class="calc">
      <li>Ogni settimana il sistema ricalcola domanda, stagionalità, scorta di sicurezza e punto di riordino <b>con i soli dati precedenti</b>. Ogni giorno confronta giacenza + merce in arrivo con il punto di riordino e, se serve, emette un ordine con la quantità suggerita.</li>
      <li>L'ordine arriva dopo un lead time preso dalle consegne reali del fornitore in quel periodo, ritardi compresi.</li>
      <li>La domanda è quella venduta davvero. Nei giorni in cui il magazzino reale era a zero le vendite registrate sono più basse della domanda vera: lì si usa la domanda prevista.</li>
      <li>La gestione reale è ricostruita dallo storico: giacenza attuale − arrivi + vendite, all'indietro.</li>
      <li>Restano esclusi gli articoli fermi e quelli con meno di 4 settimane di vendite nel periodo.</li></ul></section>`);
  if (BT) showBT(BT);
}
async function runBacktest(months, sl, ltv) {
  const N = M.N, from = N - Math.round(months * 30.44), to = N;
  const prog = $('#btProg'); prog.hidden = false;
  const res = { months, sl, ltv, from, to, arts: [], hist: { so: 0, val: 0, lost: 0 }, sys: { so: 0, val: 0, lost: 0, orders: 0 }, daily: { hist: new Float64Array(to - from), sys: new Float64Array(to - from) } };
  const list = M.compute().filter((x) => x.r.kind !== 'fermo');
  // lead time stimato prima del periodo (per le decisioni) e consegne reali del periodo (per la simulazione)
  const ltBefore = {}, ltDuring = {};
  for (const s of M.sup.values()) {
    const ps = s.arts.flatMap((c) => M.purchasesOf(c));
    const st = E.leadTimeStats(ps, from);
    ltBefore[s.id] = { m: Math.max(1, Math.ceil(st.mean || 7)), sd: st.sd };
    ltDuring[s.id] = ps.filter((p) => p[2] >= from && p[3] >= 0).sort((a, b) => a[2] - b[2]).map((p) => p[3] - p[2]);
  }
  for (let i = 0; i < list.length; i++) {
    const x = list[i], p = M.paramsFor(x.a.c);
    const b = E.backtest(M.salesOf(x.a.c), M.purchasesOf(x.a.c), M.D.stock[x.a.c], { cal: M.cal, from, to, nDays: N, ...p, serviceLevel: sl, ltVariability: ltv, leadTimeSd: ltBefore[x.a.sup].sd, leadTime: M.U.art[x.a.c]?.lt || M.U.sup[x.a.sup]?.lt || ltBefore[x.a.sup].m, leadTimeSamples: ltDuring[x.a.sup], value: x.a.value });
    if (!b.skipped) {
      res.arts.push({ c: x.a.c, n: x.a.n, cat: x.a.cat, unit: x.a.unit, value: x.a.value, b });
      res.hist.so += b.hist.stockoutDays; res.sys.so += b.sys.stockoutDays;
      res.hist.val += b.hist.avgValue; res.sys.val += b.sys.avgValue;
      res.hist.lost += b.hist.lostEst * x.a.value; res.sys.lost += b.sys.lost * x.a.value; res.sys.orders += b.sys.orders;
      for (const [t, h, s] of b.series) { res.daily.hist[t - from] += h * x.a.value; res.daily.sys[t - from] += s * x.a.value; }
    }
    if (i % 8 === 0) { prog.querySelector('i').style.width = `${(i / list.length) * 60}%`; prog.querySelector('span').textContent = `${i}/${list.length} articoli`; await tick(); }
  }
  // scenari a confronto (solo i totali)
  res.scen = [];
  const SC = [[0.95, false], [0.99, false], [0.95, true], [0.975, true], [0.99, true]];
  for (let j = 0; j < SC.length; j++) {
    const [ssl, sltv] = SC[j];
    let so = 0, val = 0;
    for (const x of list) {
      const p = M.paramsFor(x.a.c);
      const b = E.backtest(M.salesOf(x.a.c), M.purchasesOf(x.a.c), M.D.stock[x.a.c], { cal: M.cal, from, to, nDays: N, ...p, serviceLevel: ssl, ltVariability: sltv, leadTimeSd: ltBefore[x.a.sup].sd, leadTime: M.U.art[x.a.c]?.lt || M.U.sup[x.a.sup]?.lt || ltBefore[x.a.sup].m, leadTimeSamples: ltDuring[x.a.sup], value: x.a.value });
      if (!b.skipped) { so += b.sys.stockoutDays; val += b.sys.avgValue; }
    }
    res.scen.push({ sl: ssl, ltv: sltv, so, val });
    prog.querySelector('i').style.width = `${60 + ((j + 1) / SC.length) * 40}%`; prog.querySelector('span').textContent = `scenario ${j + 1}/${SC.length}`; await tick();
  }
  prog.hidden = true;
  BT = res;
  showBT(res);
}
async function showBT(res) {
  const h = res.hist, s = res.sys, artsH = res.arts.filter((a) => a.b.hist.stockoutDays > 0).length, artsS = res.arts.filter((a) => a.b.sys.stockoutDays > 0).length;
  const avoided = h.so - s.so, extra = s.val - h.val;
  const byCat = {};
  for (const a of res.arts) { const c = (byCat[a.cat] ||= { n: 0, h: 0, s: 0, hv: 0, sv: 0 }); c.n++; c.h += a.b.hist.stockoutDays; c.s += a.b.sys.stockoutDays; c.hv += a.b.hist.avgValue; c.sv += a.b.sys.avgValue; }
  const worst = [...res.arts].sort((a, b) => b.b.hist.stockoutDays - a.b.hist.stockoutDays).slice(0, 15);
  $('#btOut').innerHTML = `
    <section class="kpis">
      <div class="kpi ${avoided >= 0 ? 'green' : 'red'}"><span>${avoided >= 0 ? 'Giorni di rottura evitati' : 'Giorni di rottura in più'}</span><b>${nf(Math.abs(avoided))}</b><small>${nf(h.so)} nella realtà → ${nf(s.so)} col sistema (${avoided >= 0 ? '−' : '+'}${h.so ? nf(Math.abs(avoided / h.so) * 100) : 0}%)</small></div>
      <div class="kpi"><span>Articoli con almeno una rottura</span><b>${artsH} → ${artsS}</b><small>su ${res.arts.length} articoli valutati</small></div>
      <div class="kpi ${extra > 0 ? 'orange' : 'green'}"><span>${extra > 0 ? 'Scorta media in più' : 'Scorta media in meno'}</span><b>${eur(Math.abs(extra))}</b><small>${eur(h.val)} → ${eur(s.val)} (${extra >= 0 ? '+' : '−'}${h.val ? nf(Math.abs(extra / h.val) * 100) : 0}%) a prezzo di listino</small></div>
      <div class="kpi"><span>Vendite perse stimate</span><b>${eur(h.lost)} → ${eur(s.lost)}</b><small>${nf(s.orders)} ordini emessi dal sistema nel periodo</small></div>
    </section>
    <section class="card"><h2>Scenari a confronto <small>stesso periodo, cambia solo come si calcola la scorta di sicurezza</small></h2><div class="tw"><table class="t"><thead><tr><th>Scenario</th><th class="r">Giorni di rottura</th><th class="r">Rispetto alla realtà</th><th class="r">Scorta media</th><th class="r">Rispetto alla realtà</th></tr></thead><tbody>
      <tr class="muted"><td>Gestione reale (storico)</td><td class="r">${nf(h.so)}</td><td class="r">—</td><td class="r">${eur(h.val)}</td><td class="r">—</td></tr>
      ${res.scen.map((sc) => `<tr ${sc.sl === res.sl && sc.ltv === res.ltv ? 'class="hl"' : ''}><td>Livello di servizio ${nf(sc.sl * 100, 1)}%${sc.ltv ? ' + ritardi fornitori' : ', formula di base'}</td><td class="r"><b>${nf(sc.so)}</b></td><td class="r ${sc.so < h.so ? 'good' : 'bad'}">${sc.so <= h.so ? '−' : '+'}${nf(Math.abs((sc.so - h.so) / h.so) * 100)}%</td><td class="r">${eur(sc.val)}</td><td class="r ${sc.val <= h.val ? 'good' : 'bad'}">${sc.val <= h.val ? '−' : '+'}${nf(Math.abs((sc.val - h.val) / h.val) * 100)}%</td></tr>`).join('')}
    </tbody></table></div><p class="note">Più il livello di servizio è alto, meno rotture ma più scorta. Considerare i ritardi dei fornitori riduce molto le rotture per articoli con consegne irregolari.</p></section>
    <section class="card"><h2>Valore della giacenza: realtà e sistema <small>somma di tutti gli articoli, ultimi ${res.months} mesi, livello di servizio ${nf(res.sl * 100, 1)}%${res.ltv ? ' + ritardi fornitori' : ''}</small></h2><div class="chart"><canvas id="bt1"></canvas></div></section>
    <div class="grid2">
      <section class="card"><h2>Per categoria</h2><div class="tw"><table class="t"><thead><tr><th>Categoria</th><th class="r">Articoli</th><th class="r">Giorni rottura reali</th><th class="r">Col sistema</th><th class="r">Scorta media reale</th><th class="r">Col sistema</th></tr></thead><tbody>
        ${Object.entries(byCat).sort((a, b) => b[1].h - a[1].h).map(([k, c]) => `<tr><td>${esc(k)}</td><td class="r">${c.n}</td><td class="r">${nf(c.h)}</td><td class="r"><b>${nf(c.s)}</b></td><td class="r">${eur(c.hv)}</td><td class="r">${eur(c.sv)}</td></tr>`).join('')}</tbody></table></div></section>
      <section class="card"><h2>Articoli con più rotture reali</h2><div class="tw"><table class="t click"><thead><tr><th>Articolo</th><th class="r">Rotture reali</th><th class="r">Col sistema</th><th class="r">Scorta media</th></tr></thead><tbody>
        ${worst.map((a) => `<tr data-bt="${esc(a.c)}"><td><b>${esc(a.n)}</b><small class="block">${esc(a.c)} · ${esc(a.cat)}</small></td><td class="r">${a.b.hist.stockoutDays} gg</td><td class="r"><b>${a.b.sys.stockoutDays} gg</b></td><td class="r">${nf(a.b.hist.avgStock, 1)} → ${nf(a.b.sys.avgStock, 1)}</td></tr>`).join('')}</tbody></table></div>
        <p class="note">Clicca un articolo per vedere la sua giacenza reale e quella simulata.</p></section>
    </div>
    <section class="card" id="btArt" hidden><h2 id="btArtT"></h2><div class="chart sm"><canvas id="bt2"></canvas></div></section>
    <section class="card"><h2>Da sapere</h2><p class="note">È una simulazione su dati simulati: serve a mostrare il metodo. Sui dati veri il risultato dipenderà da quanto sono complete le registrazioni di vendite e arrivi. Un livello di servizio più alto riduce ancora le rotture ma richiede più scorta: prova a cambiarlo e a rieseguire.</p></section>`;
  const Chart = await loadChart();
  const L = []; for (let t = res.from; t < res.to; t++) L.push(M.dateOf(t).toLocaleDateString('it-IT', { day: '2-digit', month: 'short' }));
  charts.push(new Chart($('#bt1'), { type: 'line', data: { labels: L, datasets: [
    { label: 'Gestione reale', data: [...res.daily.hist].map((v) => Math.round(v)), borderColor: '#9a8f88', pointRadius: 0, borderWidth: 1.5 },
    { label: 'Con il sistema di riordino', data: [...res.daily.sys].map((v) => Math.round(v)), borderColor: '#c8201a', pointRadius: 0, borderWidth: 2 },
  ] }, options: { maintainAspectRatio: false, interaction: { mode: 'index', intersect: false }, scales: { x: { ticks: { maxTicksLimit: 10 } }, y: { ticks: { callback: (v) => eur(v) } } }, plugins: { legend: { position: 'bottom' }, tooltip: { callbacks: { label: (c) => `${c.dataset.label}: ${eur(c.raw)}` } } } } }));
}
async function showBTArt(c) {
  const a = BT.arts.find((x) => x.c === c);
  if (!a) return;
  const box = $('#btArt'); box.hidden = false;
  $('#btArtT').innerHTML = `${esc(a.n)} <small>giacenza reale e simulata (${esc(a.unit)}) · rotture ${a.b.hist.stockoutDays} → ${a.b.sys.stockoutDays} giorni</small>`;
  const Chart = await loadChart();
  const old = charts.find((ch) => ch.canvas.id === 'bt2'); if (old) { old.destroy(); charts = charts.filter((ch) => ch !== old); }
  charts.push(new Chart($('#bt2'), { type: 'line', data: { labels: a.b.series.map(([t]) => M.dateOf(t).toLocaleDateString('it-IT', { day: '2-digit', month: 'short' })), datasets: [
    { label: 'Reale', data: a.b.series.map((v) => v[1]), borderColor: '#9a8f88', pointRadius: 0, stepped: true, borderWidth: 1.5 },
    { label: 'Sistema', data: a.b.series.map((v) => Math.round(v[2] * 10) / 10), borderColor: '#c8201a', pointRadius: 0, stepped: true, borderWidth: 2 },
  ] }, options: { maintainAspectRatio: false, interaction: { mode: 'index', intersect: false }, scales: { x: { ticks: { maxTicksLimit: 10 } }, y: { beginAtZero: true } }, plugins: { legend: { position: 'bottom' } } } }));
  box.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

/* ---------- come funziona (analisi dei dati e calcoli) ---------- */
function calcoli() {
  const rows = M.compute(), D = M.D;
  const lines = Object.values(D.sales).reduce((s, v) => s + v.split(',').filter((t) => t[0] !== 'z' && t !== '0').length, 0);
  const zeroDays = rows.reduce((s, x) => { const h = E.reconstructStock(M.salesOf(x.a.c), M.purchasesOf(x.a.c), M.D.stock[x.a.c], M.N).stock; let n = 0; for (let t = M.N - 365; t < M.N; t++) if (h[t] <= 0 && x.r.kind !== 'fermo') n++; return s + n; }, 0);
  const units = {}; for (const a of D.articles) units[a.unit] = (units[a.unit] || 0) + 1;
  const kinds = {}; for (const x of rows) kinds[x.r.kind] = (kinds[x.r.kind] || 0) + 1;
  view(`
    <header class="ph"><div><h1>Come funziona</h1><p>Quali dati usa l'app, come li controlla e come calcola quando e quanto ordinare.</p></div></header>
    <section class="card"><h2>1. I dati di questa demo</h2>
      <p class="warnbox">In questa demo gli articoli sono quelli veri del catalogo Gherardi (codici, descrizioni, categorie, confezioni, prezzi di listino, foto). <b>Vendite, acquisti, fornitori, lead time e giacenze sono simulati</b>: non sono ancora disponibili gli export dal gestionale.</p>
      <div class="tw"><table class="t"><thead><tr><th>Dato</th><th>Contenuto</th><th class="r">Quantità</th></tr></thead><tbody>
        <tr><td>Anagrafica articoli</td><td>codice, descrizione, categoria, unità di vendita, multiplo, lotto minimo, fornitore, prezzo</td><td class="r">${D.articles.length} articoli</td></tr>
        <tr><td>Vendite ai clienti</td><td>quantità venduta per articolo e giorno, dal ${fmtD(M.dateOf(0))} al ${fmtD(M.dateOf(M.N - 1))}</td><td class="r">${nf(lines)} righe</td></tr>
        <tr><td>Ordini ai fornitori</td><td>data ordine, data arrivo, quantità ordinata e arrivata</td><td class="r">${nf(D.purchases.length)} ordini (${D.purchases.filter((p) => p[3] < 0).length} ancora aperti)</td></tr>
        <tr><td>Fornitori</td><td>lead time ricavato dalle consegne</td><td class="r">${D.suppliers.length}</td></tr>
        <tr><td>Giacenza attuale</td><td>una per articolo; la giacenza passata è ricostruita da arrivi e vendite</td><td class="r">${D.articles.length}</td></tr>
      </tbody></table></div>
      <h3>Come si collegano</h3><p>Vendite e ordini a fornitore si collegano all'anagrafica con il <b>codice articolo</b>; il fornitore abituale sta in anagrafica; ogni articolo ha <b>una sola unità di vendita</b> (${Object.entries(units).map(([k, v]) => `${esc(k)}: ${v}`).join(', ')}), le conversioni collo/confezione/pezzo vengono dall'anagrafica.</p>
      <h3>Controlli sui dati</h3><ul class="calc">
        <li><b>Domanda nascosta dalle rotture</b>: negli ultimi 12 mesi ci sono stati ${nf(zeroDays)} giorni-articolo con giacenza a zero. In quei giorni le vendite registrate sono più basse della domanda vera: il backtest ne tiene conto.</li>
        <li><b>Tipi di articolo</b>: ${Object.entries(kinds).map(([k, v]) => `${KIND[k].toLowerCase()}: ${v}`).join(' · ')}.</li>
        <li><b>All'import</b>: codici ripuliti (spazi, maiuscole), codici sconosciuti segnalati, quantità negative trattate come resi, date e numeri in formato italiano, righe non valide scartate con un avviso.</li>
        <li><b>Sui dati veri</b> andranno verificati anche: codici duplicati o scritti in modi diversi, date mancanti, unità di misura diverse per lo stesso articolo, note di credito e resi.</li></ul>
    </section>
    <section class="card"><h2>2. I calcoli, articolo per articolo</h2><ol class="calc">
      <li><b>Consumo</b>: domanda media al giorno, alla settimana e al mese degli ultimi 12 mesi, con la deviazione standard settimanale.</li>
      <li><b>Stagionalità</b>: per ogni mese si confronta la vendita media con quella dell'anno, sui 3 anni; un mese visto in un solo anno pesa meno. Si considerano anche i giorni della settimana (il sabato si vende meno, la domenica si è chiusi).</li>
      <li><b>Livello attuale e previsione</b>: media delle ultime 13 settimane "ripulita" dalla stagionalità, poi riproiettata sui mesi futuri. Così il trend recente è già incluso.</li>
      <li><b>Lead time</b>: media dei giorni tra ordine e arrivo nelle ultime 30 consegne del fornitore, arrotondata per eccesso; si può impostare per fornitore o per articolo.</li>
      <li><b>Scorta di sicurezza</b>: copre sia la variabilità delle vendite sia i ritardi del fornitore: SS = z × √(lead time × σ giornaliera² + domanda giornaliera² × σ lead time²), con z dal livello di servizio (95% → 1,645). Senza ritardi (σ lead time = 0) è la formula classica SS = z × σ × √lead time. Si può tornare alla formula classica da Fornitori e impostazioni.</li>
      <li><b>Punto di riordino</b>: ROP = domanda prevista nel lead time + SS.</li>
      <li><b>Scorta obiettivo</b>: ROP + domanda prevista fino all'ordine successivo (giorni tra ordini, di base 7).</li>
      <li><b>Quantità suggerita</b>: se giacenza + merce in arrivo ≤ ROP, scorta obiettivo − giacenza − in arrivo, arrotondata al multiplo della confezione e almeno al lotto minimo.</li>
      <li><b>Giorni di copertura</b>: quanti giorni dura la giacenza, consumandola giorno per giorno secondo la previsione.</li></ol>
      <h3>Casi particolari</h3><ul class="calc">
        <li><b>Domanda irregolare</b> (in media più di 1,32 settimane tra una vendita e l'altra): la media usa il metodo Croston-SBA e il punto di riordino è il quantile storico della domanda nel lead time, non la formula con σ, che con i picchi sottostima.</li>
        <li><b>Articoli nuovi</b> (meno di 12 settimane di vendite): media del periodo disponibile e stagionalità media della categoria; vengono segnalati come previsione incerta.</li>
        <li><b>Articoli fermi</b> (nessuna vendita da 6 mesi): segnalati come possibili obsoleti, mai riordinati.</li></ul>
      <h3>Stati</h3><ul class="calc">
        <li>${badge('rosso')} giacenza sotto la scorta di sicurezza, oppure giacenza (più gli arrivi previsti) che finisce prima che possa arrivare un nuovo ordine.</li>
        <li>${badge('arancio')} giacenza + merce in arrivo sotto il punto di riordino: è il momento di ordinare.</li>
        <li>${badge('verde')} sopra il punto di riordino.</li></ul>
      <p class="note"><b>Scelta da confermare</b>: la "scorta obiettivo" non era definita; qui è ROP + domanda fino all'ordine successivo. Se preferite un numero fisso di giorni di copertura per fornitore, si cambia in un punto.</p>
    </section>
    <section class="card"><h2>3. Per la versione con i dati veri</h2><ul class="calc">
      <li>Export dal gestionale delle righe di vendita e degli ordini a fornitore (data ordine e data arrivo), più la giacenza attuale e l'anagrafica con fornitore, lotto minimo e multiplo.</li>
      <li>Database SQLite su un piccolo server interno, avviabile con un comando, al posto dei dati nel browser: i calcoli restano gli stessi.</li>
      <li>Import periodico (anche automatico, ogni notte) dei nuovi movimenti.</li></ul>
      <p class="note">I test automatici dei calcoli sono nella pagina <a href="test.html">test.html</a>.</p></section>`);
}

/* ---------- eventi ---------- */
function onClick(e) {
  const go = e.target.closest('[data-go]');
  if (go && !e.target.closest('a, input, button')) { location.hash = go.dataset.go; return; }
  const bt = e.target.closest('[data-bt]'); if (bt) return showBTArt(bt.dataset.bt);
  const sort = e.target.closest('[data-sort]');
  if (sort) { const k = sort.dataset.sort; F.dir = F.sort === k ? -F.dir : 1; F.sort = k; return renderList(); }
  const el = e.target.closest('[data-a]'); if (!el) return;
  const a = el.dataset.a;
  if (a === 'print') window.print();
  if (a === 'xls-all') exportXLS(orderRows(), 'ordine_suggerito');
  if (a === 'xls-sup') exportXLS(orderRows(el.dataset.s), 'ordine_' + M.sup.get(el.dataset.s).name.replace(/\W+/g, '_'));
  if (a === 'xls-stock') exportXLS(M.compute().map((x) => ({ Codice: x.a.c, Descrizione: x.a.n, 'Unità': x.a.unit, Giacenza: M.stockOf(x.a.c), Stato: ST[x.r.status][1], Fornitore: x.s.name })), 'giacenze');
  if (a === 'place') {
    const sid = el.dataset.s, lines = M.compute().filter((x) => x.a.sup === sid && x.qty > 0).map((x) => ({ c: x.a.c, qty: x.qty }));
    if (!lines.length) return toast('Nessuna quantità da ordinare');
    if (!confirm(`Registrare l'ordine a ${M.sup.get(sid).name} (${lines.length} righe)? Le quantità passano in "in arrivo".`)) return;
    const id = M.placeOrder(sid, lines); toast(`Ordine ${id} registrato`); rerender();
  }
  if (a === 'art-reset') { delete M.U.art[el.dataset.c]; delete M.U.qty[el.dataset.c]; M.saveUser(); toast('Impostazioni ripristinate'); rerender(); }
  if (a === 'reset' && confirm('Azzerare giacenze modificate, impostazioni, ordini e import di questa demo?')) { M.resetUser(); BT = null; toast('Demo azzerata'); rerender(); }
}
function onChange(e) {
  const t = e.target;
  if (t.matches('.qin[data-c]')) {
    const c = t.dataset.c, v = Math.max(0, Math.round(+t.value || 0));
    const x = M.rowOf(c);
    if (v === x.r.suggested) delete M.U.qty[c]; else M.U.qty[c] = v;
    M.saveUser();
    const tr = t.closest('tr'); tr.querySelector(`[data-val]`).textContent = eur(v * x.a.value);
    const sid = x.a.sup, tot = M.compute().filter((y) => y.a.sup === sid).reduce((s, y) => s + y.qty * y.a.value, 0);
    const el = $(`[data-tot="${sid}"]`); if (el) el.textContent = eur(tot);
    $('#navCount').textContent = M.compute().filter((y) => y.qty > 0).length || '';
  }
  if (t.matches('[data-stock]')) {
    const v = +t.value;
    if (!(v >= 0)) return toast('Giacenza non valida');
    M.U.stock[t.dataset.stock] = { qty: v, at: M.todayISO, src: 'manuale' }; M.saveUser();
    toast('Giacenza aggiornata'); renderStock();
  }
  if (t.matches('.sin')) {
    const s = (M.U.sup[t.dataset.sup] ||= {}), k = t.dataset.k, v = +t.value;
    if (t.value === '' || !(v > 0)) delete s[k]; else s[k] = v;
    M.saveUser(); toast('Fornitore aggiornato'); rerender();
  }
  if (['fsup', 'fcat', 'fst', 'fti'].includes(t.id)) { F = { ...F, sup: $('#fsup').value, cat: $('#fcat').value, stato: $('#fst').value, tipo: $('#fti').value }; renderList(); }
  if (t.id === 'impFile' && t.files[0]) doImport(t.files[0], $('#impType').value).finally(() => { t.value = ''; });
}
function onInput(e) {
  if (e.target.id === 'fq') { F.q = e.target.value; renderList(); }
  if (e.target.id === 'gq') { GQ = e.target.value; renderStock(); const g = $('#gq'); g.focus(); }
}
document.addEventListener('submit', (e) => {
  const f = e.target; e.preventDefault();
  if (f.id === 'artForm') {
    const c = f.dataset.c, d = new FormData(f), ua = {};
    if (d.get('sl')) ua.sl = +d.get('sl');
    for (const k of ['lt', 'mult']) if (+d.get(k) > 0) ua[k] = +d.get(k);
    if (d.get('minLot') !== '' && +d.get('minLot') >= 0) ua.minLot = +d.get('minLot');
    if (Object.keys(ua).length) M.U.art[c] = ua; else delete M.U.art[c];
    const st = +d.get('stock'); if (st >= 0 && st !== M.stockOf(c)) M.U.stock[c] = { qty: st, at: M.todayISO, src: 'manuale' };
    delete M.U.qty[c]; M.saveUser(); toast('Salvato e ricalcolato'); rerender();
  }
  if (f.id === 'gForm') {
    const d = new FormData(f);
    M.U.settings = { ltVariability: d.get('ltVariability') === 'on', serviceLevel: +d.get('serviceLevel'), reviewDays: Math.max(1, +d.get('reviewDays') || 7), obsoleteDays: Math.max(30, +d.get('obsoleteDays') || 180), newDays: Math.max(14, +d.get('newDays') || 84) };
    M.saveUser(); toast('Impostazioni salvate'); rerender();
  }
  if (f.id === 'btForm') { const d = new FormData(f); runBacktest(+d.get('months'), +d.get('sl'), d.get('ltv') === 'on'); }
});
async function doImport(file, type) {
  const out = $('#impOut');
  try {
    const rows = await readFile(file);
    const r = M.importRows(type, rows, file.name);
    out.innerHTML = `<div class="impres ${r.errors.length ? 'err' : 'ok'}">${r.errors.length ? `<b>Import non eseguito</b><ul>${r.errors.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : `<b>✓ ${r.ok} righe importate</b>${r.skipped ? ` · ${r.skipped} scartate` : ''}${r.warnings.length ? `<ul>${r.warnings.slice(0, 12).map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}`}</div>`;
    if (!r.errors.length) { toast('Import completato: ricalcolo eseguito'); M.invalidate(); const keep = out.innerHTML; giacenze(); $('#impOut').innerHTML = keep; $('#impType').value = type; }
  } catch (err) {
    out.innerHTML = `<div class="impres err"><b>File non leggibile</b>: ${esc(err.message)}</div>`;
  }
}

boot().catch((err) => { $('#main').innerHTML = `<div class="loading">Impossibile caricare i dati: ${esc(err.message)}</div>`; });
