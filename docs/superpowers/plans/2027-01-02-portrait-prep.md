# Porträt-Vorbereitung mit automatischer Freistellung – Umsetzungsplan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (native, keine Subagenten laut Brief). Steps use checkbox (`- [ ]`) syntax for tracking.

**Ziel:** Ein Schalter „Portrait prep“ im Schritt Adjust stellt das Motiv im Browser frei (BiRefNet-lite 512) und bereitet es im Yoda-Stil auf (grauer Hintergrund, weiche dunkle Kontur, lokaler Kontrast, leichte Glättung); Farbvorschlag, Pinsel und Solver rechnen mit dem aufbereiteten Bild.

**Architektur:** Maske einmal pro Quellbild (Worker mit lazy `onnxruntime-web`, Modell im Cache API) oder direkt aus PNG-Alpha; Maske als kleines Graustufen-PNG im Projekt, ausgerichtet am Quellbild. Aufbereitung als reines Modul `portraitPrep.ts` (Port von `prep-r5.ts` + `decontaminate-r3.ts`), läuft in einem zweiten Worker auf dem Ausschnitt mit ≤ 1.000 px und wird dann wie bisher per `cropToTarget` auf `simResolution` gebracht. Die Einstellungen landen im sekundären Fingerabdruck (R16-Logik: nur wenn aktiv), sodass ein altes Ergebnis als veraltet markiert wird.

**Tech-Stack:** TypeScript strict, React 19, Vite 8, Vitest 5, onnxruntime-web 1.31.1 (MIT), Cache API, IndexedDB (idb).

**Spec:** `.superpowers/brief-portrait-prep.md` (privat) + `.superpowers/bg-removal-research.md` §4; Entscheidungen von Chris im Brief oben.

## Global Constraints

- Modell: `https://huggingface.co/studioludens/birefnet-lite-512/resolve/962e67969ec6acec9c19fab76acee4f5e22e990c/onnx/model_fp16.onnx`, 98.484.532 Byte, Eingang 1×3×512×512, ImageNet mean/std, Ausgang Logits → Sigmoid.
- Cache: `caches.open('csa-models-v1')`, Schlüssel = gepinnte URL; vor dem Download `navigator.storage.persist()` (nur im Fenster verfügbar).
- `onnxruntime-web` nur per dynamischem Import im Worker; WebGPU (`onnxruntime-web/webgpu` + `ort-wasm-simd-threaded.asyncify.wasm`) wenn ein Adapter da ist, sonst `onnxruntime-web/wasm` + `ort-wasm-simd-threaded.wasm`, `numThreads = 1`; WASM-Dateien per `?url`-Import, damit Vite sie unter `/color-string-art/` ausliefert.
- Keine Code-Kommentare (außer jsdom-Pragma), sprechende Namen, oxlint 0 Warnungen, UI-Texte Englisch, Doku in `docs/` Deutsch.
- Keine privaten Bilder aus `.superpowers/` in getrackten Dateien; Tests nur mit synthetischen Bildern.
- Kein Push, kein Merge nach `main`; Commits ohne Attribution.

## Review Focus

- Crop-Änderung nach der Freistellung: Maske bleibt am Quellbild ausgerichtet, nur die Aufbereitung läuft neu (Test in Task 2: `extractPrepInput` mit verschobenem Crop).
- Bild ohne Transparenz, aber mit ein paar halbtransparenten Pixeln am Rand (Anti-Aliasing): darf nicht als „PNG mit Alpha“ gelten (Test in Task 2: Schwelle 1 % der Pixel).
- Alte Projekte ohne die neuen Felder: Fingerabdrücke bleiben gleich, kein „veraltet“ (Test in Task 3).
- Handy/wenig Speicher oder Modellfehler (bad_alloc, Netzwerk): Hinweis statt Absturz, Schalter bleibt aus (Test in Task 6).
- Aufbereitung noch nicht fertig beim Schrittwechsel: Pinsel/Farben/Berechnen zeigen „Preparing portrait…“ statt mit dem Rohbild zu rechnen (Test in Task 7).

---

### Task 1: Aufbereitung `portraitPrep.ts`

**Files:** Create `src/domain/portraitPrep.ts`, `tests/domain/portraitPrep.test.ts`, `tests/fixtures/portrait-prep-input.png`, `tests/fixtures/portrait-prep-expected.png` (synthetisch, erzeugt mit dem unveränderten Galerie-Algorithmus bei 240 px, Generator bleibt privat unter `.superpowers/portrait-prep/`).

