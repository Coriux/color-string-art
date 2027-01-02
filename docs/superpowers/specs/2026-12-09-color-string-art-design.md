# Farbige String Art – Design

Stand: 09.12.2026 · Status: Entwurf zur Freigabe

## 1. Absicht und Warum

Chris hat vor Jahren ein Schwarz-Weiß-Fadenbild gespannt (Fahrradfelge, 288 Pins, ein durchgehender schwarzer Faden, ~3,5 km, Anleitung per Web-App mit Sprachausgabe). Seitdem besteht die Idee, dasselbe **in Farbe** zu machen.

Ziel ist ein **Werkzeug für Chris selbst**: Er wählt ein Bild (aktuelle Kandidaten: Clownfisch, Wal, bunter Vogel), das Tool berechnet pro Garnfarbe eine Pin-Folge, zeigt eine ehrliche Vorschau und führt ihn anschließend per Sprachausgabe durchs Spannen. Kein Produkt für Dritte – aber generisch genug, dass jedes Bild funktioniert, und als öffentliches Repo unter GitHub `Coriux`.

Erfolg = Chris hängt ein farbiges Fadenbild an die Wand, das so aussieht wie die Vorschau, und hat sich beim Spannen nicht verzählt.

## 2. Ziele, Nicht-Ziele, Anti-Ziele

**Ziele**
- Beliebiges Bild laden, quadratischen/kreisförmigen Ausschnitt wählen.
- **Wichtigkeits-Pinsel**: Chris malt grob über das Motiv; dort wird die Abweichung stärker gewichtet, der Rest darf einfacher/blasser werden.
- **Garn-Bibliothek**: hinterlegte Fadenfarben (Default ca. 20 gängige Nähgarnfarben), editierbar (Name, Farbwert, optional Hersteller/Farbnummer). Das Tool schlägt pro Bild 3–6 Farben aus der Bibliothek vor; Chris kann Farben fixieren, ausschließen oder hinzufügen.
- **Gemeinsame Farbsimulation (Ansatz B)** als Rechenkern (Details §5).
- **Vorschau** in Tageslicht-Ansicht, plus pro Farbe: Linienzahl und Garnlänge in Metern.
- **Spann-Modus** mit Sprachausgabe (Details §6).
- Projekt speichern/laden (inkl. berechneter Folgen und Spann-Fortschritt), Export/Import als JSON-Datei.

**Nicht-Ziele (vorerst)**
- LED-Vorschau (LED sitzt in der Felge hinter der Fadenebene; Fäden wirken dann dunkler). Bewusst später.
- Hosting als Produkt, Accounts, SEO, Werbung, Mehrsprachigkeit.
- Andere Rahmenformen als Kreis; mehrere Rahmen gleichzeitig.
- Fest verdrahtetes CMYK. Farben kommen immer aus der Garn-Bibliothek.

**Anti-Ziele (wäre ein Fehlschlag, auch wenn es technisch läuft)**
- Eine Vorschau, die schöner aussieht als das reale Ergebnis.
- Verlorener Spann-Fortschritt (Tab zu, Akku leer, Browser-Update).
- Ansagen, die nicht zur physischen Nummerierung der Felge passen.

## 3. Rahmenbedingungen (physisch)

| Parameter | Wert (Default, im Tool einstellbar) |
|---|---|
| Rahmen | Fahrradfelge, Ø 630 mm, kreisförmig |
| Pins | 288 (Abstand ≈ 6,9 mm) |
| Untergrund | weißer Karton hinter den Fäden → Weiß kostet keinen Faden |
| Garn | Kone Overlockgarn 40/2 (120), Polyester, ≈ 0,22 mm Ø, 4.570 m je Kone |
| Nageldurchmesser | Default 2 mm (Drahtstift DIN 1152, 2 × 40 mm; einstellbar) |
| Pin-Nummerierung | einstellbar: Start 0 oder 1, Lage von Pin 0, Zählrichtung |
| Erwarteter Garnbedarf | 3–6 km gesamt, verteilt auf mehrere Farben |

Der weiße Karton liegt einige Zentimeter hinter der Fadenebene; eine LED in der Felge kann ihn von der Seite beleuchten. Für die Berechnung zählt ausschließlich die Tageslicht-Ansicht.

## 4. Ansätze (entschieden: B)

| | Ansatz | Abwägung |
|---|---|---|
| A | Bild in Farbebenen zerlegen, je Ebene der klassische Schwarz-Weiß-Greedy-Algorithmus | Schnell gebaut, aber Farben wissen nichts voneinander; Überdeckung ignoriert. **Im Spike verworfen**: weiße Streifen des Clownfischs verschwinden. |
| **B** | **Gemeinsame Farbsimulation**: ein simuliertes Farbbild auf weißem Grund; jeder Schritt wählt über alle Farben hinweg die Linie, die die Abweichung zum Ziel am stärksten senkt; Reihenfolge der Ebenen, Fadenstärke und Überdeckung sind modelliert | Vorschau ≈ Realität; mehr Rechenaufwand. **Gewählt.** Spike: Fischform und Streifen klar erkennbar mit ~2,3 km Faden. |
| C | Globale Optimierung aller Linien, danach zu Fäden verketten | Theoretisch optimal, aber langsam/komplex; Vorteil schrumpft, weil je Farbe ein durchgehender Faden nötig ist. Verworfen. |

