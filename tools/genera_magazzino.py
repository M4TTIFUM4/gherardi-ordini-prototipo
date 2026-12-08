"""Genera lo storico SIMULATO di 3 anni per la demo "Riordino magazzino".

Gli articoli (codice, descrizione, categoria, unità, confezione, prezzo, foto) sono
quelli veri del catalogo locale (data/catalog.json). Vendite, acquisti, fornitori,
lead time e giacenze sono INVENTATI con un modello realistico:

- domanda giornaliera con stagionalità (turismo in Valtellina, estate per bevande e
  monouso, Natale per i dolci), trend annuo, giorni della settimana, festività;
- articoli regolari, a domanda irregolare, nuovi e fermi da mesi;
- una gestione degli acquisti "a occhio" come quella di oggi (ordine quando la merce
  sembra poca, senza stagionalità), con ritardi dei fornitori: genera rotture di stock
  realistiche, che il backtest della demo confronta con il calcolo proposto.

Le vendite registrate sono solo quelle evase: nei giorni di rottura la domanda persa
non compare, come succede nei dati veri.

Uso: python tools/genera_magazzino.py   ->  magazzino/data/dati.json
"""
import datetime as dt
import json
import math
import os
import random

random.seed(20261208)
START = dt.date(2023, 12, 8)
END = dt.date(2026, 12, 7)          # ultimo giorno con dati
N = (END - START).days + 1
DAYS = [START + dt.timedelta(i) for i in range(N)]

cat = json.load(open('data/catalog.json', encoding='utf-8'))
LINE = {l['id']: l['name'] for l in cat['lines']}
SECT = {s['id']: s['name'] for l in cat['lines'] for s in l['sectors']}

# ---------- fornitori (nomi generici: sono simulati) ----------
SUPPLIERS = [
    ('F01', 'Fornitore Pasta e Riso', 6, 1.5, 0),
    ('F02', 'Fornitore Conserve', 7, 2.0, 1),
    ('F03', 'Molino Farine', 4, 1.0, 2),
    ('F04', 'Fornitore Latticini e Uova', 2, 0.6, 0),
    ('F05', 'Fornitore Carni e Salumi', 3, 0.8, 3),
    ('F06', 'Fornitore Dolciario', 8, 2.5, 1),
    ('F07', 'Fornitore Bevande', 5, 1.5, 2),
    ('F08', 'Fornitore Drogheria e Oli', 6, 1.8, 3),
    ('F09', 'Fornitore Monouso e Carta', 9, 3.0, 0),
    ('F10', 'Fornitore Detergenza', 7, 2.0, 4),
    ('F11', 'Fornitore Attrezzature', 14, 4.0, 2),
]
SUP_BY_LINE = {
    'Pasta': 'F01', 'Riso, Cereali e Legumi Secchi': 'F01', 'Conserve': 'F02', 'Farine': 'F03',
    'Latticini': 'F04', 'Uova e Ovoprodotti': 'F04', 'Carni Fresche': 'F05', 'Salumi': 'F05', 'Pesce': 'F05',
    'Dolci e Preparati': 'F06', 'Frutta Secca': 'F06', 'Pane e Sostitutivi': 'F06', 'Bevande': 'F07',
    'Drogheria Alimentare': 'F08', 'Oli e Aceti': 'F08', 'Grassi Vegetali e Animali': 'F08',
    'Monouso': 'F09', 'Igiene e Pulizia': 'F10', 'Attrezzature Professionali': 'F11',
}
SUP = {s[0]: {'id': s[0], 'name': s[1], 'lt': s[2], 'ltsd': s[3], 'day': s[4]} for s in SUPPLIERS}

# ---------- scelta di 200 articoli ----------
QUOTA = {'Conserve': 22, 'Monouso': 18, 'Igiene e Pulizia': 14, 'Dolci e Preparati': 18, 'Drogheria Alimentare': 14,
         'Attrezzature Professionali': 6, 'Farine': 14, 'Pasta': 18, 'Latticini': 16, 'Bevande': 12, 'Carni Fresche': 8,
         'Oli e Aceti': 8, 'Salumi': 7, 'Pesce': 5, 'Frutta Secca': 5, 'Pane e Sostitutivi': 5,
         'Riso, Cereali e Legumi Secchi': 5, 'Uova e Ovoprodotti': 3, 'Grassi Vegetali e Animali': 2}
pool = [p for p in cat['products'] if p.get('img') and p['p'] > 0 and LINE[p['l']] in QUOTA]
chosen = []
for line, n in QUOTA.items():
    cand = sorted([p for p in pool if LINE[p['l']] == line], key=lambda p: p['n'])
    step = len(cand) / n
    chosen += [cand[int(i * step)] for i in range(min(n, len(cand)))]
