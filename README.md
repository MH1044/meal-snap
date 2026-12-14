# Ladlelog

**A private food diary that estimates from photos.** Snap a photo, scan a barcode, search or just type. Ladlelog estimates what is on the plate, you check every item, and the diary never leaves your device.

Ladlelog is a free, open-source alternative to paid photo calorie apps and paywalled barcode scanning. No account, no subscription, no analytics.

> Live site: **[LIVE URL — coming soon]**

![Ladlelog Today screen on a phone, showing meals with estimated energy ranges](public/screenshots/today-mobile.png)

| Check every estimate | A calm week view | Your settings, your data |
| --- | --- | --- |
| ![Review screen after a photo estimate](public/screenshots/review-desktop.png) | ![Week view with range bars](public/screenshots/week-desktop.png) | ![Settings screen](public/screenshots/settings-desktop.png) |

## What it does

- **Log food your way:** take or upload a photo, scan a barcode, search [Open Food Facts](https://world.openfoodfacts.org), pick a saved food, or type it in.
- **Check every item:** a photo estimate lists each food with a portion and a confidence level. Edit, look up or remove items before anything is saved. Estimates can be wrong.
- **Ranges, not false precision:** every total is shown as a range, such as “450–560 kcal”.
- **Day and week views:** meals, notes, totals and a seven-day view with no streaks or goals.
- **Hide numbers:** log foods without seeing energy or nutrient numbers anywhere.
- **Units:** grams or ounces, kcal or kJ. Daily reference values are off unless you turn them on.
- **Your data:** export CSV or JSON, import JSON, or delete everything in one click.
- **Works offline** after the first visit. Photo estimates, search and new barcode lookups need a connection.

Ladlelog is a diary for adults (18+). It is not a weight-loss programme, a medical device or a source of medical or diabetes advice.

## Privacy

- Your diary, notes, saved foods, photos and settings are stored only in your browser (IndexedDB).
- No account, no analytics, no trackers and no third-party scripts or fonts.
- Photos are shrunk on your device (768 px, re-encoded without location or camera data) before any AI sees them, and only when you press “Estimate”.
- Before the first photo is sent, the app shows exactly what will be sent and to whom.
- API keys are stored only in your browser and sent only to their own provider.

The [privacy page](privacy/index.html) lists every request that can leave your device.

## AI providers and costs

Each photo makes one AI request. You choose who runs it:

| Option | Setup | Typical cost per photo |
| --- | --- | --- |
| **publik** | Sign in with publik | About US$0.001 on the cheapest tier, from your publik balance. The cost is shown after each estimate. |
| **Your own key** | OpenRouter “Connect” (OAuth PKCE), or paste an OpenRouter, OpenAI or Anthropic key | Under US$0.001 with the default models (`google/gemini-2.5-flash-lite`, `gpt-6-luna`, `claude-haiku-5-5`) |
| **Local** | Ollama on your computer, or Chrome’s built-in AI where available | Free |
| **Off** | Nothing | Free; barcode, search and typing still work |

Model IDs are editable in Settings. For Ollama, allow the site’s origin with the `OLLAMA_ORIGINS` environment variable (for example `OLLAMA_ORIGINS=https://your-site.example`), restart Ollama and pull a vision model such as `llava`.

publik calls go through one small route on the same Cloudflare Worker that serves the site (`/api/publik/*`). It forwards only documented publik endpoints using the signed-in person’s own publik key, which is kept in an encrypted HttpOnly cookie on their device. It stores nothing and logs no request bodies. See `worker/publik.ts`.

## Run it locally

Requirements: Node.js 22 or newer.

```bash
npm ci
npm run dev          # http://localhost:5173 (app at /app/)
```

Full checks:

```bash
npx playwright install chromium
npm run typecheck && npm run lint && npm test
npm run build
npm run e2e          # serves dist/ with `wrangler dev`, tests desktop and mobile
npm run lhci         # Lighthouse budgets
```

## Self-hosting

`npm run build` writes a static site to `dist/`. Serve that folder from any static host; everything except publik works without a server.

To host it like the official site, on Cloudflare Workers with the publik route:

```bash
npx wrangler deploy
# optional, only after the app is listed on publik:
npx wrangler secret put PUBLIK_APP_TOKEN
npx wrangler secret put PUBLIK_INSTALL_SECRET   # openssl rand -hex 32
npx wrangler secret put PUBLIK_COOKIE_KEY       # openssl rand -hex 32
```

Set `SITE_URL` when building so canonical links and the sitemap use your address: `SITE_URL=https://your-site.example npm run build`. Security headers live in `public/_headers`; if you add another AI endpoint, add it to `connect-src` there.

## Project layout

```
index.html, app/, alternatives/, privacy/, support/, terms/, 404.html   pages (Vite multi-page)
site.config.ts         shared head, header and footer for static pages
src/app/               the diary app (Preact)
src/lib/               storage, range maths, Open Food Facts, barcode, image, AI adapters
worker/                Cloudflare Worker: the /api/publik/* route
tests/unit, tests/e2e  Vitest and Playwright tests
```

## Contributing

Bug reports, fixes and translations are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) first. Please keep to the product’s limits: no weight-loss programmes, restrictive targets, streaks, medical guidance or accounts.

## Support the project

Ladlelog is free. If it helps you, see the [support page](support/index.html) for a one-time supporter purchase and donation links. Every feature stays free either way.

If food or eating feel hard, in the UK you can contact [Beat](https://www.beateatingdisorders.org.uk/get-information-and-support/get-help-for-myself/) on 0808 801 0677 (England), 0808 801 0432 (Scotland), 0808 801 0433 (Wales) or 0808 801 0434 (Northern Ireland).

## Built with AI assistance

Most of the code, tests and text in this repository were written with the help of an AI coding assistant, directed and reviewed by the maintainer. How it was checked:

- 69 unit tests (Vitest) cover range maths, portion scaling, export and import, storage, Open Food Facts parsing, every AI adapter’s request format, the OpenRouter PKCE flow and the Worker.
- Around 100 browser tests (Playwright, desktop Chromium and an emulated Pixel 7) click through the real app served by `wrangler dev`: logging by typing, barcode, photo and search, editing, offline reloads, export and import, settings, the provider notice and error handling.
- Automated accessibility checks (axe) run on every page and app screen in light and dark mode, and Lighthouse budgets run in CI.
- Third-party services are mocked in tests. Live checks against real AI providers run only when test keys are supplied.

Estimates come from AI models and food databases, and can be wrong.

## Licence

Code: [GNU Affero General Public Licence v3.0 only](LICENSE). Food data from Open Food Facts is available under the [Open Database Licence](https://opendatacommons.org/licenses/odbl/1-0/). The Ladlelog name and logo are not covered by the code licence; see [TRADEMARKS.md](TRADEMARKS.md).