Referenz-Repos (nur Ideen, kein Code übernommen): `halfmonty/StringArtGenerator` (MIT, Greedy Schwarz-Weiß), `fjzll/StringArtGeneratorLili` (React/TS-Port desselben Algorithmus, keine Lizenzdatei).

## 5. Rechenkern (Ansatz B)

**Modell**
- Simulationsraster ca. 400–600 px über den Kreis (Builder wählt nach Performance). Ein Faden deckt pro Pixel den Anteil `a = Fadenbreite / Pixelgröße` ab (bei 400 px ≈ 0,14).
- Je Farbe `k` und Pixel eine Fadenzahl `n_k`; Deckung `c_k = 1 − (1 − a)^n_k`.
- `n_k` zählt die Fadenlänge im Pixel, nicht nur die Berührung (seit 02.01.2027): Ein Faden trägt je berührtem Pixel `f = Länge / max(|dx|, |dy|)` bei (waagerecht/senkrecht 1, 45° √2), `n_k` ist daher gebrochen. Vorher galten schräge Fäden als bis zu 29 % zu hell, der Solver bevorzugte waagerechte/senkrechte Sehnen (Streifen, Geisterbilder). Solver, Deckungskennzahl und Vorschau rechnen identisch.
- Ebenen-Reihenfolge = Spann-Reihenfolge. Default: hell → dunkel (dunkle Farben liegen oben). Chris kann sie ändern.
- Komposition in linearem RGB über weißem Hintergrund: unten beginnend `C = C·(1 − c_k) + Farbe_k·c_k`.
- Inkrementelle Bewertung einer Kandidatenlinie auf Ebene `k` (aus dem Spike, funktioniert):
  `ΔC = Oben_k · (Farbe_k − Unter_k) · a · (1 − c_k)`, mit `Unter_k` = Komposit der Ebenen darunter, `Oben_k` = Durchlässigkeit der Ebenen darüber. Gewinn = Fehlerreduktion über die Pixel der Linie.

**Ablauf**
- Je Farbe ein durchgehender Faden mit eigener aktueller Pin-Position.
- Jeder Schritt: für jede Farbe alle gültigen Ziel-Pins bewerten (Mindestabstand Default 20 Pins, kein direktes Zurück), beste (Farbe, Linie) wählen, Simulation aktualisieren.
- Abbruch, wenn keine Linie mehr Gewinn bringt oder Linien-/Meter-Budget erreicht.
- Fehlerbewertung (seit 02.01.2027): Standard für neue Projekte ist OKLab (wahrnehmungsnah, Dunkles und Kontrast bleiben erhalten); lineares RGB bleibt unter „Advanced“ wählbar. Gespeicherte Projekte behalten ihre Metrik.
- Farbgewicht: Im OKLab-Fehler zählen Farbunterschiede (a/b) fünffach: Fehler = ΔL² + 5 · (Δa² + Δb²), ohne Regler (Ausnahme: 15-fach mit „Vivid colors“, siehe Abschnitt 15). Ohne Gewicht gewinnt Schwarz auch in hellen, gesättigten Flächen (Himmel, Blüten), und helle Farben bekamen bis 2 km keine Linie. Reine Schwarz-/Grau-Paletten auf Weiß sind davon unberührt, weil ihre Mischung keinen Farbanteil hat.
- Fadenziel (seit 02.01.2027, unter „Advanced“ als „Thread target“): neue Projekte rechnen bis 2 km Gesamtfaden (vorher 5 km). Der Lauf endet am Ziel oder früher, falls keine Linie mehr Gewinn bringt; danach lässt sich der Faden per Regler ohne Neuberechnung kürzen.

**Lehren aus dem Spike (müssen umgesetzt werden)**
- **Wahrnehmungsnähere Fehlerbewertung** als reines lineares RGB (Spike: Ergebnis zu blass, Orange kam kaum vor, Schwarz wurde als Allzweck-Abdunkler verbraucht). Ansatz z. B. Fehler in einem wahrnehmungsnahen Farbraum (OKLab o. ä.) oder vorab weichgezeichnete Vergleichsbasis. Konkrete Wahl: Builder, mit Vergleichsbildern belegt.
- **Wichtigkeits-Maske** als Pixelgewicht im Fehler.
- **Optionales Budget je Farbe** (v. a. Schwarz begrenzen).
- **Palettenvorschlag aus der Garn-Bibliothek**, nicht frei aus dem Bild (Spike: feste Garnfarben deutlich besser als k-means).
- **Nagelseite / Wickelrichtung**: Pins als Nagel mit Durchmesser modellieren; Linien setzen tangential an der linken/rechten Seite an. Daraus ergibt sich die angesagte Wickelrichtung (im/gegen Uhrzeigersinn). Die Folge muss physisch wickelbar sein.

**Performance**: Python-Spike brauchte 4–10 min. Ziel im Browser: ≤ 2–3 min für ein komplettes Bild, Berechnung im Web Worker mit Fortschrittsanzeige und Live-Vorschau, abbrechbar.

## 6. Spann-Modus

Muss sich an der alten Web-App orientieren, die gut funktioniert hat, und sie erweitern:

- Nächste Pin-Nummer + Wickelrichtung per Sprachausgabe (deutsche Stimme des Browsers) auf Tastendruck (Leertaste) **und** großer Tipp-Fläche (Tablet neben der Felge).
- **Block-Ansage**: einstellbar, wie viele Zahlen am Stück (1, 5, 10, frei) und in welchem Tempo (Pause zwischen Zahlen).
- **Zurück**-Taste wiederholt den letzten Schritt.
- **Lesezeichen** setzen/anspringen.
- **Auto-Speichern** des Fortschritts nach jedem Schritt (lokal im Browser) – Anti-Ziel „Fortschritt verloren“.
- **Farbwechsel-Ansage**: „Orange fertig. Jetzt Schwarz, Start bei Pin 143.“ – wartet auf Bestätigung.
- Anzeige: aktuelle Farbe (n/K), Schritt x/y, Pin, Wickelrichtung, Mini-Vorschau mit bereits gespannten Linien.

```
 ┌──────────────────────────────────────────┐
 │  Farbe 2/4: ORANGE    Schritt 412 / 1.180│
 │        ▶  143   ↻ im Uhrzeigersinn       │
 │  [Leertaste] weiter   [←] zurück   [B] 🔖│
 │  Block: 10 Zahlen · Tempo: 1,2 s         │
 └──────────────────────────────────────────┘
```

## 7. Bedienablauf

1. Bild laden → Ausschnitt (Kreis) wählen.
2. Optional: Anpassen, darin „Portrait prep“ (Motiv freistellen, grauer Hintergrund, Kontur, siehe §12).
3. Optional: Wichtigkeits-Pinsel über das Motiv.
4. Farben: Vorschlag aus Garn-Bibliothek prüfen/anpassen, Reihenfolge prüfen.
5. Berechnen (Live-Vorschau, Fortschritt) → Ergebnis mit Metern je Farbe; bei Bedarf Parameter ändern und neu rechnen.
6. Projekt speichern → Spann-Modus.

## 8. Technische Entscheidungen (Claudes Calls, korrigierbar)

- **Lokale Web-App**: TypeScript + Vite, React für die UI, Rechenkern framework-frei in einem Web Worker (typed arrays).
- **Sprachausgabe**: Web Speech API (`speechSynthesis`), deutsche Stimme.
- **Speicherung**: IndexedDB für Projekte, Garn-Bibliothek und Fortschritt; JSON-Export/-Import.
- **Bereitstellung**: öffentliches Repo `Coriux/color-string-art` (Name vorgeschlagen), MIT-Lizenz, automatisch über GitHub Pages veröffentlicht → auch auf Tablet/Handy neben der Felge nutzbar. Keine Server-Komponente.
- **Tests**: Unit-Tests für Geometrie, Komposition, inkrementelle Bewertung (gegen volle Neuberechnung), Gültigkeit/Wickelbarkeit der Folgen, Pin-Nummerierung; Vergleichsbilder (Clownfisch-Testbild aus dem Spike, gemeinfrei: Wikimedia „Common clownfish.jpg“) als Regressionsreferenz.

## 9. Dem Builder überlassen

- Exakte Fehlermetrik und Rasterauflösung (mit Vergleichsbildern belegen).
- Algorithmus für den Palettenvorschlag aus der Bibliothek.
- Default-Inhalt der Garn-Bibliothek (~20 Farben).
- Datenstrukturen, Worker-Protokoll, UI-Layout im Detail.
- Pinsel-Umsetzung (Größe, Stärke, Radierer).

## 10. Festlegungen nach Builder-Review

Aus dem Gespräch beantwortet:
- **Wickelrichtung ist eine Eigenschaft je Schritt** (wie in der alten App): Ansage „Pin 143, im Uhrzeigersinn“ heißt, der Faden wird an Pin 143 in dieser Richtung um den Nagel gelegt und läuft von dort zum nächsten Pin.
- **Simulation immer in physischer Ebenen-Reihenfolge**, unabhängig davon, in welcher Reihenfolge der Greedy Linien auswählt (so im Spike umgesetzt): Ebenen werden getrennt gezählt (`n_k`), `Unter_k`/`Oben_k` je Pixel aus der festen Reihenfolge abgeleitet und nach jeder Auswahl auf den Pixeln der Linie aktualisiert. Eine Linie in einer unteren Ebene „weiß“, dass später darüber gespannt wird.
- **Alte App ist nicht verfügbar**; §6 ist die Spezifikation.