assert len(chosen) == 200, len(chosen)

UL = {'CO': 'colli', 'NR': 'pz', 'CF': 'conf.', 'PZ': 'pz', 'KG': 'kg', 'LT': 'lt'}


def unit_value(p):
    f = {'L': p['cc'], 'C': 1, 'P': p['cp'], 'K': p['cw']}
    return p['p'] * f.get(p['du'], 1) / f.get(p['bu'], 1)


# ---------- stagionalità ----------
TOURISM = [1.18, 1.15, 1.05, 0.98, 0.92, 0.98, 1.22, 1.32, 1.0, 0.92, 0.86, 1.12]  # Valtellina
CAT_SEASON = {
    'Bevande': [0.7, 0.72, 0.85, 1.0, 1.15, 1.35, 1.6, 1.6, 1.15, 0.9, 0.75, 0.9],
    'Monouso': [0.85, 0.85, 0.95, 1.05, 1.15, 1.25, 1.4, 1.45, 1.1, 0.95, 0.85, 1.1],
    'Dolci e Preparati': [0.9, 0.95, 1.05, 1.2, 0.95, 0.85, 0.85, 0.85, 0.95, 1.05, 1.25, 1.75],
    'Frutta Secca': [0.8, 0.8, 0.9, 1.0, 0.9, 0.85, 0.85, 0.85, 0.95, 1.1, 1.4, 1.9],
    'Drogheria Alimentare': [1.25, 1.2, 1.05, 0.95, 0.85, 0.8, 0.8, 0.85, 0.95, 1.05, 1.2, 1.3],
    'Carni Fresche': [1.0, 0.95, 0.95, 1.0, 1.0, 1.05, 1.1, 1.1, 1.0, 1.05, 1.0, 1.2],
}
HOLIDAYS = {(1, 1), (1, 6), (4, 25), (5, 1), (6, 2), (8, 15), (11, 1), (12, 8), (12, 25), (12, 26)}
WEEKDAY = [1.15, 1.05, 1.1, 1.05, 1.2, 0.45, 0.0]


def gamma_poisson(mean, k):
    if mean <= 0:
        return 0
    lam = random.gammavariate(k, mean / k)
    # Poisson con il metodo di Knuth per medie piccole, normale per medie grandi
    if lam > 40:
        return max(0, int(round(random.gauss(lam, math.sqrt(lam)))))
    L, p, n = math.exp(-lam), 1.0, 0
    while True:
        p *= random.random()
        if p <= L:
            return n
        n += 1


def round_up(q, mult):
    return int(math.ceil(q / mult) * mult) if q > 0 else 0


articles, sales_out, purchases, stock_out, true_lost = [], {}, [], {}, 0
kinds = ['regolare'] * 150 + ['irregolare'] * 26 + ['nuovo'] * 12 + ['fermo'] * 12
random.shuffle(kinds)
po_counter = 1000

