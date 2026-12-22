# Vokabla

Vokabla ist eine Firefox-Erweiterung für alle, die beim Lesen unbekannte Wörter
finden. Markiere ein Wort oder eine kurze Wendung auf einer Webseite oder tippe
es direkt im Popup ein – zum Beispiel aus einem Buch oder einer PDF-Datei.
Speichere es mit Satz und Quelle und lies es im Popup nach. Optional hältst du
eine Notiz fest und übst offene Wörter, bis sie sicher sitzen.

Die Oberfläche ist wie ein ruhiges Lesenotizbuch gestaltet: warmes Papierweiß,
Salbeigrün als Akzent, Serifenschrift für Wörter und Sätze und weiche Kanten.
Der Dunkelmodus folgt der Systemeinstellung. Alle Daten bleiben lokal.

| Auswahl-Fenster auf Webseiten | Wörterbuch im Popup |
| --- | --- |
| ![Auswahl-Fenster über einem markierten Wort](docs/preview-selection.png) | ![Vokabla-Popup mit gespeicherten Wörtern](docs/preview-popup.png) |
| **Üben im Popup** | **Wort manuell hinzufügen** |
| ![Übungsansicht im Popup](docs/preview-practice.png) | ![Wort manuell im Popup hinzufügen](docs/preview-add.png) |
| **Sicherung und Lernliste** | **Dunkelmodus** |
| ![Sicherungsseite mit JSON-Sicherung und Markdown-Lernliste](docs/preview-backup.png) | ![Vokabla im Dunkelmodus](docs/preview-dark.png) |

## Funktionen

### Aufnehmen

- **Auswahl-Fenster auf Webseiten:** Wort oder kurze Wendung markieren und im
  kleinen Vokabla-Fenster **Speichern** wählen. Ein Klick auf eine leere Stelle
  oder `Esc` schließt es. Scrollt die Auswahl aus dem sichtbaren Bereich,
  verschwindet das Fenster.
- **Belege sammeln:** Pro Wort merkt sich Vokabla bis zu drei Belege: Sätze mit
  Quelle oder auch nur eine Quelle, wenn du ein Wort ohne Satz einträgst. Ein
  neuer Beleg zu einem bekannten Wort wird ergänzt (**Weiterer Satz gespeichert**
  oder **Weitere Quelle gespeichert**). Ist derselbe Beleg schon da, meldet das
  Fenster **Schon im Wörterbuch**; sind bereits drei Belege gespeichert, **Schon
  3 Belege gespeichert**.
- **Mit Kontext:** Gespeichert werden der Satz um das Wort und die Seite als
  Quelle. Abkürzungen wie `z. B.` oder `d. h.` zerreißen den Satz nicht.
- **Nur Wörter:** Absätze oder ganze Sätze werden abgelehnt. Erlaubt sind bis zu
  vier Wörter ohne Satzzeichen; bei ungültiger Auswahl per `Alt+S` erscheint ein
  kurzer Hinweis.
- **Auch bei strenger CSP:** Das Auswahl-Fenster liegt in einem Shadow DOM. Kann
  die Seite keine eingebetteten Stile laden, nutzt Vokabla `adoptedStyleSheets`
  mit den Konstruktoren der Seite und sieht trotzdem richtig aus.
- **Tastatur:** Nach einer Tastaturauswahl holt `Tab` den Fokus ins Fenster,
  `Enter` speichert. `Alt+S` speichert eine aktuelle Markierung direkt. `Esc`
  schließt das Fenster und gibt den Fokus an die Seite zurück.
- **Fehler:** Schlägt das Speichern fehl, bietet das Fenster **Erneut versuchen**
  an. Bei vollem Wörterbuch oder ungültiger Auswahl erscheint eine klare
  Meldung.
- **Manuell hinzufügen:** Über das Plus in der Kopfzeile oder **Wort hinzufügen**
  im Leerzustand öffnet sich ein schlankes Formular. Pflicht ist nur das Wort
  oder die kurze Wendung; Satz, Quelle und Notiz sind optional. Als Quelle geht
  ein Text wie „Buch: Kapitel 3“ oder eine Web-Adresse. Eingaben wie
  `www.example.com` oder `example.com` werden automatisch zu einem
  `https://`-Link; ein Link wird im Eintrag anklickbar. Ungültige oder zu lange
  Links und Quellen melden sich direkt im Formular, statt still zu verschwinden.
  Neue Wörter erscheinen aufgeklappt ganz oben. Gibt es das Wort schon, ergänzt
  ein neuer Beleg den Eintrag; eine leere Notiz wird dabei gefüllt, eine
  vorhandene bleibt unverändert. Doppelte Sätze, die Grenze von drei Belegen und
  ein volles Wörterbuch melden sich direkt im Formular, ohne Eingaben zu
  verlieren. `Esc` oder **Abbrechen** führt zurück.