Claudes Calls (korrigierbar):
- **Nagelseite**: Der Algorithmus wählt je Schritt frei zwischen beiden Wickelrichtungen am Ziel-Pin (Kandidaten = Pin × Richtung). Linien setzen tangential am Nagel an; der kurze Bogen um den Nagel wird ignoriert (verdeckt, < 2 mm). Pixel-Listen je (Pin, Seite)-Paar werden vorberechnet.
- **Pin-Nummerierung & Ausrichtung**: Einstellung über eine Felgengrafik: Pin 0 anklicken, Zählrichtung wählen, Start 0/1. „Oben“ im Bild = oben an der aufgehängten Felge, Ansicht von vorne, keine Spiegelung. Die Spann-Vorschau zeigt die Nummerierung zur Kontrolle.
- **Zurück** geht einen Schritt zurück und sagt ihn erneut an; eine laufende Block-Ansage wird per Taste angehalten/fortgesetzt; „Zurück“ während eines Blocks stoppt den Block.
- **Budgets**: optionales Gesamtbudget (Linien oder Meter) plus optionale Obergrenze je Farbe. Ist eine Farbe am Limit, rechnen die anderen weiter. Jede Farbe ist genau ein durchgehender Faden; der Startpin wird vom Algorithmus gewählt und angesagt.
- **Persistenz**: versioniertes JSON-Schema (`schemaVersion`), enthält Ausgangsbild (verkleinert), Maske, Parameter, Palette, Folgen, Fortschritt und Lesezeichen. IndexedDB lokal; beim Spannen zusätzlich Hinweis/Knopf „Sicherung exportieren“.
- **Wichtigkeits-Maske**: multiplikatives Pixelgewicht (Default 1, Pinsel bis z. B. 4, Radierer zurück auf 1, optional „unwichtig“ bis 0,25). Keine Sperrzonen.
- **Garn-Farbwerte**: Default-Bibliothek mit Katalog-Näherungen; je Farbe überschreibbar (Farbwähler oder Pipette aus einem Foto des Garns).

Von Chris entschieden:
- **Zielgerät Spann-Modus: MacBook/Laptop** (Chrome oder Safari auf macOS), Weiterschalten per Tastatur. Tablet-Bedienung ist kein Ziel; eine große Klickfläche reicht. Bildschirm wach halten (Wake Lock, falls verfügbar).
- **Kalibrierung**: Chris liefert ein Foto seines fertigen Schwarz-Weiß-Bildes (plus, falls vorhanden, die von ihm nachbearbeitete Vorlage). Damit werden sichtbare Fadenbreite/Deckung und Kontrast des Modells abgeglichen, bevor Farbe dazukommt. Die Vorlage wurde damals manuell kontrastverstärkt, ist also nicht 1:1 das Rechen-Input – Abgleich daher über Gesamtwirkung (Helligkeit/Deckung je Bereich), nicht pixelgenau.

**Erste Messung am Foto des alten Bildes (Yoda-Porträt, 3,5 km schwarz, 09.12.2026):**
- Fadenfläche/Kreisfläche = 3,5 km × 0,22 mm / (π · 0,315²) ≈ 2,5. Gleichmäßig verteilt ergäbe das laut Modell 92 % Deckung.
- Gemessen (relativ zum hellsten Karton im Bild): mittlere Deckung ≈ 80 %, Median-Helligkeit ≈ 10 %, nur ~5 % der Fläche heller als 68 %.
- Das passt zum Modell (0,22 mm, Deckung `1 − (1 − a)^n`): Greedy konzentriert Fäden in dunklen Bereichen, dort sättigt die Deckung, daher liegt der Mittelwert unter 92 %. Die Fadenbreite 0,22 mm bleibt als Default.
- **Folgerung für Farbe:** Das alte Bild ist sehr dicht. Bei Farbe muss der weiße Karton sichtbar bleiben, sonst vermatschen die Farben. Ziel-Garnmenge eher **2–3,5 km gesamt**, nicht mehr als beim Schwarz-Weiß-Bild. Das Tool zeigt die mittlere Deckung als Kennzahl an.
- Der Karton wirkt im Foto deutlich dunkler/wärmer als der Tisch (Schatten, Kunstlicht). Die Hintergrundfarbe ist deshalb ein einstellbarer Parameter (Default Weiß, ideal per Pipette aus einem Tageslichtfoto).
- Das Foto ist privat und kommt **nicht** ins öffentliche Repo, außer Chris gibt es frei.

## 11. Spike-Artefakte

Wegwerf-Prototyp (Python/numpy) und Vergleichsbilder liegen nur temporär im Session-Scratchpad und werden nicht übernommen. Erkenntnisse sind in §4 und §5 eingeflossen.

## 12. Porträt-Vorbereitung mit automatischer Freistellung (02.01.2027)

Ziel: den Look der alten Yoda-Vorlage (grauer Hintergrund, weiche dunkle Kontur, lokaler Kontrast, leicht malerisch geglättet) ohne Photoshop in der App erzeugen. Die Galerie-Runden 3–5 haben gezeigt, dass diese Vorbereitung Katze, Einstein, Van Gogh, Mae Jemison und den weißen Bart deutlich lesbarer macht.

