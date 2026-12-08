# Gherardi · Sito e area ordini (prototipo)

Restyling del sito vetrina `gherardi.so` e del portale B2B `ordini.gherardi.so`: pagine statiche, senza dipendenze, con dati locali.

## Avvio

Doppio clic su `avvia.bat` (richiede Python), oppure:

```bash
python -m http.server 5173 --bind 127.0.0.1
```

Poi apri <http://localhost:5173/> (sito) oppure <http://localhost:5173/ordini.html> (area ordini, accesso `admin` / `admin`).

## Cosa contiene

| Percorso | Contenuto |
| --- | --- |
| `index.html`, `css/site.css`, `js/site.js` | Sito vetrina: chi siamo, prodotti, consegna, partner, news, lavora con noi, contatti |
| `ordini.html` | Area riservata (app ordini) |
| `css/style.css` | Grafica responsive (desktop, tablet, mobile) |
| `js/app.js` | Login, catalogo, filtri, carrello, storico ordini |
| `js/search.js` | Motore di ricerca con priorità nome → categoria → descrizione |
| `data/catalog.json` | Catalogo locale: 2.955 prodotti, 21 linee, 84 settori |

## Dati

- Il catalogo è una copia locale dell'assortimento, estratta in sola lettura il 13/11/2026. I prezzi sono quelli del listino dell'utente usato per l'analisi.
- Le foto del sito vetrina (sede, magazzino, furgoni, icone, marchi, loghi partner, news) sono caricate da `gherardi.so/wp-content/uploads/`: il prototipo non ne contiene copie.
- Le foto prodotto sono caricate dal portale attuale (`ordini.gherardi.so/files/img_art/`); senza rete compare un'icona di categoria.
- Carrello e ordini restano nel browser (`localStorage`). **Nessun ordine viene trasmesso a Gherardi.**

## Ricerca

Ogni termine cercato viene valutato su quattro livelli, in quest'ordine:

1. **Parola principale del nome** (es. «Penne rigate Barilla» per `penne`) e codice articolo.
2. **Categoria merceologica**: tutti i prodotti della linea/settore corrispondente (es. linea Pasta per `pasta`).
3. **Parola secondaria nel nome**: «Brodo pasta carne», «Sugo per pasta».
4. **Descrizione**.

In più: singolari/plurali italiani (`pomodoro` ↔ `pomodori`), ricerca per prefisso mentre si digita, tolleranza ai refusi (`spagheti`), più parole in AND (`farina 00`).

## Da fare per la versione reale

- Autenticazione vera lato server (qui il controllo è nel browser, solo dimostrativo).
- Collegamento al gestionale per listini per cliente, disponibilità, invio ordini, storico.
- Panieri tematici del portale attuale (Hotel, Pizzeria, Gastronomia, Pasticceria, Senza glutine) e promozioni con date.

## Palmare di magazzino (demo)

`palmare.html` simula il palmare per la preparazione degli ordini; funziona da iPhone e Android (su iPhone: Condividi → Aggiungi a Home per aprirlo a tutto schermo).

- **Dati**: `data/palmare.json`, 100 articoli presi dal catalogo e 3 ordini di prova (Pompucci, I Tigli, Tinello). Si rigenera con `python tools/genera_palmare.py`.
- **Lettura EAN**: fotocamera del telefono (BarcodeDetector su Android, ZXing su iPhone), lettore laser del palmare in modalità tastiera con suffisso Invio, inserimento a mano o simulazione.
- **EAN**: gli articoli senza EAN reale hanno un EAN interno di prova (prefisso 20). Gli articoli a peso variabile usano etichette EAN 21 + PLU + peso in grammi.
- **Scadenze**: lotti in ordine FEFO, residuo minimo per cliente (freschi/secchi), blocco dei lotti scaduti, avviso e forzatura annotata sotto il minimo.
- **Pesi**: righe a pezzi (ogni etichetta è un pezzo) o a kg (tolleranza ±10%), bilancia simulata.
- `etichette.html`: codici a barre di prova da aprire sul PC e inquadrare col telefono.
- I progressi restano nel browser del dispositivo; nulla viene inviato al gestionale.

## Riordino magazzino (demo)

La cartella `magazzino/` contiene la demo che calcola quando e quanto ordinare (dashboard, lista da ordinare per fornitore, scheda articolo, import, backtest). Vendite e acquisti sono simulati: dettagli in `magazzino/README.md`.