### Wörterbuch im Popup

- **Suchen und filtern:** Die Suche findet Wörter, Sätze, Notizen und Quellen.
  Die Reiter **Alle / Offen / Sicher** zeigen Trefferzahlen; bei aktiver Suche
  steht die Zahl der Treffer darüber. `/` springt in die Suche.
- **Karten:** Jede Zeile zeigt Wort, hervorgehobenen Satz, Quelle, Alter und bei
  Bedarf die Zahl weiterer Belege (getrennt nach Sätzen und reinen Quellen).
  Aufklappen zeigt Quelle mit Link, Notiz und alle weiteren Belege. Einzelne
  Belege lassen sich entfernen. **Kopieren** legt den Eintrag als Markdown-Text
  in die Zwischenablage – mit Wort, Notiz, Sätzen und Quellen.
- **Bearbeiten:** Wort, neuester Satz und Notiz lassen sich direkt in der Karte
  ändern. Eingaben werden geprüft (Wortgrenzen, 64/280/500 Zeichen); Fehler
  erscheinen direkt am Formular. `Esc` bricht ab.
- **Verwalten:** **Sicher** ist ein Schalter mit Häkchen. **Löschen** und das
  Entfernen von Belegen bieten **Rückgängig** an (10 Sekunden, auch mit
  `Strg`/`Cmd`+`Z`, solange die Meldung sichtbar ist). Der Fokus bleibt nach
  einer Aktion auf demselben Knopf oder rutscht zur nächsten sinnvollen Stelle.
- **Leer- und Fehlerzustände:** Ohne Wörter erklärt das Popup in drei Schritten,
  wie Vokabla funktioniert, und bietet den Weg zur Sicherung an. Fehler beim
  Laden zeigen **Erneut laden**.
- **Badge:** Das Symbol in der Symbolleiste zeigt die Anzahl gespeicherter
  Wörter.

### Üben

- **Üben** öffnet im Popup eine kurze Sitzung mit bis zu zehn offenen Wörtern.
- Je nachdem, ob ein Satz vorliegt, ergänzt du ein fehlendes Wort im Lückentext
  oder erinnerst dich an die Bedeutung. Danach deckst du die Lösung samt Notiz
  auf und bewertest mit **Noch offen** oder **Sicher** (Tasten `1` und `2`).
- Am Ende fasst eine Übersicht zusammen, wie viele Wörter sicher waren und wie
  viele noch offen sind. Es gibt kein SRS, keine Streaks und keine
  Benachrichtigungen.

### Sicherung

- Die Sicherungsseite liegt als eigene Tab-Seite (`/backup.html`) bei, weil
  Firefox das Aktions-Popup beim Öffnen eines Dateidialogs schließt.
- **Export:** Erstellt eine JSON-Datei (`vokabla-backup`, Version 2) mit allen
  Wörtern, Status, Notizen, Sätzen und Quellen. Der Dateiname enthält das Datum.
  Daneben erstellt **Lernliste als Markdown** eine lesbare Datei
  (`vokabla-lernliste-YYYY-MM-DD.md`), nach **Offen** und **Sicher** gruppiert,
  mit Notizen, Sätzen und Quellen. Sie eignet sich für Notiz-Apps oder zum
  Ausdrucken und ist keine Sicherung zum Wiederherstellen.
- **Import:** Datei per Drag-and-drop oder Dateiauswahl wählen. Vor dem
  Zusammenführen zeigt die Seite eine Vorschau: neue Wörter, ergänzte Wörter,
  Unverändertes, hinzugekommene Belege (Sätze oder Quellen), Notizen und
  übernommene **Sicher**-Status sowie Warnungen zu ungültigen oder doppelten
  Einträgen.
- **Zusammenführen ohne Überschreiben:** Neue Wörter kommen dazu; vorhandene
  Wörter werden ergänzt. Pro Wort bleiben die drei neuesten Belege. Eine Notiz
  wird nur übernommen, wenn noch keine da ist; **Sicher** gewinnt gegenüber
  **Offen**. Die Grenze von 500 Wörtern verdrängt nichts. Eine ungültige Datei
  ändert nichts; es gibt keine Teilimporte.
- Nach dem Einlesen aktualisiert sich das Popup automatisch. Die Sicherungsseite
  bleibt auch in der Gegenrichtung aktuell: Änderungen aus anderen Tabs
  erscheinen sofort in Übersicht und Vorschau, und vor dem Export liest sie den
  aktuellen Stand.