**Bedienung (Schritt „Adjust“, Karte „Portrait prep“ oben)**
- Schalter an → beim ersten Mal Nachfrage „Download subject detection (98 MB, once)?“. Danach Fortschrittsbalken, „Finding subject…“, dann die Regler.
- Voreinstellungen: Portrait, Animal, Painting. Einzeln überschreibbar: Hintergrundgrau (0–255, Standard 108), Kontur (0–100 %), lokaler Kontrast (0–100), Glättung (Off/Light/Strong = 0/1/2 bilaterale Durchgänge).
- „Correct subject“: Pinsel mit Add/Remove auf dem Rohbild (Hintergrund abgedunkelt), z. B. für einen Ast, Stock oder eine fehlende Pfote.
- „Mark subject as important“ (Standard an): Motiv plus ein schmaler Saum für die Kontur bekommen im Wichtigkeits-Pinsel Gewicht 4 (wichtig). Der Fokusmodus wird dabei nicht eingeschaltet; ist er an, gelten wie bisher alle normalen Pixel als 0,25. Die Markierung wird nur neu gesetzt, wenn sich Maske, Ausschnitt oder Schalter ändern, nie durch das Öffnen eines Projekts. Von Hand gemalte Striche (Important, Unimportant, Eraser) bleiben dabei immer erhalten, auch im Motiv. Bereiche, die aus dem Motiv fallen, und das Ausschalten verlieren nur die automatische Markierung. „Reset all“ im Pinsel löscht Striche und Markierung bis zur nächsten Änderung.
- „Detect again“, „Remove downloaded model (98 MB)“ und „About subject detection“ (Quellen, Lizenzen).
- PNG mit echter Transparenz: Der Alphakanal wird vor dem Einfärben auf Weiß als Motivmaske übernommen, kein Download nötig (auch auf dem Handy).
- „Detect again“ behält Einstellungen und Pinselkorrekturen, die während des Laufs gemacht werden; frühere Korrekturen ersetzt die neue Maske.
- Schalter an, aber noch kein Motiv (z. B. Projekt während der ersten Erkennung verlassen): In Adjust, Brush, Colors und Compute steht ein Hinweis, dass das Originalfoto verwendet wird, mit „Detect subject“ und „Switch off portrait prep“.
- Schlägt die Aufbereitung fehl, erscheint ein Hinweis mit „Try again“ und „Switch off portrait prep“.
- Wird eine Erkennung fertig, während gerechnet wird, läuft die Berechnung weiter. Das Ergebnis trägt den Fingerabdruck der Eingaben beim Start und gilt danach als veraltet.
- iPads, die sich als Mac ausgeben, werden an den Touchpunkten erkannt und wie ein Tablet behandelt.
- Handy, Tablet oder Gerät mit < 4 GB Speicher (`navigator.deviceMemory`): klarer Hinweis statt Absturz, Schalter aus. Fehler (Speicher, Netz, Browser) erscheinen als Hinweis, der Schalter geht zurück auf aus.

**Freistellung**
- Modell: BiRefNet-lite (ZhengPeng7, MIT) als 512×512-ONNX-Export `studioludens/birefnet-lite-512`, `onnx/model_fp16.onnx`, Revision `962e67969ec6acec9c19fab76acee4f5e22e990c` fest in der URL, 98.484.532 Byte, SHA-256 `eff9216bb2f9d3f023d9c2b7196845a7485739ab1f231593633e4d2344ffc516` (gleich der LFS-Angabe bei Hugging Face).
- Läuft in einem eigenen Worker. `onnxruntime-web` (MIT) wird erst dort per dynamischem Import geladen: WebGPU, wenn der Browser einen Adapter mit `shader-f16` liefert, sonst WASM mit einem Thread (GitHub Pages kann keine COOP/COEP-Header setzen). Die WASM-Dateien liefert der Vite-Build unter `/color-string-art/assets/` aus.
- Download mit Fortschritt, Speicherung im Cache API (`csa-models-v1`, Schlüssel = gepinnte URL), vorher `navigator.storage.persist()`. Unvollständige Downloads oder solche mit falscher Prüfsumme werden verworfen; auch das gespeicherte Modell wird vor jeder Nutzung geprüft und bei Abweichung neu geladen.
- Scheitert die Erkennung mit WebGPU, wird sie einmal mit WASM wiederholt, mit dem schon geladenen Modell.
- Ausgabe: Sigmoid, skaliert auf die Maskengröße (max. 1.024 px lange Seite, gleiche Proportionen wie das Quellbild).
- Gemessen im Chrome auf dem M1 Pro: Download plus Erkennung beim ersten Mal ca. 15 s, danach 9–13 s (WebGPU und WASM).

**Aufbereitung (`src/domain/portraitPrep.ts`, Port von `prep-r5.ts` und `decontaminate-r3.ts`)**
- Arbeitsgröße = Ausschnitt, min. Simulationsauflösung, max. 1.000 px; danach wie bisher `cropToTarget` auf die Simulationsauflösung.
- Schritte: Kantenfarben entfärben (F = (I − (1 − α)·B)/α mit lokal geschätztem Hintergrund) → maskierte bilaterale Glättung (σ 0,4 % des Ausschnitts, σ-Farbe 0,08) → lokaler Kontrast auf der Luma (große Unschärfemaske σ 4 %, Stärke Wert/100; Detail σ 0,6 %, Stärke Wert/140) → Lichter-Schutz (weiches Abrollen je Kanal, Portrait 0,5, Animal 0,8, Painting 0,5) → Komposit auf Grau → dunkles Konturband aus dem weichgezeichneten Alpha.
- Voreinstellungen: Portrait = Kontrast 60, Kontur 55 %, Strong; Animal = 45, 45 %, Light; Painting = 40, 40 %, Light; Grau überall 108. Die Galerie-Werte (Kontrast 70, ohne Lichter-Schutz) ließen Hundefell und weißen Bart ausfressen.
- Große Weichzeichner (σ > 3 px) laufen als fünffacher Boxfilter; der Vergleich mit der Galerie-Fassung bleibt im Test innerhalb von ±2 Stufen.
- Läuft in einem zweiten Worker. Die teure Glättung wird zwischengespeichert, solange Bild, Maske, Ausschnitt und Glättungsstufe gleich bleiben; Grau, Kontur und Kontrast rechnen dann in ca. 0,3–0,5 s neu (gemessen bei 1.000 px). Der erste Lauf mit Glättung „Strong“ dauert je nach Rechner 1–5 s. Nur die jeweils neueste Anfrage zählt.
- Pinsel, Farbvorschlag und Berechnung nutzen das aufbereitete Bild (plus die normalen Anpassungen darüber). Solange es noch nicht fertig ist, zeigen diese Schritte „Preparing portrait…“.

