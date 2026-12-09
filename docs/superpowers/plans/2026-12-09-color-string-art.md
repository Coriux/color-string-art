# Farbige String Art – Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Lokale Web-App, die aus einem Bild pro Garnfarbe eine wickelbare Pin-Folge für eine 288-Pin-Felge berechnet, eine ehrliche Vorschau zeigt und per Sprachausgabe durchs Spannen führt.

**Architecture:** Framework-freier Rechenkern (`src/engine`) mit gemeinsamer Farbsimulation (Ansatz B) läuft in einem Web Worker. Fachlogik für Projekt, Garn-Bibliothek, Pin-Nummerierung und Spann-Ablauf liegt rein funktional in `src/domain` (voll unit-getestet). React-UI in `src/ui` verdrahtet nur. Persistenz über IndexedDB plus JSON-Export.

**Tech Stack:** TypeScript (strict), Vite, React, Vitest, `idb`, Web Speech API, Web Worker; Dev-only: `tsx` + `sharp` für das Regressions-Skript.

**Spec:** `docs/superpowers/specs/2026-12-09-color-string-art-design.md`

## Global Constraints

- Keine Code-Kommentare; sprechende Namen; Dateien/Typen PascalCase für Komponenten und Typen, sonst camelCase (Chris' Code-Stil).
- UI-Texte und Ansagen auf Deutsch.
- Defaults: 288 Pins, Ø 630 mm, Faden 0,22 mm, Nagel Ø 1,5 mm, Mindestabstand 20 Pins, Simulationsraster 400 px, Hintergrund `#FFFFFF`, Gesamtbudget 3.000 m, Palette 4 Farben (wählbar 3–6).
- Pin-Index intern: `i = 0..pinCount-1`, Winkel `θ_i = −π/2 + 2π·i/pinCount` in Bildschirmkoordinaten (y nach unten) → Pin 0 oben, steigende Indizes laufen für den Betrachter im Uhrzeigersinn. Angezeigte Nummern nur über `pinLabel()`.
- Ebenen-Reihenfolge = Array-Reihenfolge = Spann-Reihenfolge (Index 0 liegt unten). Default-Sortierung hell → dunkel nach relativer Luminanz.
- Simulation immer in physischer Ebenen-Reihenfolge, unabhängig von der Auswahlreihenfolge des Greedy.
- Jede Farbe = genau ein durchgehender Faden.
- Kein Server, keine Accounts, keine LED-Vorschau.
- Ziel-Rechenzeit ≤ 3 min für ein komplettes Bild in Chrome auf dem MacBook.
- Chris' privates Yoda-Foto kommt nie ins Repo.
- Repo öffentlich unter `Coriux/color-string-art`, MIT-Lizenz. `gh repo create` und der erste Push erst nach ausdrücklicher Bestätigung durch Chris.

## Review Focus

1. **Handyfoto mit EXIF-Drehung, 12+ MP oder PNG mit Transparenz** → Bild steht aufrecht, wird verkleinert, Transparenz wird auf Weiß gelegt. Test in Task 10.
2. **Tab/Browser wird mitten im Spannen geschlossen (auch mitten in einer Block-Ansage)** → Neustart steht exakt auf dem zuletzt *gesprochenen* Schritt, Lesezeichen erhalten. Test in Task 9.
3. **Neu berechnen, nachdem schon gespannt wurde** → Fortschritt wird nicht stillschweigend auf die neue Folge übertragen; Neuberechnung legt eine neue Folge an, alter Fortschritt bleibt an der alten Folge (Schlüssel = Hash der Folgen). Test in Task 8.
4. **Keine deutsche Stimme / Sprachausgabe nicht verfügbar** → Spann-Modus funktioniert visuell weiter, mit sichtbarer Warnung. Test in Task 9.
5. **Farbe bekommt 0 Linien (zu kleines Budget, Garn ≈ Hintergrund)** → wird in Statistik als 0 gezeigt und im Spann-Ablauf übersprungen, keine leere Farbwechsel-Ansage. Test in Task 7.

---

## Dateistruktur

```
color-string-art/
  index.html · package.json · vite.config.ts · tsconfig.json · LICENSE · README.md
  .github/workflows/pages.yml
  scripts/renderFixture.ts
  tests/fixtures/clownfish.jpg            (Wikimedia „Common clownfish.jpg“, gemeinfrei)
  src/
    engine/
      types.ts          Rgb, WrapDirection, FrameConfig, StringStep, LayerSequence, SolveInput, SolveResult
      color.ts          sRGB↔linear, Hex-Parsing, OKLab, Luminanz
      geometry.ts       Pin-Zentren, Kontaktpunkte, Rasterung, Längen
      layerStack.ts     Ebenen-Simulation, inkrementeller Gewinn, Komposit, Deckung
      solver.ts         Greedy über alle Farben, Budgets, Abbruch, Fortschritt
      palette.ts        Palettenvorschlag aus Bibliothek
      preview.ts        Hochaufgelöstes Vorschau-Rendering aus Folgen
    worker/
      solverWorker.ts   Nachrichtenprotokoll
      solverClient.ts   Promise/Callback-Wrapper fürs UI
    domain/
      threadLibrary.ts  Default-Garne
      pinNumbering.ts   Index ↔ Label
      spinSteps.ts      Folgen → Spann-Schritte + Ansagetexte
      spinReducer.ts    Spann-Ablauf als reiner Reducer
      project.ts        Projekt-Schema v1, Hash, (De)Serialisierung
      imageInput.ts     Bild normalisieren (Transparenz, Größe), Kreis-Ausschnitt → Zielraster
    platform/
      storage.ts        IndexedDB (Projekte, Bibliothek, Fortschritt)
      speaker.ts        Web-Speech-Wrapper
      wakeLock.ts
    ui/
      App.tsx · ImageStep.tsx · MaskBrush.tsx · PaletteStep.tsx · RimSetup.tsx
      ComputeStep.tsx · SpinMode.tsx · useSpinController.ts
  tests/  (spiegelt src/, *.test.ts)
```

---

### Task 1: Projektgerüst

**Files:**
- Create: Vite-React-TS-Gerüst in `~/color-string-art` (bestehender `docs/`-Ordner bleibt), `LICENSE` (MIT, „Coriux“), `README.md` (Zweck, `npm run dev`, Link zur Spec), `tests/smoke.test.ts`

- [ ] **Step 1:** `npm create vite@latest . -- --template react-ts` (Ordner nicht leeren), dann `npm i idb` und `npm i -D vitest jsdom @testing-library/react tsx sharp`.
- [ ] **Step 2:** `package.json`-Skripte: `"test": "vitest run"`, `"render-fixture": "tsx scripts/renderFixture.ts"`. `vite.config.ts`: `base: '/color-string-art/'`, Vitest `environment: 'node'` (UI-Tests per Datei-Pragma `// @vitest-environment jsdom` – einzige erlaubte Kommentarform).
- [ ] **Step 3:** `tests/smoke.test.ts` mit `expect(1 + 1).toBe(2)`; `npm test` → PASS; `npm run build` → ohne Fehler.
- [ ] **Step 4:** `git init`, `.gitignore` um `*.local`, `fixture-out/` ergänzen; Commit `chore: scaffold app`.

### Task 2: Farbe und Geometrie

**Files:**
- Create: `src/engine/types.ts`, `src/engine/color.ts`, `src/engine/geometry.ts`
- Test: `tests/engine/color.test.ts`, `tests/engine/geometry.test.ts`

**Interfaces:**
- Produces:
  - `type Rgb = readonly [number, number, number]` (linear, 0..1)
  - `type WrapDirection = 'cw' | 'ccw'`
  - `interface FrameConfig { pinCount: number; hoopDiameterMm: number; nailDiameterMm: number; threadDiameterMm: number; minPinGap: number; simResolution: number }`
  - `interface StringStep { pin: number; direction: WrapDirection }`
  - `interface LayerSequence { start: StringStep; steps: StringStep[] }`
  - `srgbToLinear(v: number): number`, `linearToSrgb(v: number): number`, `hexToLinearRgb(hex: string): Rgb`, `linearRgbToHex(c: Rgb): string`, `linearRgbToOklab(c: Rgb): Rgb`, `relativeLuminance(c: Rgb): number`
  - `pinCenter(pin: number, frame: FrameConfig, resolution: number): [number, number]`
  - `contactPoint(pin: number, direction: WrapDirection, role: 'arrive' | 'depart', frame: FrameConfig, resolution: number): [number, number]`
  - `rasterizeSegment(x0: number, y0: number, x1: number, y1: number, resolution: number, out: Int32Array): number` – schreibt Pixelindizes `y*resolution+x`, gibt Anzahl zurück
  - `segmentLengthMm(from: StringStep, to: StringStep, frame: FrameConfig): number`
  - `pinGap(a: number, b: number, pinCount: number): number` (kreisförmiger Abstand)

- [ ] **Step 1: Failing tests**

```ts
test('pin 0 is top, pin 72 of 288 is right', () => {
  const [x0, y0] = pinCenter(0, frame, 400); expect(x0).toBeCloseTo(200, 0); expect(y0).toBeLessThan(5);
  const [x72, y72] = pinCenter(72, frame, 400); expect(x72).toBeGreaterThan(395); expect(y72).toBeCloseTo(200, 0);
});
test('cw wrap at top pin arrives left, departs right', () => {
  expect(contactPoint(0, 'cw', 'arrive', frame, 400)[0]).toBeLessThan(200);
  expect(contactPoint(0, 'cw', 'depart', frame, 400)[0]).toBeGreaterThan(200);
  expect(contactPoint(0, 'ccw', 'arrive', frame, 400)[0]).toBeGreaterThan(200);
});
test('rasterized segment has no duplicates and covers both ends', () => { /* 0,0 → 399,399: count ∈ [400, 565], Set(size)===count, contains 0 and 399*400+399 */ });
test('segment length of a diameter is ~630 mm', () => { expect(segmentLengthMm({pin:0,direction:'cw'},{pin:144,direction:'cw'},frame)).toBeCloseTo(630, -1); });
test('pinGap wraps around', () => { expect(pinGap(5, 283, 288)).toBe(10); });
test('srgb round trip and oklab of white', () => { /* linearToSrgb(srgbToLinear(0.5))≈0.5; linearRgbToOklab([1,1,1])≈[1,0,0] */ });
```

- [ ] **Step 2:** `npx vitest run tests/engine` → FAIL (Module fehlen).
- [ ] **Step 3: Implementieren.** Kontaktpunkt-Regel (Spec §10, Wickeln über die Außenseite): tangentialer Einheitsvektor im Uhrzeigersinn `t = (−sin θ, cos θ)`, Nagelradius in px `r = nailDiameterMm/2 · resolution/hoopDiameterMm`. `cw`: arrive = `center − r·t`, depart = `center + r·t`; `ccw` umgekehrt. Pin-Zentren auf Radius `resolution/2 − 1`. Rasterung: Schrittweite ≤ 1 px, gerundet, aufeinanderfolgende Duplikate verwerfen, Indizes außerhalb clampen. Länge in mm: Abstand der Kontaktpunkte + `π·nailDiameterMm/2` je Wicklung. OKLab nach Björn Ottosson (lineares RGB → LMS → cbrt → Lab).
- [ ] **Step 4:** Tests → PASS. Commit `feat(engine): color math and rim geometry`.

### Task 3: Ebenen-Simulation

**Files:**
- Create: `src/engine/layerStack.ts`
- Test: `tests/engine/layerStack.test.ts`

**Interfaces:**
- Consumes: `Rgb`, `linearRgbToOklab`
- Produces:
  - `type ErrorMetric = 'linearRgb' | 'oklab'`
  - `class LayerStack { constructor(resolution: number, layerColors: Rgb[], background: Rgb, threadCoverage: number, target: Float32Array, weights: Float32Array, metric: ErrorMetric); gainForSegment(layer: number, pixels: Int32Array, count: number): number; applySegment(layer: number, pixels: Int32Array, count: number): void; compositeLinear(): Float32Array; totalError(): number; meanCoverage(): number }`
  - `threadCoverageFor(frame: FrameConfig, resolution: number): number` = `min(1, threadDiameterMm / (hoopDiameterMm/resolution))`
  - `target`: lineares RGB, Länge `res²·3`; `weights`: Länge `res²`, 0 außerhalb des Kreises.

- [ ] **Step 1: Failing tests**
  - `no threads → composite equals background everywhere`
  - `top layer wins: black layer (index 1) over yellow (index 0) on same pixels is darker than yellow over black`
  - `gainForSegment equals totalError before minus after` – je Metrik 50 zufällige Segmente auf zufälligem Ziel (seeded), Ebenen zufällig, relativer Fehler < 1e-6, danach `applySegment`
  - `meanCoverage is 0 for empty stack and grows monotonically`
- [ ] **Step 2:** FAIL.
- [ ] **Step 3: Implementieren.** Je Ebene `Uint16Array` Fadenzahl; Deckung `c = 1 − (1 − a)^n`. Pro Pixel Komposit von unten: `C = C·(1−c_k) + Farbe_k·c_k`. Gewinn nur auf den Segmentpixeln: altes und neues Komposit über alle Ebenen dieses Pixels neu falten (K ≤ 6, billig) und Fehler je Metrik vergleichen; `linearRgb` = gewichtete Quadratsumme, `oklab` = gewichteter quadrierter OKLab-Abstand (Ziel-OKLab im Konstruktor vorberechnen). Komposit-Puffer und Fehler je Pixel cachen, in `applySegment` auf den Segmentpixeln aktualisieren. Deckung für `meanCoverage` = `1 − Π(1−c_k)`, Mittel über Pixel mit `weights > 0`.
- [ ] **Step 4:** PASS. Commit `feat(engine): layered thread simulation`.

### Task 4: Solver

**Files:**
- Create: `src/engine/solver.ts`
- Test: `tests/engine/solver.test.ts`

**Interfaces:**
- Consumes: Task 2, Task 3
- Produces:
  - `interface SolveInput { frame: FrameConfig; layerColors: Rgb[]; background: Rgb; target: Float32Array; weights: Float32Array; metric: ErrorMetric; totalBudgetMeters?: number; layerBudgetMeters?: (number | undefined)[] }`
  - `interface SolveProgress { lines: number; metersPerLayer: number[]; sequences: LayerSequence[] }`
  - `interface SolveResult { sequences: LayerSequence[]; linesPerLayer: number[]; metersPerLayer: number[]; meanCoverage: number; stoppedBecause: 'noGain' | 'budget' | 'cancelled' }`
  - `solve(input: SolveInput, onProgress?: (p: SolveProgress) => void, shouldCancel?: () => boolean): SolveResult`

- [ ] **Step 1: Failing tests** (Frame mit 72 Pins, Raster 120 für Tempo)
  - `white target yields no lines` → alle `linesPerLayer` 0, `stoppedBecause === 'noGain'`
  - `dark half target puts most thread length into the dark half` (> 70 % der Segmentpixel)
  - `every step is windable`: für jede Folge `pinGap(prev, next) ≥ minPinGap` und kein direktes Zurück zum vorletzten Pin
  - `layer budget caps that layer and others continue`
  - `total budget stops with 'budget'`
  - `cancel returns partial result with 'cancelled'`
  - `progress is reported at least every 50 lines`
- [ ] **Step 2:** FAIL.
- [ ] **Step 3: Implementieren.** Startpin je Ebene: beim ersten Schritt Pin mit maximalem bestem Fächer-Gewinn, Startrichtung `cw`. Jeder Schritt, je Ebene unter Budget: für jeden gültigen Ziel-Pin das Segment von `contactPoint(cur,dir,'depart')` zum Pin-*Zentrum* bewerten; für den besten Kandidaten dieser Ebene beide Ankunftsrichtungen exakt bewerten und die bessere nehmen. Global beste (Ebene, Pin, Richtung) mit Gewinn > `1e-9` anwenden, sonst `noGain`. Ein `Int32Array`-Puffer für Rasterung wiederverwenden. Meter über `segmentLengthMm`.
- [ ] **Step 4:** PASS. Commit `feat(engine): greedy multi-color solver`.

### Task 5: Garn-Bibliothek und Palettenvorschlag

**Files:**
- Create: `src/domain/threadLibrary.ts`, `src/engine/palette.ts`
- Test: `tests/engine/palette.test.ts`

**Interfaces:**
- Produces:
  - `interface Thread { id: string; name: string; hex: string; vendorCode?: string }`
  - `defaultThreadLibrary: Thread[]` – genau diese 20: Weiß `#F5F5F2`, Schwarz `#151515`, Dunkelgrau `#4A4A4A`, Hellgrau `#A8A8A8`, Gelb `#F7D200`, Goldgelb `#F2B200`, Orange `#F07800`, Rot `#C8102E`, Bordeaux `#6D1A2A`, Pink `#E0457B`, Violett `#5B2C83`, Dunkelblau `#1B2A6B`, Royalblau `#1F4FB4`, Himmelblau `#4FA3E0`, Türkis `#00A3A6`, Mint `#7FD1B9`, Grasgrün `#3A9A3A`, Dunkelgrün `#1E4D2B`, Braun `#6B4226`, Beige `#D8C3A0`
  - `suggestPalette(target: Float32Array, weights: Float32Array, resolution: number, library: Thread[], background: Rgb, count: number, locked?: string[], excluded?: string[]): Thread[]` – sortiert hell → dunkel
  - `sortLightToDark(threads: Thread[]): Thread[]`

- [ ] **Step 1: Failing tests**
  - `orange-and-white target suggests Orange first and never Weiß on white background`
  - `locked threads are always included, excluded never`
  - `result is sorted light to dark and has exactly count entries`
- [ ] **Step 2:** FAIL.
- [ ] **Step 3: Implementieren.** Ziel auf 64×64 verkleinern. Pixelfehler für eine Farbe = gewichteter Abstand (OKLab) des Pixels zur nächstgelegenen Mischung `background·(1−c) + farbe·c`, `c ∈ [0,1]` in 11 Stufen. Vorwärtsauswahl: gesperrte zuerst, dann jeweils die Bibliotheksfarbe, die `Σ min_k Fehler` am stärksten senkt.
- [ ] **Step 4:** PASS. Commit `feat: thread library and palette suggestion`.

### Task 6: Worker, Vorschau-Rendering, Regressions-Skript – **Checkpoint mit Chris**

**Files:**
- Create: `src/worker/solverWorker.ts`, `src/worker/solverClient.ts`, `src/engine/preview.ts`, `scripts/renderFixture.ts`, `tests/fixtures/clownfish.jpg`
- Test: `tests/engine/preview.test.ts`

**Interfaces:**
- Consumes: `solve`, `LayerStack`-Kompositregel
- Produces:
  - Worker-Nachrichten: in `{ type: 'start', input: SolveInput }` | `{ type: 'cancel' }`; out `{ type: 'progress', progress: SolveProgress }` | `{ type: 'done', result: SolveResult }` | `{ type: 'error', message: string }`
  - `startSolve(input: SolveInput, onProgress: (p: SolveProgress) => void): { result: Promise<SolveResult>; cancel(): void }`
  - `renderPreview(sequences: LayerSequence[], layerColors: Rgb[], background: Rgb, frame: FrameConfig, resolution: number): Uint8ClampedArray` (RGBA, sRGB, außerhalb des Kreises `#EEEEEE`)

- [ ] **Step 1: Failing test** `preview of one black diameter line darkens the center pixel and leaves a corner background`.
- [ ] **Step 2:** FAIL → **Step 3:** `renderPreview` mit gleicher Deckungsregel wie `LayerStack` bei Vorschau-Auflösung, Deckung `threadCoverageFor(frame, resolution)` → PASS.
- [ ] **Step 4:** Fixture laden: `curl -L -o tests/fixtures/clownfish.jpg "https://upload.wikimedia.org/wikipedia/commons/thumb/b/b7/Common_clownfish.jpg/960px-Common_clownfish.jpg"`; Ausschnitt `left 150, top 0, size 520`.
- [ ] **Step 5:** `scripts/renderFixture.ts`: dekodiert Fixture mit `sharp`, Palette fest `Türkis, Gelb, Orange, Schwarz`, Budget 3.000 m, rechnet beide Metriken, schreibt `fixture-out/{linearRgb,oklab}.png` (1400 px) und druckt Linien/Meter je Farbe, mittlere Deckung, Laufzeit. `npm run render-fixture` läuft durch.
- [ ] **Step 6: Checkpoint.** Beide PNGs Chris zeigen (neben `compare.png` aus dem Spike). Chris wählt Default-Metrik; Wert als `defaultErrorMetric` in `src/engine/types.ts` festhalten. Laufzeit im Node notieren; liegt sie > 3 min, vor Task 10 Rechenzeit optimieren (Profiling, Typed Arrays, Raster 360).
- [ ] **Step 7:** Commit `feat: solver worker, preview render, fixture harness`.

### Task 7: Pin-Nummerierung und Spann-Schritte

**Files:**
- Create: `src/domain/pinNumbering.ts`, `src/domain/spinSteps.ts`
- Test: `tests/domain/pinNumbering.test.ts`, `tests/domain/spinSteps.test.ts`

**Interfaces:**
- Produces:
  - `interface PinNumbering { pinZeroIndex: number; direction: 'cw' | 'ccw'; firstLabel: 0 | 1 }` (Default `{0,'cw',0}`)
  - `pinLabel(index: number, n: PinNumbering, pinCount: number): number`
  - `type SpinStep = { kind: 'colorStart'; layer: number; threadName: string; previousThreadName?: string; startPinLabel: number } | { kind: 'wrap'; layer: number; indexInLayer: number; totalInLayer: number; pinLabel: number; direction: WrapDirection }`
  - `buildSpinSteps(sequences: LayerSequence[], threads: Thread[], n: PinNumbering, pinCount: number): SpinStep[]`
  - `announce(step: SpinStep, style: 'long' | 'short'): string`

- [ ] **Step 1: Failing tests**
  - `pinLabel`: `{pinZeroIndex: 10, direction:'cw', firstLabel:1}` → index 10 → 1, index 9 → 288; `ccw` → index 11 → 288
  - `buildSpinSteps skips layers without steps` (Review Focus 5) und beginnt jede nichtleere Ebene mit `colorStart`
  - Ansagetexte exakt: long wrap `"143, im Uhrzeigersinn"` / `"143, gegen den Uhrzeigersinn"`; short `"143 mit"` / `"143 gegen"`; colorStart erste Farbe `"Türkis. Start bei Pin 12."`; Folgefarbe `"Orange fertig. Jetzt Schwarz, Start bei Pin 143."`
- [ ] **Step 2:** FAIL → **Step 3:** implementieren → **Step 4:** PASS. Commit `feat: pin numbering and spin steps`.

### Task 8: Projekt-Schema und Speicherung

**Files:**
- Create: `src/domain/project.ts`, `src/platform/storage.ts`
- Test: `tests/domain/project.test.ts`

**Interfaces:**
- Produces:
  - `interface SpinProgress { position: number; bookmarks: number[]; blockSize: number; tempoMs: number }`
  - `interface Project { schemaVersion: 1; id: string; name: string; createdAt: string; sourceImageDataUrl: string; crop: { left: number; top: number; size: number }; weightsPng: string; frame: FrameConfig; background: string; numbering: PinNumbering; threads: Thread[]; metric: ErrorMetric; totalBudgetMeters: number; layerBudgetMeters: (number | undefined)[]; result?: { sequences: LayerSequence[]; linesPerLayer: number[]; metersPerLayer: number[]; meanCoverage: number; sequencesHash: string }; progressBySequencesHash: Record<string, SpinProgress> }`
  - `hashSequences(sequences: LayerSequence[]): string` (stabil, z. B. FNV-1a über JSON)
  - `serializeProject(p: Project): string`, `parseProject(json: string): Project` (wirft bei unbekannter `schemaVersion` mit deutscher Meldung)
  - `withNewResult(p: Project, result: SolveResult): Project`
  - `storage.saveProject(p)`, `storage.loadProject(id)`, `storage.listProjects()`, `storage.saveLibrary(threads)`, `storage.loadLibrary()` (Default bei leer)

- [ ] **Step 1: Failing tests**
  - `serialize/parse round trip is lossless`
  - `parse rejects schemaVersion 2 with readable German error`
  - `withNewResult keeps old progress under old hash and starts new hash without progress` (Review Focus 3)
  - `hashSequences differs when one step differs`
- [ ] **Step 2:** FAIL → **Step 3:** implementieren (`storage.ts` dünn über `idb`, ohne Unit-Tests) → **Step 4:** PASS. Commit `feat: project schema and persistence`.

### Task 9: Spann-Ablauf, Sprachausgabe, Wake Lock

**Files:**
- Create: `src/domain/spinReducer.ts`, `src/platform/speaker.ts`, `src/platform/wakeLock.ts`
- Test: `tests/domain/spinReducer.test.ts`, `tests/platform/speaker.test.ts`

**Interfaces:**
- Consumes: `SpinStep`, `announce`, `SpinProgress`
- Produces:
  - `interface SpinState { position: number; queue: number[]; awaitingColorConfirm: boolean; bookmarks: number[]; blockSize: number; tempoMs: number }` – `position` = Anzahl erledigter (gesprochener) Schritte; „aktueller Pin“ = `steps[position−1]`
  - `type SpinAction = { type: 'next' } | { type: 'stepSpoken' } | { type: 'pause' } | { type: 'back' } | { type: 'confirmColor' } | { type: 'toggleBookmark' } | { type: 'jumpTo'; position: number } | { type: 'setBlockSize'; size: number } | { type: 'setTempo'; ms: number }`
  - `spinReducer(state: SpinState, action: SpinAction, steps: SpinStep[]): { state: SpinState; utterances: string[] }`
  - `toProgress(s: SpinState): SpinProgress`, `fromProgress(p: SpinProgress): SpinState`
  - `interface Speaker { available: boolean; germanVoice: boolean; speak(text: string): Promise<void>; cancel(): void }`, `createSpeaker(synth?: SpeechSynthesis): Speaker`
  - `keepScreenAwake(): Promise<() => void>` (no-op, wenn nicht verfügbar)

- [ ] **Step 1: Failing tests (Reducer)**
  - `next with blockSize 1 queues one wrap step; stepSpoken advances position`
  - `next with blockSize 10 queues up to 10 but never crosses a colorStart`
  - `next on colorStart announces it and waits; confirmColor advances past it; next while waiting repeats the announcement`
  - `pause clears queue; position stays at last spoken step` (Review Focus 2)
  - `back after three steps: position 2, speaks announcement of steps[1] in long style`
  - `toggleBookmark adds/removes current position; jumpTo restores`
  - `toProgress/fromProgress round trip restores position mid-block as last spoken` (Review Focus 2)
  - Wrap-Ansagen im Block-Modus `short`, bei blockSize 1 `long`
- [ ] **Step 2: Failing tests (Speaker)** mit Fake-`SpeechSynthesis`: `prefers de-DE voice`; `no German voice → available true, germanVoice false`; `no speechSynthesis → available false, speak resolves immediately` (Review Focus 4).
- [ ] **Step 3:** FAIL → **Step 4:** implementieren → **Step 5:** PASS. Commit `feat: spin flow, speech and wake lock`.

### Task 10: Bild laden, Ausschnitt, Wichtigkeits-Pinsel

**Files:**
- Create: `src/domain/imageInput.ts`, `src/ui/ImageStep.tsx`, `src/ui/MaskBrush.tsx`
- Test: `tests/domain/imageInput.test.ts`

**Interfaces:**
- Produces:
  - `flattenOnWhite(rgba: Uint8ClampedArray): Uint8ClampedArray`
  - `fitWithin(width: number, height: number, maxSide: number): { width: number; height: number }` (maxSide 2048)
  - `cropToTarget(rgba: Uint8ClampedArray, width: number, height: number, crop: { left: number; top: number; size: number }, resolution: number): Float32Array` (lineares RGB)
  - `circleWeights(resolution: number): Float32Array`; `applyBrush(weights: Float32Array, resolution: number, cx: number, cy: number, radius: number, value: number): void` (Werte 4 = wichtig, 0,25 = unwichtig, 1 = Radierer; außerhalb des Kreises bleibt 0)
  - `ImageStep` lädt per `createImageBitmap(file, { imageOrientation: 'from-image' })`, verkleinert mit `fitWithin`, Ausschnitt per Ziehen/Zoomen, Kreis-Overlay.

- [ ] **Step 1: Failing tests** `transparent pixel becomes white` (Review Focus 1), `12 MP fits within 2048`, `crop of uniform red yields uniform linear red`, `brush never writes outside circle`.
- [ ] **Step 2:** FAIL → **Step 3:** implementieren → **Step 4:** PASS.
- [ ] **Step 5:** `npm run dev`, Handyfoto im Hochformat mit EXIF-Drehung laden → steht aufrecht; Pinsel malt sichtbar. Commit `feat(ui): image input and importance brush`.

### Task 11: Farben, Felge, Berechnung

**Files:**
- Create: `src/ui/PaletteStep.tsx`, `src/ui/RimSetup.tsx`, `src/ui/ComputeStep.tsx`, `src/ui/App.tsx`

**Interfaces:**
- Consumes: `suggestPalette`, `sortLightToDark`, `storage`, `startSolve`, `renderPreview`, `withNewResult`, `pinLabel`

- [ ] **Step 1:** `PaletteStep`: Vorschlag (3–6), Farben sperren/ausschließen/hinzufügen, Reihenfolge per Hoch/Runter, Bibliothek bearbeiten (Name, Hex per Farbwähler oder Pipette, Herstellernummer) → `storage.saveLibrary`. Hintergrundfarbe per Farbwähler oder Pipette. Pipette: Foto laden, Klick übernimmt den Mittelwert von 5×5 Pixeln.
- [ ] **Step 2:** `RimSetup`: Felgengrafik mit 288 Punkten; Klick setzt `pinZeroIndex`; Umschalter Richtung und Start 0/1; Beschriftung jeder 10. Nummer per `pinLabel`. Felder für Durchmesser, Pins, Nagel- und Fadenstärke, Mindestabstand.
- [ ] **Step 3:** `ComputeStep`: Budget gesamt und je Farbe, Metrik-Umschalter (Default aus Task 6), Start/Abbrechen, Live-Vorschau aus `progress.sequences` (alle 50 Linien), Ergebnis-Tabelle Linien/Meter/Konen-Anteil (4.570 m je Kone) je Farbe, mittlere Deckung in %, Hinweis bei > 85 % Deckung („sehr dicht – Farben vermischen sich“). Neu berechnen erzeugt über `withNewResult` eine neue Folge; existiert Fortschritt zur alten, vorher bestätigen lassen.
- [ ] **Step 4:** `App`: Schrittleiste Bild → Pinsel → Farben → Felge → Berechnen → Spannen; Projektliste, Export/Import JSON.
- [ ] **Step 5:** `npm run dev`: Clownfisch-Fixture durchspielen bis Ergebnis; Werte stimmen mit `npm run render-fixture` (gleiche Parameter) überein. `npm test` grün. Commit `feat(ui): palette, rim setup and compute`.

### Task 12: Spann-Modus

**Files:**
- Create: `src/ui/useSpinController.ts`, `src/ui/SpinMode.tsx`

**Interfaces:**
- Consumes: `buildSpinSteps`, `spinReducer`, `createSpeaker`, `keepScreenAwake`, `storage.saveProject`

- [ ] **Step 1:** `useSpinController`: hält `SpinState`, arbeitet `queue` ab (`speaker.speak` → Pause `tempoMs` → `stepSpoken`), speichert `toProgress` nach jedem `stepSpoken` und jeder Lesezeichen-Änderung im Projekt unter `result.sequencesHash`.
- [ ] **Step 2:** `SpinMode`: Layout gemäß Spec §6 (Farbe n/K, Schritt x/y, großer Pin + Richtung, Mini-Vorschau der bisher gespannten Linien). Tasten: Leertaste `next`, ← `back`, `B` Lesezeichen, `P` Pause, Enter `confirmColor`; große Klickfläche = `next`. Regler Blockgröße (1/5/10/frei) und Tempo. Warnbanner, wenn `!speaker.available || !speaker.germanVoice`. Knopf „Sicherung exportieren“. Wake Lock beim Öffnen.
- [ ] **Step 3:** Manuell in Chrome und Safari (macOS): 30 Schritte spannen-simulieren inkl. Block 10, Pause mitten im Block, Tab schließen, neu öffnen → steht auf dem zuletzt gesprochenen Schritt; Farbwechsel-Ansage wartet auf Enter.
- [ ] **Step 4:** Commit `feat(ui): spin mode with speech`.

### Task 13: Veröffentlichung

**Files:**
- Create: `.github/workflows/pages.yml`

- [ ] **Step 1:** Workflow: bei Push auf `main` → `npm ci`, `npm test`, `npm run build`, Deploy `dist/` via `actions/upload-pages-artifact` + `actions/deploy-pages`.
- [ ] **Step 2:** `git grep -i yoda` und Prüfung von `git status` auf private Bilder → nichts gefunden.
- [ ] **Step 3: Chris fragen**, dann `gh repo create Coriux/color-string-art --public --source . --push` und Pages auf „GitHub Actions“ stellen (`gh api -X POST repos/Coriux/color-string-art/pages -f build_type=workflow`).
- [ ] **Step 4:** Action grün; `https://coriux.github.io/color-string-art/` lädt, Clownfisch-Durchlauf funktioniert.