for p, kind in zip(chosen, kinds):
    line = LINE[p['l']]
    sup = SUP[SUP_BY_LINE[line]]
    du = p['du'] if p['du'] in p['u'] else next(iter(p['u']))
    ulabel = UL.get(p['u'].get(du, ''), 'pz')
    val = round(unit_value(p), 2)
    mult = int(p['cc']) if du == 'C' and p['cc'] > 1 else 1
    if du == 'K':
        mult = 1
    min_lot = mult * (2 if sup['id'] in ('F09', 'F10') and mult > 1 else 1)
    # domanda media giornaliera (nelle unità di vendita), più alta per gli articoli economici
    base = random.lognormvariate(math.log(max(0.6, 18 / (val ** 0.55 + 1))), 0.6)
    if kind == 'irregolare':
        base *= 0.6
    trend = random.uniform(-0.18, 0.25)                  # variazione annua
    season = CAT_SEASON.get(line, [1] * 12)
    disp = random.uniform(1.5, 4)
    start_i, stop_i = 0, N
    if kind == 'nuovo':
        start_i = N - random.randint(40, 110)
    if kind == 'fermo':
        stop_i = N - random.randint(230, 420)
    # domanda "vera" (non visibile nei dati: serve solo per simulare le rotture)
    demand = [0] * N
    p_irr = random.uniform(0.05, 0.14)
    for i, d in enumerate(DAYS):
        if i < start_i or i >= stop_i or (d.month, d.day) in HOLIDAYS:
            continue
        w = WEEKDAY[d.weekday()]
        if w == 0:
            continue
        years = (i - N) / 365
        m = base * TOURISM[d.month - 1] * season[d.month - 1] * w * (1 + trend) ** years
        if kind == 'nuovo':
            m *= min(1.0, 0.4 + (i - start_i) / 40)
        if kind == 'irregolare':
            if random.random() < p_irr:
                demand[i] = max(1, gamma_poisson(m / p_irr, 1.2))
        else:
            demand[i] = gamma_poisson(m, disp)
    # ---------- gestione acquisti di oggi, "a occhio" ----------
    k_art = random.uniform(1.0, 1.6)       # quanto "prudente" è chi ordina questo articolo
    cover_days = random.uniform(18, 34)
    avg0 = sum(demand[max(start_i, 0):max(start_i, 0) + 60]) / 60 or base * 0.5
    stock = round_up(avg0 * cover_days, mult) if kind != 'nuovo' else 0
    open_po, sales, recs = [], [0] * N, []
    for i, d in enumerate(DAYS):
        # arrivi
        for po in [x for x in open_po if x['recv'] == i]:
            q = po['qty'] if random.random() > 0.05 else round_up(po['qty'] * 0.75, mult)
            stock += q
            po['qrecv'] = q
            open_po.remove(po)
        if i >= start_i - 7 and (kind != 'fermo' or i < stop_i - 30) and d.weekday() == sup['day'] and (d.month, d.day) not in HOLIDAYS:
            past = sales[max(0, i - 28):i]
            rate = (sum(past) / 28) if sum(past) > 0 else max(avg0, base * 0.5)
            on_order = sum(x['qty'] for x in open_po)
            if stock + on_order < rate * (sup['lt'] + 7) * k_art or (kind == 'nuovo' and i < start_i + 3 and not open_po):
                qty = max(min_lot, round_up(rate * cover_days * random.uniform(0.8, 1.25), mult))
                lt = max(1, round(random.gauss(sup['lt'], sup['ltsd'])))
                if random.random() < 0.08:
                    lt += random.randint(3, 10)              # ritardo del fornitore
                po_counter += 1
                po = {'id': po_counter, 'ord': i, 'recv': i + lt, 'qty': qty, 'qrecv': 0}
                open_po.append(po)
                recs.append(po)
        sold = min(stock, demand[i])
        true_lost += demand[i] - sold
        sales[i] = sold
        stock -= sold
    stock_out[p['c']] = stock
    sales_out[p['c']] = sales
    for po in recs:
        purchases.append([p['c'], po['id'], po['ord'], po['recv'] if po['recv'] < N else -1,
                          po['qty'], po['qrecv'] if po['recv'] < N else 0, po['recv']])
    articles.append({
        'c': p['c'], 'n': ' '.join(p['n'].split()), 'cat': line, 'sector': SECT[p['s']], 'img': p['img'],
        'unit': ulabel, 'value': val, 'mult': mult, 'minLot': min_lot, 'sup': sup['id'], 'pack': p['cc'],
    })


def enc(arr):
    """Codifica compatta: numeri separati da virgola, sequenze di zeri come 'zN'."""
    out, z = [], 0
    for v in arr:
        if v == 0:
            z += 1
            continue
        if z:
            out.append(f'z{z}' if z > 1 else '0')
            z = 0
        out.append(str(v))
    if z:
        out.append(f'z{z}' if z > 1 else '0')
    return ','.join(out)


os.makedirs('magazzino/data', exist_ok=True)
data = {
    'meta': {'start': START.isoformat(), 'end': END.isoformat(), 'days': N, 'simulated': True,
             'note': 'Articoli dal catalogo Gherardi; vendite, acquisti, fornitori e giacenze simulati.'},
    'suppliers': [{'id': s['id'], 'name': s['name'], 'reviewDays': 7} for s in SUP.values()],
    'articles': articles,
    'sales': {c: enc(v) for c, v in sales_out.items()},
    # [codice, n. ordine, giorno ordine, giorno arrivo (-1 = non ancora arrivato), q.tà ordinata, q.tà arrivata, arrivo previsto]
    'purchases': purchases,
    'stock': stock_out,
}
json.dump(data, open('magazzino/data/dati.json', 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
sold = sum(sum(v) for v in sales_out.values())
print(f"{len(articles)} articoli, {N} giorni ({START} - {END})")
print(f"righe vendita (giorno x articolo con vendite): {sum(1 for v in sales_out.values() for x in v if x)}")
print(f"ordini fornitore: {len(purchases)}, ancora aperti: {sum(1 for x in purchases if x[3] < 0)}")
print(f"unità vendute: {sold}, domanda persa per rotture: {true_lost} ({true_lost / (sold + true_lost):.1%})")
print('tipi:', {k: kinds.count(k) for k in set(kinds)})
print('dimensione file:', os.path.getsize('magazzino/data/dati.json') // 1024, 'KB')
