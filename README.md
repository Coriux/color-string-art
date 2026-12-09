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

## Specification

[docs/superpowers/specs/2026-12-09-color-string-art-design.md](docs/superpowers/specs/2026-12-09-color-string-art-design.md)

## Sample images

Built-in samples live in `public/samples/` and are offered as one-click thumbnails in the Image step. All are public domain or CC0.

| Sample | Author | License | Source |
| --- | --- | --- | --- |
| Clownfish | Wikimedia Commons contributor (not named on the file page) | Public domain | [Commons](https://commons.wikimedia.org/wiki/File:Common_clownfish.jpg) |
| Whale tail | Bernard Spragg. NZ from Christchurch, New Zealand | CC0 | [Commons](https://commons.wikimedia.org/wiki/File:Whale_fluke._%288066472006%29.jpg) |
| Kingfisher | Frank-2.0 | CC0 | [Commons](https://commons.wikimedia.org/wiki/File:Eisvogel_kingfisher.jpg) |
| Red poppy | George Chernilevsky | Public domain | [Commons](https://commons.wikimedia.org/wiki/File:Papaver_rhoeas_2017_G1.jpg) |
| Pearl Earring (Vermeer) | Johannes Vermeer | Public domain | [Commons](https://commons.wikimedia.org/wiki/File:Johannes_Vermeer_-_Girl_with_a_Pearl_Earring_-_670_-_Mauritshuis.jpg) |
| Sunset | Wilfredo Rodríguez (Wilfredor) | CC0 | [Commons](https://commons.wikimedia.org/wiki/File:Backlit_Margarita_Island_Sunset_in_Las_Guevaras,_Venezuela_CaptureNX2.jpg) |

## Image credit

`tests/fixtures/clownfish.jpg`: "Common clownfish.jpg" from Wikimedia Commons, public domain. Source: https://commons.wikimedia.org/wiki/File:Common_clownfish.jpg

## License

MIT, see [LICENSE](LICENSE).
