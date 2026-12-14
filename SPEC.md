# Ladlelog: product spec

Codename `meal-snap`. Licence AGPL-3.0-only. Last reviewed 2026-12-14.

## What it is

A private food diary for adults that estimates what is on a plate from a photo, then lets
the person confirm or correct every item before it is saved. It is an alternative to paid
photo calorie apps (such as Cal AI) and to the paywalled scanning in MyFitnessPal. It runs
in the browser as an installable, offline-first web app. There is no account, and the diary
never leaves the device.

It is a diary that estimates. It is not a weight-loss programme, a medical device or a
source of medical or diabetes guidance.

## Users and jobs

People: adults (18+) who want a quick, private record of what they eat without a subscription.

| Job | How Ladlelog does it |
| --- | --- |
| "Log a meal quickly" | Photo, then the AI's estimate, then confirm. Or scan a barcode, search Open Food Facts, pick a saved food or type it in. |
| "Know roughly what I ate" | Totals are always ranges ("about 450–600 kcal"), never false precision. |
| "Keep it private" | Everything stays in IndexedDB on the device. Export or delete it at any time. |
| "Log without seeing numbers" | "Hide numbers" mode shows foods and meals only. |
| "Look back over a week" | Week view with ranges or, with numbers hidden, meals logged per day. |
| "Use it without AI" | Barcode, search, saved foods and manual entry all work with AI off. |

## Screens

Website (static, readable without JavaScript):

- `/`: landing page: headline, screenshots, privacy promise, how AI and its costs work, FAQ, support.
- `/alternatives/cal-ai/`, `/alternatives/myfitnesspal/`: honest, dated comparison tables with sources.
- `/privacy/`, `/terms/` (18+), `/support/` (pricing and donations), `/404.html`.

App (`/app/`, a single-page Preact app with hash routes):

1. **Today** (`#/`): date switcher, meals (breakfast, lunch, dinner, snacks), items with
   ranges, day total range, day note, "Add food" button.
2. **Add food** (`#/add?meal=…&date=…`): tabs for Photo, Barcode, Search, Saved foods, Manual.
   - Photo: take a photo or upload one. It is downscaled locally (longest edge 768 px, JPEG,
     with no EXIF). The third-party AI notice is shown before the first send to each provider.
     The results are shown as an editable list with confidence levels and "Estimates can be wrong".
   - Barcode: live camera scan (native BarcodeDetector, or a self-hosted WASM fallback),
     scan from an image, or type the number in. The product is then looked up in Open Food Facts.
   - Search: an Open Food Facts text search (on submit, never as you type) with local caching.
   - Saved foods: the person's custom foods.
   - Manual: name, portion, optional energy and macros, "save as custom food".
3. **Review** (part of Add): each candidate item can have its name, portion and grams
   changed, be looked up in Open Food Facts, be removed, or be confirmed. Nothing is saved
   until the person presses "Save to diary".
4. **Week** (`#/week`): the last 7 days as range bars, or meal counts when numbers are hidden.
   There are no streaks, goals or judgements.
5. **Settings** (`#/settings`): AI provider (publik, own key, local, off), model IDs, keys
   with "Forget key", photo retention, hide numbers, units (g/oz, kcal/kJ), daily reference
   values (off by default), export CSV/JSON, import JSON, delete all data, Beat support link.
6. **About** (`#/about`): what the app is and is not, Open Food Facts attribution, Beat
   support link, licence and source.

## Data model (IndexedDB database `ladlelog`, version 1)

| Store | Key | Fields |
| --- | --- | --- |
| `entries` | `id` | `date` (YYYY-MM-DD), `meal`, `name`, `amount`, `unit` (`g`, `ml`, `serving`), `grams` {low, high} or null, `nutrients` {kcal, protein, carbs, fat} each {low, high} or null, `source` (`ai`, `barcode`, `search`, `custom`, `manual`), `confidence` (`low`, `medium`, `high`) or null, `offCode`, `photoId`, `createdAt` |
| `dayNotes` | `date` | `text`, `updatedAt` |
| `customFoods` | `id` | `name`, `per` {amount, unit}, `nutrients` per that amount (exact values), `createdAt` |
| `photos` | `id` | `blob` (downscaled JPEG), `createdAt` |
| `offCache` | `key` | `data`, `fetchedAt` (cached for 30 days) |
| `kv` | `key` | settings and flags (see below) |

Settings (`kv:settings`): `hideNumbers`, `massUnit` (`g` or `oz`), `energyUnit` (`kcal` or
`kJ`), `keepPhotos` (default true), `reference` {enabled: false, kcal, protein, carbs, fat},
`ai` {provider, models per provider, noticeAccepted per provider}. Keys are kept separately
in `localStorage` under `ladlelog.key.<provider>`, so "Forget key" is one removal.

### Ranges

Each value is stored as {low, high}. Uncertainty comes from the source of the portion:
weighed or exact label serving ±10%, estimated by the person ±25%, AI estimate as returned
by the model (the low and high grams the model gives, widened to at least ±20%). Display
rounding: energy to the nearest 10 kcal (or 50 kJ), macros to the nearest gram. If low and
high round to the same value, the display still says "about".

## AI calls

There is one vision call per photo, and only when the person presses "Estimate". Nothing
is sent automatically. The request has a fixed text prompt (about 350 tokens) and one
downscaled JPEG (768 px longest edge, typically 60–150 KB). It asks for strict JSON:
`{items: [{name, portion, grams_low, grams_high, kcal_low, kcal_high, protein_g, carbs_g, fat_g, confidence, search_term}]}`.

| Provider | Default model (editable) | Est. cost per photo |
| --- | --- | --- |
| publik (via `/api/publik/*`) | `publik-fast` (cheapest tier) | Under 1 publik "typical use". About US$0.001 at Fast, about US$0.01 at Balanced (from publik's plan maths: US$8 ≈ 800 uses at Balanced). Shown per call from `x-publik-charge-micros`. |
| OpenRouter (Connect or key) | `google/gemini-2.5-flash-lite` | about 900 input + 300 output tokens ≈ US$0.0002 |
| OpenAI (key) | `gpt-6-luna` | ≈ US$0.0003 |
| Anthropic (key) | `claude-haiku-5-5` | ≈ US$0.0003 |
| Ollama (local) | `llava` (any vision model) | free, runs locally |
| Chrome built-in (Prompt API) | built in | free, on the device |

With AI off, barcode, search, saved foods and manual entry all still work.

## Non-goals

No weight-loss programmes, no targets that push restriction, no streaks or streak pressure,
no medical or diabetes guidance, no insulin or dose calculations, no accounts, no analytics
or trackers, no marketing to under-18s, and no claims about accuracy, health outcomes or
weight loss.
