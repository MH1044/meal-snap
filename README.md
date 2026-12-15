# Ladlelog

**A private food diary that estimates from photos.** Snap a photo, scan a barcode, search or just type. Ladlelog estimates what is on the plate, you check every item, and the diary never leaves your device.

Ladlelog is a free, open-source alternative to paid photo calorie apps and paywalled barcode scanning. You download it, sign in with [publik](https://publikhq.com), and your diary stays on your device.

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
- **Works offline** once you have signed in. Photo estimates, search and new barcode lookups need a connection.

Ladlelog is a diary for adults (18+). It is not a weight-loss programme, a medical device or a source of medical or diabetes advice.

## Download

Ladlelog runs on Windows, Mac and Android. The files are on the [releases page](https://github.com/MH1044/meal-snap/releases):

| Device | File | The first time you open it |
| --- | --- | --- |
| Windows 10 or 11 | `Ladlelog_…_x64-setup.exe` | Windows may say it does not know the publisher. Choose **More info**, then **Run anyway**. |
| Mac (macOS 11 or newer) | `Ladlelog_…_universal.dmg` | The Mac may block it. Open **System Settings → Privacy & Security** and choose **Open Anyway**. |
| Android 7 or newer | `Ladlelog_android.apk` | Allow your browser to install apps when Android asks. |

These warnings appear because the app is not signed with a paid publisher certificate. An iPhone version builds and runs in the simulator, but it cannot be installed on an iPhone until it is signed with an Apple developer account.

Open Ladlelog and press **Sign in with publik**. The diary opens once you have signed in.

## Privacy

- Your diary, notes, saved foods, photos and settings are stored only in the app on your device.
- You sign in with publik. publik counts that the app was opened, with nothing from your diary. You can turn the counting off in Settings.
- No adverts, no trackers and no third-party scripts or fonts.
- Photos are shrunk on your device (768 px, re-encoded without location or camera data) before any AI sees them, and only when you press “Estimate”.
- Before the first photo is sent, the app shows exactly what will be sent and to whom.
- Your publik key is kept in the app’s private folder. Any other AI keys you add are stored only on your device and sent only to their own provider.

The [privacy page](privacy/index.html) lists every request that can leave your device.

## AI providers and costs

Each photo makes one AI request. You choose who runs it:

| Option | Setup | Who you pay |
| --- | --- | --- |
| **publik** | Nothing more: you are signed in already | publik, through your own publik account. Settings shows how much of your plan is left. |
| **Your own key** | Paste an OpenRouter, OpenAI or Anthropic key in Settings | The provider |
| **Local** | Ollama on your computer | Free |
| **Off** | Nothing | Free; barcode, search and typing still work |

Model IDs are editable in Settings. For Ollama, pull a vision model such as `llava`.

## Build it yourself

Requirements: Node.js 22 or newer, Rust 1.95 or newer, and [Tauri’s requirements](https://tauri.app/start/prerequisites/) for your computer.

```bash
npm ci
npx tauri build        # the app for the computer you are on
```

`.github/workflows/apps.yml` shows how the Android and iPhone versions are built.

Full checks:

```bash
npx playwright install chromium
npm run typecheck && npm run lint && npm test
npm run build && npm run build:app
npm run e2e
cargo test --manifest-path src-tauri/Cargo.toml
```

On Windows, `node scripts/try-app.mjs` opens the real app against a stand-in for publik on your own computer and walks through signing in, a photo estimate and signing out.

The same code also builds a website (`npm run build`), with publik reached through a small Cloudflare Worker in `worker/`.

## Project layout

```
index.html, app/, alternatives/, privacy/, support/, terms/, 404.html   pages (Vite multi-page)
site.config.ts         shared head, header and footer for static pages
src/app/               the diary (Preact)
src/lib/               storage, range maths, Open Food Facts, barcode, image, AI adapters
src-tauri/             the downloadable app: its window, Sign in with publik, saving files
worker/                Cloudflare Worker for the website version
tests/unit, tests/e2e  Vitest and Playwright tests
```

## Contributing

Bug reports, fixes and translations are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) first. Please keep to the product’s limits: no weight-loss programmes, restrictive targets, streaks, medical guidance or accounts.

## Getting help

If food or eating feel hard, in the UK you can contact [Beat](https://www.beateatingdisorders.org.uk/get-information-and-support/get-help-for-myself/) on 0808 801 0677 (England), 0808 801 0432 (Scotland), 0808 801 0433 (Wales) or 0808 801 0434 (Northern Ireland).

## Built with AI assistance

Most of the code, tests and text in this repository were written with the help of an AI coding assistant, directed and reviewed by the maintainer. How it was checked:

- Unit tests (Vitest, and Cargo for the app shell) cover signing in with publik, range maths, portion scaling, export and import, storage, Open Food Facts parsing, every AI adapter’s request format, the OpenRouter PKCE flow and the Worker.
- Around 100 browser tests (Playwright, desktop Chromium and an emulated Pixel 7) click through the diary: logging by typing, barcode, photo and search, editing, offline reloads, export and import, settings, the provider notice and error handling.
- Automated accessibility checks (axe) run on every page and app screen in light and dark mode, and Lighthouse budgets run in CI.
- Third-party services are mocked in tests. Live checks against real AI providers run only when test keys are supplied.

Estimates come from AI models and food databases, and can be wrong.

## Licence

Code: [GNU Affero General Public Licence v3.0 only](LICENSE). Food data from Open Food Facts is available under the [Open Database Licence](https://opendatacommons.org/licenses/odbl/1-0/). The Ladlelog name and logo are not covered by the code licence; see [TRADEMARKS.md](TRADEMARKS.md).