### Grenzen und Datenmodell

- bis zu **500 Wörter**
- Wort oder Wendung: bis **64 Zeichen**, höchstens **4 Wörter**
- bis **3 Belege** pro Wort (Satz und/oder Quelle), Satz bis **280 Zeichen**
- Notiz: bis **500 Zeichen**

Die gespeicherten Daten liegen als Version-2-Objekt
`{ version: 2, entries }` unter dem Schlüssel `vocab` in
`browser.storage.local`. Ältere Version-1-Daten werden beim Lesen migriert.
Der Hintergrundprozess bleibt der einzige Schreiber; Popup und Inhalts-Skript
schicken Änderungen als Nachrichten mit Antwort-Umschlag und bekommen
Fehlercodes zurück. Nur wenn kein Empfänger erreichbar ist, greifen sie direkt
auf den Speicher zu.

## Datenschutz und Berechtigungen

- `storage`: speichert das Wörterbuch lokal.
- Inhalts-Skript auf `http://*/*` und `https://*/*`: zeigt das Auswahl-Fenster
  und liest nur die aktuell markierte Stelle samt umgebendem Satz.
- Keine Verbindung ins Internet, kein Konto, keine Synchronisierung, keine
  Analyse. Die Quelle wird nur als Titel und URL gespeichert und im Popup als
  Link angeboten.

Auf internen Seiten wie `about:` oder auf Seiten, auf denen Firefox Erweiterungen
blockiert (zum Beispiel `addons.mozilla.org`), erscheint das Auswahl-Fenster
nicht.

## Voraussetzungen

- **Firefox 140 oder neuer** (Manifest-`strict_min_version`: 140.0; geprüft mit
  Firefox 162.0.2)
