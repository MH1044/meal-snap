# Security policy

## Reporting a problem

Please report security problems privately through
[GitHub security advisories](https://github.com/MH1044/meal-snap/security/advisories/new), not in public issues.
Include steps to reproduce and the impact you expect. You should get a reply within 7 days.

## Scope

- The web app and static site in this repository.
- The Cloudflare Worker route at `/api/publik/*` (`worker/`).

## How data is protected

- Diary data is stored only in the browser (IndexedDB) and never sent to the project.
- AI keys are stored in the site's own browser storage and sent only to their provider.
- The publik route keeps the signed-in person's publik key in an AES-GCM encrypted, `HttpOnly`, `Secure`,
  `SameSite=Strict` cookie, refuses cross-site requests, rate-limits per IP, forwards only documented publik
  endpoints and logs no request bodies.
- A strict Content-Security-Policy limits scripts to the site itself and network access to the listed services.

## Supported versions

Only the latest release is supported.
