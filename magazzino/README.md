# Gherardi · Riordino magazzino (demo)

Web app che dice, articolo per articolo, **quando** e **quanto** ordinare per non restare senza merce.

> **Demo con dati simulati.** Gli articoli (codici, descrizioni, categorie, confezioni, prezzi di listino, foto) sono quelli veri del catalogo Gherardi. Vendite, acquisti, fornitori, lead time e giacenze sono **generati** da `tools/genera_magazzino.py`, perché gli export del gestionale non sono ancora disponibili. Nulla è collegato al gestionale.

## Avvio

Serve solo Python (nessuna installazione di pacchetti). Doppio clic su `avvia.bat` in questa cartella, oppure:

```bash
python -m http.server 5174
```

e apri <http://localhost:5174/>. La demo è anche pubblicata su GitHub Pages, nella cartella `magazzino/` del sito.

## Pagine

| Pagina | Cosa fa |
| --- | --- |
| Dashboard | Articoli 🔴 a rischio rottura, 🟠 da ordinare ora, 🟢 ok; irregolari, nuovi e fermi |
| Da ordinare | Righe raggruppate per fornitore, quantità modificabili, export Excel, stampa/PDF, "Segna come ordinato" (la merce passa in arrivo) |
| Articoli | Ricerca e filtri per codice, descrizione, fornitore, categoria, stato, tipo |
| Scheda articolo | Grafico vendite/acquisti/previsione, stessi mesi nei 3 anni, giacenza ricostruita e proiettata, tutti i calcoli con i numeri, impostazioni dell'articolo |
| Giacenze e import | Modifica manuale e import CSV/Excel di giacenze, vendite, nuovi ordini, arrivi |
| Fornitori e impostazioni | Livello di servizio, lead time, giorni tra ordini, soglie per articoli nuovi e fermi |
| Backtest | Ultimi 6 o 12 mesi rigiocati con il metodo, confronto con la gestione reale e tra scenari |
| Come funziona | Dati usati, controlli, formule, scelte da confermare |

Le modifiche (giacenze, impostazioni, ordini, import) restano nel browser di chi usa la demo; "Azzera tutte le modifiche" le cancella.

## Importare nuovi dati

In **Giacenze e import** scegli il tipo di file e caricalo (CSV o Excel, prima riga = intestazioni). Esempi pronti in `esempi/`.

| Tipo | Colonne |
| --- | --- |
| Giacenze | `codice`, `giacenza` |
| Vendite / scarichi | `data`, `codice`, `quantita` (negativa = reso) |
| Nuovi ordini a fornitore | `codice`, `quantita`, `data prevista arrivo` (facoltativa: altrimenti oggi + lead time) |
| Merce arrivata | `codice`, `quantita` (aumenta la giacenza e chiude gli ordini aperti) |

Il separatore (`;` `,` tab), i numeri con virgola decimale e le date `gg/mm/aaaa` vengono riconosciuti da soli. I codici vengono ripuliti da spazi e maiuscole; codici sconosciuti, quantità non valide e giacenze negative vengono segnalati e scartati.

## Come funzionano i calcoli

Tutto è in `js/engine.js`, con funzioni senza interfaccia usate da app, test e backtest. Per ogni articolo, con i soli dati fino a oggi:

1. **Consumo**: domanda media giornaliera, settimanale e mensile degli ultimi 12 mesi e deviazione standard settimanale.
2. **Stagionalità**: indice per mese calcolato sui 3 anni (un mese visto in meno anni pesa meno), più l'effetto del giorno della settimana.
3. **Livello e trend**: media delle ultime 13 settimane destagionalizzata, riproiettata sui mesi futuri.
4. **Lead time**: media dei giorni ordine → arrivo nelle ultime 30 consegne del fornitore; impostabile per fornitore o articolo.
5. **Scorta di sicurezza**: considera anche i ritardi del fornitore, `SS = z × √(LT·σ² + d²·σ_LT²)`, con z dal livello di servizio (default 95% → 1,645) e σ_LT la deviazione standard dei lead time storici del fornitore. Con σ_LT = 0 (o disattivando l'opzione in Fornitori e impostazioni) torna la formula classica `SS = z × σ_giornaliera × √LT`. Se il lead time è impostato a mano, σ_LT vale 0.
6. **Punto di riordino**: `ROP = domanda prevista nel lead time + SS`.
7. **Scorta obiettivo**: `ROP + domanda prevista fino all'ordine successivo` (giorni tra ordini, default 7).
8. **Quantità suggerita**: se giacenza + in arrivo ≤ ROP, `scorta obiettivo − giacenza − in arrivo`, arrotondata per eccesso al multiplo e almeno al lotto minimo.
9. **Giorni di copertura**: giorni in cui la giacenza viene consumata dalla previsione, giorno per giorno.

**Casi particolari**
- *Domanda irregolare* (intervallo medio tra settimane con vendite > 1,32): media con Croston-SBA, punto di riordino dal quantile storico della domanda nel lead time.
- *Nuovi* (< 12 settimane di vendite): media del periodo e stagionalità media della categoria, segnalati come previsione incerta.
- *Fermi* (nessuna vendita da 6 mesi): segnalati come possibili obsoleti, mai riordinati.

**Stati**: 🔴 giacenza sotto la scorta di sicurezza o che finisce prima che possa arrivare un nuovo ordine; 🟠 giacenza + in arrivo ≤ ROP; 🟢 sopra il ROP.

## Test e backtest

- `test.html`: 72 test su formule, casi particolari, stagionalità, assenza di dati futuri nei calcoli, giacenza ricostruita, import e ricalcolo indipendente su articoli dello storico. Aprilo con l'app avviata.
- **Backtest** (pagina dell'app): ogni settimana ricalcola i parametri con i soli dati precedenti, ogni giorno controlla il punto di riordino; gli ordini arrivano con i lead time reali del periodo. La gestione reale è ricostruita all'indietro dalla giacenza attuale. Nei giorni in cui il magazzino reale era a zero si usa la domanda prevista, perché le vendite registrate la sottostimano.

## Dati

`data/dati.json` contiene anagrafica, vendite giornaliere (formato compatto), ordini a fornitore e giacenze. Si rigenera con:

```bash
python tools/genera_magazzino.py
```

(dalla cartella principale del progetto).

## Per la versione con i dati veri

- Export dal gestionale: righe di vendita, ordini a fornitore con data ordine e data arrivo, giacenza attuale, anagrafica con fornitore, lotto minimo e multiplo.
- Analisi della qualità dei dati veri: codici duplicati, unità di misura diverse, resi e note di credito, date mancanti.
- Database SQLite e piccolo server interno avviabile con un comando; i calcoli di `engine.js` restano gli stessi.
- Da confermare: definizione della scorta obiettivo.
