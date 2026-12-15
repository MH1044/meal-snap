# Contributing to Ladlelog

Thanks for helping. Ladlelog is a small, privacy-first food diary, so a few rules keep it that way.

## Product limits

Please do not propose or add:

- weight-loss programmes, targets that push restriction, streaks or streak pressure;
- medical, nutrition or diabetes guidance, or insulin or dose calculations;
- accounts of our own, analytics beyond publik’s count of people using the app, trackers, adverts or third-party scripts and fonts;
- anything that sends diary data off the device.

Wording matters: describe the app as a food diary that estimates, keep “Estimates can be wrong” next to AI
results, and make no claims about accuracy, health outcomes or weight.

## Getting set up

```bash
npm ci
npx playwright install chromium
npm run dev
```

Before opening a pull request, run:

```bash
npm run typecheck && npm run lint && npm test && npm run build && npm run build:app && npm run e2e
cargo test --manifest-path src-tauri/Cargo.toml
```

## Code style

- TypeScript in strict mode. Pure logic goes in `src/lib` with unit tests; UI goes in `src/app`.
- Store every nutrient value as a `{ low, high }` range. Never display false precision.
- New network endpoints must be added to the Content-Security-Policy in `public/_headers` and `src-tauri/tauri.conf.json` and listed on the
  privacy page.
- Keep dependencies minimal and pinned to exact versions. Explain any new dependency in the pull request.
- Do not remove or weaken tests to make them pass.

## Licence

By contributing you agree that your contribution is licensed under the GNU AGPL-3.0-only, the same licence as
the project.

## publik API

- Base URL: https://publikhq.com/api/v1. Models: `publik-fast`, `publik-balanced`, `publik-smart` or a `vendor/model` name.
- Sign in with publik is the app’s first screen. It runs inside the app, never in a browser (`src-tauri/src/publik.rs`).
- Each installation has its own `pk_` key from `POST /installs`. Never print, log or commit one, or pass it to the page.
- The app token in `src-tauri/publik-app-token.txt` is public by design.
- Show use as a share of the plan, never as an amount of money. Phones show no plan and no price.