**Interfaces – Produces:**
- `type PortraitPreset = 'portrait' | 'animal' | 'painting'`, `type SmoothingLevel = 'off' | 'light' | 'strong'`
- `interface PortraitPrepSettings { enabled: boolean; preset: PortraitPreset; backgroundGray: number; outlineStrength: number; localContrast: number; smoothing: SmoothingLevel; markSubjectImportant: boolean }`
- `portraitPresets: Record<PortraitPreset, Omit<PortraitPrepSettings, 'enabled' | 'markSubjectImportant'>>`, `defaultPortraitPrep` (aus, Preset Portrait, Markieren an), `withPreset(settings, preset)`
- `interface PrepImage { size: number; rgb: Float32Array; alpha: Float32Array }` (sRGB 0–1, quadratisch)
- `decontaminateEdges(image: PrepImage): Float32Array`, `stylizeSubject(image: PrepImage, settings): Uint8ClampedArray` (RGBA), `portraitPrep(image, settings): Uint8ClampedArray`
- Werte: Glättung off/light/strong = 0/1/2 bilaterale Durchgänge (σs 0,4 %, σr 0,08); lokaler Kontrast 0–100, Wert 70 = Galerie (groß σ 4 %, Stärke v/100; Detail σ 0,6 %, Stärke v/140); Kontur 0–100 % (Galerie 55); Lichter-Schutz je Preset (Portrait 0,5, Animal 0,8, Painting 0,5), Galerie-Einstellung = 0.

- [ ] Tests (RED): Golden gegen Galerie ±2 Stufen (Kontrast 70, Kontur 55, Grau 108, strong, Schutz 0); Hintergrund exakt Grau außerhalb Maske fern der Kante; Abdunklung nur im Band entlang der Kante; Dekontamination stellt bekannte Vordergrundfarbe wieder her; Lichter-Schutz senkt den Anteil geclippter Pixel.
- [ ] Umsetzen, grün, Commit `feat(domain): portrait prep port of the gallery Yoda look`.

### Task 2: Maske `subjectMask.ts`

**Files:** Create `src/domain/subjectMask.ts`, `tests/domain/subjectMask.test.ts`.

**Produces:** `interface GrayImage { width; height; values: Uint8ClampedArray }`; `alphaMaskOf(rgba, w, h): GrayImage | null` (≥ 1 % der Pixel mit α < 250, sonst null); `maskStorageSize(w, h)` = `fitWithin(w, h, 1024)`; `modelInputTensor(rgba, w, h, side): Float32Array`; `maskFromLogits(logits, side, w, h): GrayImage`; `resizeGray(image, w, h)`; `sampleMask(mask, sourceW, sourceH, x, y)` (bilinear, Quellkoordinaten); `extractPrepInput(rgba, w, h, mask, crop, workSize): PrepImage`; `subjectCoverage(mask, w, h, crop, resolution): Float32Array`; `paintSubjectMask(mask, sourceW, sourceH, crop, resolution, x, y, radius, value)`.

- [ ] Tests (RED) für jede Funktion inkl. Crop-Verschiebung und Anti-Aliasing-Schwelle; grün; Commit.

### Task 3: Projekt-Schema und Fingerabdrücke

**Files:** Modify `src/domain/project.ts`, `src/domain/solverInput.ts`, `src/domain/imageInput.ts`, `src/ui/projectFile.ts`; Tests `tests/domain/project.test.ts`, `tests/domain/solverInput.test.ts`, `tests/domain/imageInput.test.ts`.

**Produces:** `Project.subjectMaskPng?: string`, `Project.portraitPrep?: PortraitPrepSettings`; `projectPortraitPrep(project)`; `isPortraitPrepActive(project)` (= an und Maske vorhanden); `parseProject` ergänzt Standard und prüft Werte; sekundärer Fingerabdruck enthält `portraitPrep` + Hash der Maske nur wenn aktiv; `withSubjectImportance(weights, coverage, resolution, on)` in `imageInput.ts` (Motiv + Kontur-Saum ≥ 0,5 nach Dilatation um 1,5 % → Gewicht 4; aus → dort zurück auf 1); `createProject` setzt `portraitPrep: defaultPortraitPrep`; `LoadedProjectData.subjectMask?: GrayImage` (aus PNG dekodiert).

