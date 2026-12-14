# Known issues

Open problems and limits in the current version. Each says what is affected and why.

## publik is "not available yet" until the site's publik route is configured

The `/api/publik/*` route is implemented and unit-tested against publik's documented hosted-web flow (`/installs`,
`/wallet`, `/telemetry`, `/chat/completions`). It needs an app token (`PUBLIK_APP_TOKEN`), which publik issues only
after the app is listed, plus two secrets of our own. Until those are set, choosing publik shows "publik is not available
yet on this site" and nothing is sent. It has not been tested against the live publik service.

publik's documentation does not show how to send images to `/chat/completions`. The route forwards the same
OpenAI-style `image_url` content part used by the other providers. This must be confirmed once the route is live, and
the default model (`publik-fast`) must be confirmed to accept images; if it does not, change the default to a publik tier
that does.

## Live AI provider tests were not run

No `OPENROUTER_TEST_KEY` or `PUBLIK_TEST_KEY` was available, so `tests/e2e/ai-live.spec.ts` was skipped. Every adapter's
request format, headers and error handling are covered by unit tests and by browser tests with mocked responses.
CORS for OpenAI, Anthropic (with `anthropic-dangerous-direct-browser-access`), OpenRouter's key exchange and Open Food
Facts was checked with real preflight requests.

## Chrome built-in AI and Ollama were not tested with a real model

The Chrome Prompt API option appears only when the browser exposes `LanguageModel`, and the Ollama option needs Ollama
running with `OLLAMA_ORIGINS` set. Neither was available in the test environment. Only `localhost:11434` and
`127.0.0.1:11434` are allowed by the Content-Security-Policy, so an Ollama server on another machine needs the policy
changed when self-hosting.

## Supporter purchase and some donation links are placeholders

The Polar product and checkout link could not be created (no Polar token, and the organisation is not yet approved).
The support page shows a clearly marked "coming soon" placeholder. GitHub Sponsors, Ko-fi and Liberapay links are hidden
until those accounts exist.

## Canonical URLs need the live address

Canonical links, Open Graph URLs and the sitemap are built from `SITE_URL`. The default in `src/config/site.json` is a
placeholder until the live address is known; `scripts/go-live.sh` sets it from the Cloudflare account before deploying.

## Minor behaviour found in testing, not yet changed

- Foods waiting in the Add food review are kept only while that screen is open. Leaving for another screen (or using
  browser Back) discards them without a warning.
- Browser Back while the Edit food dialog is open leaves the screen rather than just closing the dialog.
- A photo estimate shows at most 20 foods. A reply with more items is cut to 20 without a message.
- The Edit food dialog and the review screen show amounts in the unit the food was logged in (for example grams), even
  when portion weights are set to ounces; the diary itself shows ounces.
- A new typed-in food starts with the unit "servings"; switch the Unit to grams for a weight.
- In Settings, a rejected daily reference value (zero, negative or not a number) stays visible in its field until the
  page is reloaded, although the previous valid value is the one used.
- A very long name with no spaces wraps into a narrow column on the Today screen.

## Layout shift while the app opens

Lighthouse reports some layout shift on `/app/` while the diary loads from IndexedDB and the web fonts swap in. The
performance score still meets the budget (0.9 on mobile).
