# Contributing to Ladlelog

Thanks for helping. Ladlelog is a small, privacy-first food diary, so a few rules keep it that way.

## Product limits

Please do not propose or add:

- weight-loss programmes, targets that push restriction, streaks or streak pressure;
- medical, nutrition or diabetes guidance, or insulin or dose calculations;
- accounts, analytics, trackers, adverts or third-party scripts and fonts;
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
npm run typecheck && npm run lint && npm test && npm run build && npm run e2e
```

## Code style

- TypeScript in strict mode. Pure logic goes in `src/lib` with unit tests; UI goes in `src/app`.
- Store every nutrient value as a `{ low, high }` range. Never display false precision.
- New network endpoints must be added to the Content-Security-Policy in `public/_headers` and listed on the
  privacy page.
- Keep dependencies minimal and pinned to exact versions. Explain any new dependency in the pull request.
- Do not remove or weaken tests to make them pass.

## Licence

By contributing you agree that your contribution is licensed under the GNU AGPL-3.0-only, the same licence as
the project.