**Projektdatei**
- Neue optionale Felder: `subjectMaskPng` (Graustufen-PNG als Data-URL, am Quellbild ausgerichtet, nicht am Ausschnitt, damit ein neuer Ausschnitt kein neues Modell braucht) und `portraitPrep` (`enabled`, `preset`, `backgroundGray`, `outlineStrength`, `localContrast`, `smoothing`, `markSubjectImportant`). `parseProject` ergänzt fehlende Einstellungen (aus) und prüft Wertebereiche.
- `paintedMaskPng` (welche Pixel von Hand gemalt wurden) und `subjectMarkKey` (Maske, Ausschnitt und Auflösung der gesetzten Markierung, leer = keine). Fehlen sie in älteren Projekten, gelten die gespeicherten Gewichte; alles, was von der erwarteten automatischen Markierung abweicht, zählt als gemalt. Ein „Important“-Strich innerhalb des Motivs ist dort nicht von der Markierung zu unterscheiden.
- Sekundärer Fingerabdruck (R16): enthält die Vorbereitung nur, wenn sie aktiv ist (an und Maske vorhanden), dann mit Hash der Maske; `markSubjectImportant` zählt nicht direkt (wirkt über die Pinselmaske). Alte Projekte und ausgeschaltete Vorbereitung behalten ihren Fingerabdruck; jede Änderung an aktiver Vorbereitung oder Maske markiert das Ergebnis als veraltet.
- Export/Import und IndexedDB speichern beide Felder mit; das Modell selbst liegt nur im Cache API.

**Offen / später**
- Handy-Unterstützung der Freistellung (vorerst nur Rechner).
- Optional das schärfere 1.024-Modell (nur WebGPU, 115 MB).
- Eigener Spiegel des Modells bei Hugging Face, falls das Fremd-Repo verschwindet.

## 13. Klassik-Modus „Classic black & white“ (02.01.2027)

Ziel: Chris' Algorithmus von 2019 (Yoda-Bild) als eigene Option in der App, exakt wie damals. Galerie-Runde 5 hat gezeigt: altes Skript plus Porträt-Vorbereitung liegt bei den meisten Motiven auf 5★, etwa gleichauf mit der korrigierten App.

**Bedienung**
- Schritt „Colors“, Karte „Mode“: „Color (layered)“ oder „Classic black & white“, darunter „Classic uses one black thread on a white board; each line goes where the picture is darkest.“
- Klassik: Faden fest Schwarz (`#151515`, Bibliothekseintrag „Black“), Hintergrund fest Weiß, beides nur angezeigt. Farbvorschlag, Schalter „Vivid colors“ und Bibliothek sind ausgeblendet. Zurück auf „Color“ stellt Palette, Hintergrund und Farbbudgets von vorher wieder her (gemerkt in `layeredPalette`).
- Schritt „Compute“ zeigt „Mode: Classic black & white“ bzw. „Mode: Color (layered)“. Unter „Advanced“ bleibt nur das Fadenziel (Hinweis: der Klassik-Lauf legt immer das volle Ziel); Farbabgleich und Budgets je Farbe sind im Klassik-Modus ausgeblendet.
- Pinsel (Wichtigkeit) und Fokusmodus wirken im Klassik-Modus nicht auf die Linienwahl, nur auf die Deckungskennzahl. Das entspricht dem Original.

**Algorithmus (`src/engine/classic.ts`)**
- Eingang: das vorbereitete Ziel (Ausschnitt, Anpassungen, Porträt-Vorbereitung) in linearem RGB bei der Simulationsauflösung, bilinear auf 500 px gebracht (so wie damals 500 px zu 288 Pins), je Kanal zurück nach sRGB-Byte, Grau mit den OpenCV-Gewichten (Festkomma 4899/9617/1868 ≫ 14). Außerhalb des Kreises weiß.
- Pins wie im Original: Radius 500/2 − 0,5, Koordinaten abgerundet, Pin 0 auf 3 Uhr, im Uhrzeigersinn.
- Je Schritt alle Ziel-Pins mit Versatz `minPinGap` … `Pins − minPinGap − 1` prüfen (kleine Asymmetrie wie im Original), die letzten 20 gewählten Pins sind gesperrt. Bewertung = Summe des Rest-Dunkels über `d = int(Länge)` gleichmäßig verteilte Abtastpunkte (doppelte Punkte zählen doppelt, dadurch winkelrichtig), Gewinner = erster Höchstwert.
- Danach je berührtem Pixel (einmal) 15 von 255 abziehen, Rest ohne Begrenzung (darf negativ werden). Start an Pin 0.
- Ende: am Fadenziel des Projekts, gemessen mit der App-Fadenlänge (Kontaktpunkte am Nagel plus halber Umschlag); kein „kein Gewinn“-Stopp. Sicherheitsgrenze 20.000 Linien („Line limit reached“). Bei 2 km sind es je nach Motiv ca. 3.600–3.900 Linien.
- Laufzeit 1–2 s für 2 km (Node, Pearl Earring und Eisvogel); Fortschritt alle 50 Linien, abbrechbar wie der Farb-Solver.