- **[Bun](https://bun.sh)** 1.3 oder neuer für Installation, Build und Tests
  (geprüft mit Bun 1.3.14)
- Git zum Klonen des Repositories

## Installation

```sh
git clone https://github.com/qwew4059-pixel/vokabla.git
cd vokabla
bun install
bun run build
```

### In Firefox laden

1. `about:debugging#/runtime/this-firefox` öffnen.
2. **Temporäres Add-on laden…** klicken.
3. `.output/firefox-mv2/manifest.json` auswählen (alternativ
   `.output/vokabla-0.1.0-firefox.zip`).

Das temporäre Add-on bleibt bis zum Neustart von Firefox aktiv. Für eine
dauerhafte Installation muss das Paket über addons.mozilla.org signiert werden;
`bun run zip` erzeugt dafür `.output/vokabla-0.1.0-firefox.zip`.

## Konfiguration und Umgebungsvariablen

Vokabla braucht **keine Umgebungsvariablen**, keine `.env`-Datei und keinen
Server. Die Erweiterung läuft vollständig im Browser.

- Manifest, Berechtigungen, Browserziel und Gecko-ID stehen in
  [`wxt.config.ts`](wxt.config.ts).
- Version und Skripte stehen in [`package.json`](package.json).
- Die `.gitignore` schließt `.env` und `.env.*` aus; `.env.example` wäre für
  künftige lokale Werkzeuge erlaubt. Aktuell gibt es keine solchen Werte.

## Nutzung und Befehle

| Befehl | Zweck |
| --- | --- |
| `bun run dev` | WXT-Entwicklungsserver mit automatischem Neuladen starten |
| `bun run build` | Firefox-Build nach `.output/firefox-mv2` erzeugen |
| `bun run zip` | ZIP-Paket für die Signierung nach `.output/` erzeugen |
| `bun run typecheck` | WXT-Typen vorbereiten und TypeScript prüfen |
| `bun test` | Automatische Tests ausführen |

Nach dem Laden in Firefox: Wort auf einer Webseite markieren und im
Auswahl-Fenster **Speichern** wählen oder das Popup über das Symbol in der
Symbolleiste öffnen. Dort lassen sich Wörter suchen, filtern, bearbeiten, üben
und sichern.

### Tastatur

| Taste | Wirkung |
| --- | --- |
| `Alt`+`S` | aktuelle Markierung direkt speichern |
| `Tab` nach Tastaturauswahl | Fokus ins Auswahl-Fenster holen; `Enter` speichert |
| `Esc` | Auswahl-Fenster schließen, Bearbeiten oder Hinzufügen abbrechen, in der Suche zuerst die Suche leeren, sonst Üben beenden |
| `/` | Suche im Wörterbuch fokussieren |
| `1` / `2` | Übungswort nach dem Aufdecken als **Noch offen** / **Sicher** bewerten |
| `Strg`/`Cmd`+`Z` | letzte Aktion rückgängig machen, solange die Meldung sichtbar ist |

## Projektstruktur

```text
entrypoints/
  background.ts        Badge und einziger Schreibzugriff auf den Speicher
  content.ts           Auswahl-Fenster auf Webseiten (Shadow DOM, CSP-Fallback)
  popup/               Wörterbuch, Hinzufügen, Bearbeiten, Kopieren, Üben
  backup/              Sicherungsseite mit Export, Importvorschau und Zusammenführen
lib/
  vocab.ts             Datenmodell v2, Migration, Validierung, Filtern, Textextraktion
  storage.ts           Speicherzugriff und Nachrichten-Fallback
  storage-protocol.ts  Nachrichten mit Antwort-Umschlag und Fehlercodes
  errors.ts            VocabError mit festen Fehlercodes
  backup.ts            Sicherungsformat, Parser und Zusammenführen
  markdown.ts          Lernliste und Einträge als Markdown
  practice.ts          Auswahl der Übungswörter, Lückentext
  design-tokens.css    Hell-/Dunkel-Tokens für alle Flächen
  base.css             gemeinsame Grundstile für Popup und Sicherungsseite
  content-bubble.css   Stile des Auswahl-Fensters
tests/                 Tests für Datenmodell, Sicherung, Markdown, Üben, Protokoll
docs/                  Vorschaubilder für diese README
public/icon/           Erweiterungssymbole
wxt.config.ts          Manifest, Berechtigungen und Firefox als Zielbrowser
```

## Tests und Qualitätssicherung

`bun test` deckt Datenmodell und Migration, Validierung (auch beim Import),
Quellen-Prüfung, Satzbelege, Notizen, Sicherungsformat und Zusammenführen,
Markdown-Ausgabe, Übungshelfer und das Speicherprotokoll ab (55 Tests).
`bun run typecheck` prüft zusätzlich auf ungenutzte Variablen und Importe;
`bun run build` und `bun run zip` laufen ohne Fehler.

Die Oberflächen wurden mit Firefox 162.0.2 (Headless, temporäres Add-on,
WebDriver) auf lokalen Testseiten durchgespielt. Geprüft wurden: heller und
dunkler Modus, Seite mit strenger CSP, Auswahl-Fenster mit Speichern per Klick
und `Alt+S`, Hinweis bei ungültiger Auswahl, `Esc`, Scrollen, Popup mit Suche,
Filtern, Aufklappen, Bearbeiten samt Fehlerzustand, Statuswechsel, Löschen mit
Rückgängig, Üben bis zur Abschlussübersicht, manuelles Hinzufügen (neue Wörter,
Text-, Link- und automatisch ergänzte `https://`-Quelle, ungültige Links,
doppelte Wörter, Notizregeln, Beleglimit, volles Wörterbuch mit 500 Wörtern
samt Fokusführung), Kopieren in die Zwischenablage, Sicherung mit JSON- und
Markdown-Export, Import ungültiger Dateien und Wörter, Vorschau, Zusammenführen,
Bearbeiten importierter Wörter, Live-Aktualisierung zwischen Tabs, Fokusführung
sowie schmale Breiten (Popup 317 px, Sicherungsseite 317 und 250 px) und 500
Wörter im Popup.

Nicht in einer echten Symbolleisten-Popup-Hülle geprüft: automatische
Popup-Höhe, nativer Dateidialog und Drag-and-drop; die Datei wurde über das
Dateifeld gewählt. Die Textauswahl im Test wurde per Bereich und Zeigerereignis
gesetzt, nicht per echtem Mausziehen; der Kopieren-Knopf und die Zwischenablage
wurden mit echtem Klick und echtem Auslesen geprüft.

## Lizenz und Mitwirken

Dieses Projekt steht unter der **MIT-Lizenz**. Siehe [`LICENSE`](LICENSE).

Beiträge sind willkommen: Öffne für Fehler oder Wünsche ein Issue oder reiche
einen Pull Request mit kleiner, klar beschriebener Änderung ein. Bitte vorher
lokal prüfen:

```sh
bun install
bun test
bun run typecheck
bun run build
```

Bitte halte die Oberflächentexte auf Deutsch, vermeide neue Berechtigungen oder
Netzwerkzugriffe ohne klare Begründung und committe keine Secrets oder
`.env`-Dateien. Commits folgen dem Stil von Conventional Commits
(`feat:`, `fix:`, `docs:`, `chore:`).
