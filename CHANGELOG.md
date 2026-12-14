# Changelog

All notable changes are listed here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and versions follow [Semantic Versioning](https://semver.org/).

## [1.0.0] - 2026-12-14

### Added

- Food diary with breakfast, lunch, dinner and snacks, day notes, and day and meal totals shown as ranges.
- Logging by photo (AI estimate, reviewed before saving), barcode (camera, photo or typed), Open Food Facts search,
  saved foods and typing.
- AI options: publik (through the site's `/api/publik/*` route), your own key (OpenRouter Connect or key,
  OpenAI, Anthropic), local (Ollama, Chrome built-in AI) or off. A notice shows what is sent before the first photo.
- Local photo downscaling to 768 px without metadata, and a setting to stop keeping photos.
- Week view with range bars and no streaks or goals.
- Settings: hide numbers, g/oz and kcal/kJ, daily reference values (off by default), editable model IDs,
  Forget key, CSV and JSON export, JSON import and delete all data.
- Offline support after the first visit, installable web app, dark mode.
- Landing page, comparison pages, privacy, terms, support and 404 pages.
