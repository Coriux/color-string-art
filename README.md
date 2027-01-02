# Colored String Art

Local web app (Vite, React, TypeScript) that computes colored string art instructions from a photo: one continuous thread per color, strung around nails on a rim. No server, no accounts.

## Development

```
npm install
npm run dev
```

- `npm test` runs the tests (Vitest)
- `npm run build` creates the production build
- `npm run render-fixture` renders the test fixture to `fixture-out/`
- `npm run render-samples` recomputes the sample previews in `public/samples/previews/` with the current defaults

## Engine defaults

- One greedy step picks the best line over all colors; each color is one continuous thread.
- Thread coverage per pixel follows the thread's length through that pixel (`1 − (1 − a)^n` with fractional `n`), so diagonal and axis-aligned threads darken equally. Solver, coverage figure and preview use the same model.
- New projects use perceptual color matching (OKLab) and aim at 2 km of thread. The run stops at the target, or earlier if no line improves the picture. Physical light mixing (linear RGB) and the thread target stay adjustable under Advanced; the thread can be shortened afterwards without recomputing, and "Add thread" (+250 m, +500 m, +1 km) continues the computation from the current lines instead of starting over.
- In the OKLab error, color differences count five times (`ΔL² + 5 · (Δa² + Δb²)`), so light, saturated areas get colored thread instead of black. Black and gray palettes on white are unaffected.

## Vivid colors

The Colors step has a switch "Vivid colors" (off by default, hidden in Classic mode). It changes three things:

- **Suggestion:** clearly colored threads from hue families that really occur in the picture, plus one dark thread. Uniform gray areas, such as the portrait prep background, no longer decide the palette. Black-and-white photos still get neutral threads only.
- **Computation:** color differences count fifteen times instead of five (`ΔL² + 15 · (Δa² + Δb²)`, Perceptual color matching only). "Add thread" continues with the same weight; toggling the switch marks the result as outdated.
- **Saturation:** switching on sets the Saturation slider in the Adjust step to +100 if it is at 0. Switching off puts it back to 0 if it is still at +100.

With the switch off, results are identical to before.

## Classic black & white

The Colors step offers "Classic black & white" next to the layered color mode: the original 2019 algorithm with one black thread on a white board. It works on the prepared photo in gray (crop, adjustments and portrait prep still apply) at 500 px, picks each next pin by the largest remaining darkness summed along the line, subtracts a fixed amount per line, blocks the last 20 pins and lays thread up to the thread target. Each nail is wrapped in the direction the thread turns there (an open hook), so the arriving and the leaving thread do not cross at the nail. The result is a normal single-thread sequence, so the length slider, String mode and progress work as usual. A golden test checks the engine pin for pin against the original script on a synthetic image (`tests/fixtures/classic-synthetic*`).

## Specification

[docs/superpowers/specs/2026-12-09-color-string-art-design.md](docs/superpowers/specs/2026-12-09-color-string-art-design.md)

## Portrait prep

The Adjust step has an optional "Portrait prep": it finds the subject automatically in the browser (BiRefNet-lite, 98 MB, downloaded once and cached), then puts it on a uniform gray background with a soft dark outline, local contrast and light smoothing – the look that makes portraits and animals readable in thread. Presets for portraits, animals and paintings; a brush corrects the subject. A PNG with a transparent background skips the download. Desktop browsers only; the photo never leaves the device.

## Sample images

Built-in samples live in `public/samples/` and are offered as one-click thumbnails in the Image step. All are public domain or CC0.

| Sample | Author | License | Source |
| --- | --- | --- | --- |
| Clownfish | Jan Derk | Public domain | [Commons](https://commons.wikimedia.org/wiki/File:Common_clownfish.jpg) |
| Whale tail | Bernard Spragg. NZ from Christchurch, New Zealand | CC0 | [Commons](https://commons.wikimedia.org/wiki/File:Whale_fluke._%288066472006%29.jpg) |
| Kingfisher | Frank-2.0 | CC0 | [Commons](https://commons.wikimedia.org/wiki/File:Eisvogel_kingfisher.jpg) |
| Red poppy | George Chernilevsky | Public domain | [Commons](https://commons.wikimedia.org/wiki/File:Papaver_rhoeas_2017_G1.jpg) |
| Pearl Earring (Vermeer) | Johannes Vermeer | Public domain | [Commons](https://commons.wikimedia.org/wiki/File:Johannes_Vermeer_-_Girl_with_a_Pearl_Earring_-_670_-_Mauritshuis.jpg) |
| Sunset | Wilfredo Rodríguez (Wilfredor) | CC0 | [Commons](https://commons.wikimedia.org/wiki/File:Backlit_Margarita_Island_Sunset_in_Las_Guevaras,_Venezuela_CaptureNX2.jpg) |

## Image credit

`tests/fixtures/clownfish.jpg`: "Common clownfish.jpg" from Wikimedia Commons, public domain, photographed by Jan Derk. Source: https://commons.wikimedia.org/wiki/File:Common_clownfish.jpg

## Third-party components

- [onnxruntime-web](https://github.com/microsoft/onnxruntime) (Microsoft, MIT) runs the subject detection; it is loaded only when Portrait prep is switched on.
- [BiRefNet](https://github.com/ZhengPeng7/BiRefNet) (Zheng Peng et al., MIT): the lite model, as the ONNX export [studioludens/birefnet-lite-512](https://huggingface.co/studioludens/birefnet-lite-512) (MIT), is downloaded at runtime from Hugging Face at a pinned revision. It is not part of this repository.

## License

MIT, see [LICENSE](LICENSE).
