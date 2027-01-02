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
- Farbgewicht: Im OKLab-Fehler zählen Farbunterschiede (a/b) fünffach: Fehler = ΔL² + 5 · (Δa² + Δb²), fest, ohne Regler. Ohne Gewicht gewinnt Schwarz auch in hellen, gesättigten Flächen (Himmel, Blüten), und helle Farben bekamen bis 2 km keine Linie. Reine Schwarz-/Grau-Paletten auf Weiß sind davon unberührt, weil ihre Mischung keinen Farbanteil hat.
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
- „Mark subject as important“ (Standard an): Motiv plus ein schmaler Saum für die Kontur bekommen im Wichtigkeits-Pinsel Gewicht 4 (wichtig). Der Fokusmodus wird dabei nicht eingeschaltet; ist er an, gelten wie bisher alle normalen Pixel als 0,25. Ausschalten setzt das Motiv wieder auf normal, eigene Pinselstriche außerhalb bleiben.
- „Detect again“, „Remove downloaded model (98 MB)“ und „About subject detection“ (Quellen, Lizenzen).
- PNG mit echter Transparenz: Der Alphakanal wird vor dem Einfärben auf Weiß als Motivmaske übernommen, kein Download nötig (auch auf dem Handy).
- Handy, Tablet oder Gerät mit < 4 GB Speicher (`navigator.deviceMemory`): klarer Hinweis statt Absturz, Schalter aus. Fehler (Speicher, Netz, Browser) erscheinen als Hinweis, der Schalter geht zurück auf aus.

**Freistellung**
- Modell: BiRefNet-lite (ZhengPeng7, MIT) als 512×512-ONNX-Export `studioludens/birefnet-lite-512`, `onnx/model_fp16.onnx`, Revision `962e67969ec6acec9c19fab76acee4f5e22e990c` fest in der URL, 98.484.532 Byte.
- Läuft in einem eigenen Worker. `onnxruntime-web` (MIT) wird erst dort per dynamischem Import geladen: WebGPU, wenn der Browser einen Adapter liefert, sonst WASM mit einem Thread (GitHub Pages kann keine COOP/COEP-Header setzen). Die WASM-Dateien liefert der Vite-Build unter `/color-string-art/assets/` aus.
- Download mit Fortschritt, Speicherung im Cache API (`csa-models-v1`, Schlüssel = gepinnte URL), vorher `navigator.storage.persist()`. Unvollständige Downloads werden verworfen.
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
- Sekundärer Fingerabdruck (R16): enthält die Vorbereitung nur, wenn sie aktiv ist (an und Maske vorhanden), dann mit Hash der Maske; `markSubjectImportant` zählt nicht direkt (wirkt über die Pinselmaske). Alte Projekte und ausgeschaltete Vorbereitung behalten ihren Fingerabdruck; jede Änderung an aktiver Vorbereitung oder Maske markiert das Ergebnis als veraltet.
- Export/Import und IndexedDB speichern beide Felder mit; das Modell selbst liegt nur im Cache API.

**Offen / später**
- Handy-Unterstützung der Freistellung (vorerst nur Rechner).
- Optional das schärfere 1.024-Modell (nur WebGPU, 115 MB).
- Eigener Spiegel des Modells bei Hugging Face, falls das Fremd-Repo verschwindet.