- [ ] Tests (RED): Standardwerte, ungültige Werte, Roundtrip Export/Import mit Maske, Fingerabdruck unverändert für Altprojekte / inaktive Prep, geändert bei Prep-Einstellung oder Maske; Gewichte-Vorbelegung. Grün; Commit.

### Task 4: Worker für Aufbereitung

**Files:** Create `src/worker/prepWorker.ts`, `src/worker/prepClient.ts`, `src/domain/preparedTarget.ts` + Test.

**Produces:** `prepareTarget(request): { target: Float32Array; coverage: Float32Array }` (rein: `extractPrepInput` → `portraitPrep` → `cropToTarget`), Arbeitsgröße `min(1000, max(resolution, round(crop.size)))`; `createPrepClient()` mit `run(request): Promise<PreparedTarget>` (nur das neueste Ergebnis zählt), `dispose()`.

- [ ] Test für `prepareTarget` (Größe, Hintergrund ≈ Grau in Linear-RGB, Abdeckung); grün; Commit.

### Task 5: Freistellungs-Worker

**Files:** Create `src/worker/segmentationWorker.ts`, `src/ui/subjectDetection.ts`, Test `tests/ui/subjectDetection.test.ts`; Modify `vite.config.ts` (`worker.format: 'es'`), `package.json`.

**Produces:** `subjectModel = { url, bytes, cacheName }`; `segmentationSupport(): { supported: boolean; reason?: string }`; `isSubjectModelCached()`, `removeSubjectModel()`, `requestPersistentStorage()`; `detectSubject(image, onProgress): { result: Promise<GrayImage>; cancel() }`; Fortschritt `{ phase: 'download'; loaded; total } | { phase: 'loading' } | { phase: 'detecting' }`; Fehlerklasse `SubjectDetectionError` mit `kind: 'memory' | 'network' | 'unsupported' | 'failed'`.

- [ ] Tests (RED): Unterstützung (deviceMemory < 4, Mobil-UA, fehlende APIs), Cache-Status/Entfernen mit gemocktem `caches`, Fehlerklassifizierung. Grün; Commit.

### Task 6: UI-Karte „Portrait prep“

**Files:** Create `src/ui/PortraitPrepCard.tsx`, `src/ui/SubjectBrush.tsx`, `src/ui/brushStroke.ts`; Modify `src/ui/AdjustStep.tsx`, `src/ui/MaskBrush.tsx` (nutzt `useBrushStroke`), `src/ui/App.css`; Tests `tests/ui/PortraitPrepCard.test.tsx`, `tests/ui/AdjustStep.test.tsx`.

Karte oben im Adjust-Schritt: Schalter (fragt vor dem ersten Download mit Größe, nicht bei PNG-Alpha oder gecachtem Modell), Fortschritt, Preset, Grau (0–255, 108), Kontur, lokaler Kontrast, Glättung Off/Light/Strong, „Mark subject as important“ (an), „Correct subject“ (Add/Remove, Pinselgröße), „Detect again“, „Remove downloaded model (98 MB)“, Credits; Hinweis auf Handy.

- [ ] Tests (RED): Nachfrage vor Download, keine Nachfrage mit Maske, Hinweis bei fehlender Unterstützung, Preset setzt Werte, Regler melden Änderungen, Fehler → Hinweis und aus. Grün; Commit.

### Task 7: Verdrahtung in App und ImageStep

**Files:** Modify `src/ui/App.tsx`, `src/ui/ImageStep.tsx`, `src/ui/projectFile.ts`; Tests `tests/ui/App.test.tsx`, `tests/ui/ImageStep.test.tsx`.

PNG-Alpha wird vor `flattenOnWhite` als Maske übernommen; App hält das aufbereitete Ziel (Schlüssel aus Crop, Einstellungen, Maske), Pinsel/Farben/Berechnen nutzen es, zeigen sonst „Preparing portrait…“; Vorbelegung „Important“.

- [ ] Tests (RED), grün, Commit.

### Task 8: Doku, README, Credits, Verifikation

- [ ] `docs/superpowers/specs/2026-12-09-color-string-art-design.md` (Deutsch), README-Zeile + Third-party, lint, `npm test`, `npx tsc -b`, `npm run build` (ort nicht im Hauptchunk), manueller Browser-Test auf anderem Port mit Screenshots, Bericht `.superpowers/portrait-prep-report.md`.