**Pins und Wickelrichtung**
- Bei Pinzahlen, die durch 4 teilbar sind, rechnet der Kern exakt in der Original-Geometrie; App-Pin = (Klassik-Pin + Pins/4) mod Pins (288 Pins: Klassik 0 = App 72 auf 3 Uhr). Sonst startet die Klassik-Geometrie bei 12 Uhr und App-Pin = Klassik-Pin.
- Wickelrichtung je Pin wie in Chris' alter Web-App: offener Haken, der Faden dreht am Nagel in die Richtung, in die er ohnehin abbiegt. Liegt der nächste Pin gegen den Uhrzeigersinn näher am aktuellen als der vorige, wird gegen den Uhrzeigersinn gewickelt, sonst im Uhrzeigersinn (`openHookDirection` in `src/engine/geometry.ts`). So kreuzen sich ankommender und abgehender Faden am Nagel nicht; mit der jeweils anderen Richtung täten sie es (beides im Test).
- Die Regel rechnet mit der Lage am Reifen (von vorne gesehen), nicht mit den Pin-Beschriftungen. Nummerierung, Startpin und Pinzahl ändern die Richtung daher nicht.
- Start-Pin und letzter Pin haben keinen Vorgänger bzw. Nachfolger und stehen fest auf „im Uhrzeigersinn“. Nach dem Kürzen behält der neue letzte Pin seine Richtung aus der vollen Folge.
- Die Richtung ändert nur, auf welcher Nagelseite der Faden sitzt: Die Pinfolge bleibt gleich, die Länge je Linie ändert sich im Millimeterbereich. Fadenziel, Meter und Schieberegler rechnen mit den endgültigen Richtungen. Beispiel Pearl Earring, 2 km: 51 % im, 49 % gegen den Uhrzeigersinn.
- Klassik-Ergebnisse, die vor dieser Regel berechnet wurden, sind durchgehend „cw“; „Recompute“ setzt die Richtungen.
- Die Vorschau zeichnet dieselben Sehnen wie das Klassik-Raster (Test: ≥ 99 % der Klassik-Pixel liegen höchstens 2 px neben einer Vorschau-Linie; Abweichung durch Nagelradius und Pixelraster, < 2,5 mm).
- Ergebnis ist ein normales Ein-Faden-Ergebnis (`lineOrder` nur 0), daher funktionieren Längen-Schieberegler, Spann-Modus, Fortschritt und Archiv unverändert.

**Projektdatei**
- Neues optionales Feld `engine: 'layered' | 'classic'` (fehlend = layered) und `layeredPalette` (Palette, Hintergrund, Budgets vor dem Wechsel). Export/Import und IndexedDB speichern beides.
- Fingerabdruck des Ergebnisses (R16-Logik): enthält `engine` nur bei „classic“. Alte Projekte behalten ihren Fingerabdruck; ein Wechsel des Modus markiert das Ergebnis als veraltet („Colors, background, mode or rim changed – please recompute.“).

**Goldener Test**
- `tests/fixtures/classic-synthetic.png` ist ein synthetisches Graustufenbild (500 px, Verlauf, Scheibe mit zwei hellen Punkten, Ring, schräger Balken, Schachbrett unten), erzeugt mit numpy. `classic-synthetic-expected.json` ist die Ausgabe des unveränderten Original-Skripts (Python 3.12, numpy 2.6, OpenCV 5.1) auf diesem Bild: 3.501 Pins. Der Test verlangt Gleichheit Pin für Pin.
- Das Original-Skript und das Yoda-Bild sind privat und liegen nicht im Repo.

## 14. Faden nachträglich verlängern und Vorschau im Blick (02.01.2027)

**„Add thread“ im Schritt „Compute“**
- Unter dem Längen-Schieberegler: Auswahl „+250 m“, „+500 m“ (Standard), „+1 km“ und Knopf „Add thread“.
- Neues Fadenziel = aktuell verwendete Fadenlänge (gerundet) plus Auswahl; es wird als „Thread target“ gespeichert, das Feld unter „Advanced“ zeigt den neuen Wert, das Maximum des Schiebereglers wächst mit.
- Der Solver setzt vom aktuellen Ergebnis aus fort: die vorhandenen Linien werden in `lineOrder`-Reihenfolge nachgespielt (Farb-Solver: LayerStack, Vorgänger-Pin, Meter; Klassik: Rest-Dunkel und gesperrte letzte 20 Pins), danach geht es greedy weiter bis zum neuen Ziel. In der Klassik bekommt der bisher letzte Pin dabei seine Wickelrichtung passend zur ersten neuen Linie, alle anderen Linien bleiben unverändert. Beim Farb-Solver bleibt der „kein Gewinn“-Stopp. Ein gekürztes Ergebnis wird ab der gekürzten Länge verlängert.
- Bei einem Lauf, der am Fadenziel endete, ist die Fortsetzung Pin für Pin identisch mit einem frischen längeren Lauf (Test: 1 km + 0,5 km gegen frische 1,5 km auf einem synthetischen Ziel, Farb-Solver und Klassik). Grund: Beide Solver sind deterministisch, das Nachspielen stellt den Zustand exakt her, und der beim Budget-Stopp verworfene Kandidat ist genau der erste der Fortsetzung.
- Wurde schon gespannt, fragt die App wie beim Neuberechnen; das alte Ergebnis wird mit Fortschritt archiviert.
- Nicht verfügbar für alte Ergebnisse ohne vollständige Folge (Hinweis „Recompute once …“) und gesperrt, wenn sich seit der Berechnung Eingaben geändert haben („Recompute first – the inputs changed since this result.“).

**Vorschau bleibt sichtbar**
- In „Adjust“ und „Brush“ bleibt die Bildspalte ab 801 px Fensterbreite beim Scrollen der Einstellungen oben stehen (`position: sticky`), damit man beim Bedienen der unteren Regler das Vorher/Nachher-Bild sieht. Auf schmalen Bildschirmen bleibt alles untereinander.

## 15. Kräftige Farben „Vivid colors“ (02.01.2027)

Ziel: der Look von Variante D aus Galerie-Runde 6 (Chris' Favorit, 5★) als Schalter in der App. Der Schalter im Schritt „Colors“ ersetzt „Colorful suggestion“, ist für neue Projekte aus und im Klassik-Modus ausgeblendet.

**Warum der bisherige Vorschlag grau war**
- Hauptursache: Der Startfehler gegen die weiße Platte besteht beim aufbereiteten Pearl Earring zu 99 % aus Helligkeit. Beige, Braun, Grau und Schwarz decken Helligkeit am besten ab, also gewannen sie.
- 55 % des Bildgewichts sind fast farblos. Der einfarbig graue Hintergrund der Porträt-Vorbereitung ist davon nur ein kleiner Teil (14 %), das Problem bestand deshalb auch ohne Vorbereitung.
- Der bunte Vorschlag verlangte nur zwei farbige Fäden und füllte den Rest mit Braun und Dunkelgrau.

**Palettenvorschlag (`suggestPalette` mit `vivid`)**
- Zuerst kommt der eine dunkle Faden: Schwarz, sonst Dunkelgrau, sonst eine dunkle Farbe, die im Bild vorkommt. Ein gesperrter dunkler Faden (OKLab-Helligkeit unter 0,43) gilt als dieser Faden.
- Farbige Fäden werden danach bewertet, was sie zusammen mit dem dunklen Faden zusätzlich verbessern, mit Farbgewicht 15. Helligkeit übernimmt der dunkle Faden; graue Flächen bringen keinem farbigen Faden etwas.
- Ein Farbton kommt im Bild vor, wenn mindestens 5 % der Farbmenge (Gewicht × Buntheit) höchstens 30° neben dem Farbton des Fadens liegen. Andere Farbtöne werden nicht vorgeschlagen.
- Reihenfolge: erst Farbtöne mit mehr als 30° Abstand zu den schon gewählten, dann weitere passende klare Farben, dann passende dunkle Farben (z. B. Navy beim Wal), erst danach Grau/Beige/Weiß. Ein fremder Farbton kommt nur, wenn die Bibliothek sonst nichts mehr hergibt.
- Schwarz-Weiß-Fotos behalten die neutrale Regel. Weil +100 Sättigung auch einen Sepia-Stich verdoppelt, steigt die Schwelle für „farbig“ mit der Sättigung mit.
- Gesperrte und ausgeschlossene Fäden gelten wie bisher.

**Berechnung**
- Farbgewicht 15 statt 5 als Solver-Parameter `chromaWeight`. Er steht im Auftrag an den Worker, auch beim Fortsetzen („Add thread“). Wirkt nur mit „Perceptual“, nicht mit „Physical light mixing“.
- Das Gewicht gehört zum sekundären Fingerabdruck (R16): Umschalten markiert das Ergebnis als veraltet. Ohne „Vivid colors“ fehlt der Parameter, Ergebnisse und Fingerabdrücke bleiben gleich.

**Sättigung**
- Einschalten stellt den sichtbaren Regler „Saturation“ auf +100, wenn er auf 0 steht, und schaltet die Anpassungen dafür ein. Andere Werte bleiben unverändert.
- Ausschalten stellt ihn auf 0 zurück, wenn er noch auf +100 steht, und stellt den vorherigen Zustand von „Enable adjustments“ wieder her. Ein +100, das schon vor dem Einschalten gesetzt war, bleibt stehen.

**Projektdatei**
- Neue optionale Felder `vividColors` und `adjustmentsEnabledBeforeVivid`. Das alte Feld `colorfulPalette` wird beim Import ignoriert: Alte Projekte laden mit „Vivid colors“ aus, damit ihre Ergebnisse gültig bleiben.
