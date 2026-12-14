#!/usr/bin/env bash
# Ladlelog go-live: test, deploy to Cloudflare Workers, make the repo public, tag and release v1.0.0,
# then check the live site. Stops at the first failure. Never prints secret values.
set -euo pipefail
cd "$(dirname "$0")/.."

REPO="MH1044/meal-snap"
WORKER="ladlelog"
TAG="v1.0.0"
export WRANGLER_SEND_METRICS=false

say() { printf '\n==> %s\n' "$*"; }
notify() {
  if [ -n "${NTFY_TOPIC:-}" ]; then
    curl -s -H "Title: meal-snap" -d "$1" "https://ntfy.sh/$NTFY_TOPIC" >/dev/null || true
  fi
}
fail() { printf '\nGO-LIVE STOPPED: %s\n' "$*" >&2; notify "meal-snap go-live stopped: $*"; exit 1; }

say "Preflight"
for v in CLOUDFLARE_API_TOKEN CLOUDFLARE_ACCOUNT_ID; do
  if [ -z "${!v:-}" ]; then fail "$v is not set in the environment"; fi
  echo "$v: SET"
done
gh auth status >/dev/null 2>&1 || fail "gh is not logged in"
git diff --quiet || fail "uncommitted changes in the working tree"
[ "$(git rev-parse --abbrev-ref HEAD)" = "main" ] || fail "not on main"

say "Work out the live address"
CF_API="https://api.cloudflare.com/client/v4"
auth=(-H "Authorization: Bearer ${CLOUDFLARE_API_TOKEN}")
SITE_URL="${SITE_URL:-}"
CUSTOM_DOMAIN=""
if [ -n "${DOMAIN:-}" ]; then
  zones=$(curl -s "${auth[@]}" "$CF_API/zones?name=${DOMAIN}&account.id=${CLOUDFLARE_ACCOUNT_ID}")
  if grep -q '"count":1' <<<"$zones"; then
    CUSTOM_DOMAIN="$DOMAIN"
    SITE_URL="https://${DOMAIN}"
    echo "Custom domain ${DOMAIN} is a zone in this account."
  else
    echo "Domain ${DOMAIN} is not a zone in this account; using workers.dev."
  fi
fi
if [ -z "$SITE_URL" ]; then
  sub=$(curl -s "${auth[@]}" "$CF_API/accounts/${CLOUDFLARE_ACCOUNT_ID}/workers/subdomain" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{process.stdout.write(JSON.parse(s).result.subdomain||"")}catch{}})')
  [ -n "$sub" ] || fail "could not read the workers.dev subdomain (enable workers.dev in the Cloudflare dashboard)"
  SITE_URL="https://${WORKER}.${sub}.workers.dev"
fi
export SITE_URL
echo "Live address: $SITE_URL"

say "Record the live address in the repo"
node -e '
const fs=require("fs");const u=process.env.SITE_URL;
const p="src/config/site.json";const j=JSON.parse(fs.readFileSync(p,"utf8"));j.siteUrl=u;fs.writeFileSync(p,JSON.stringify(j,null,2)+"\n");
const r=fs.readFileSync("README.md","utf8").replace("**[LIVE URL — coming soon]**","**["+u+"]("+u+")**");fs.writeFileSync("README.md",r);'
if [ -n "$CUSTOM_DOMAIN" ]; then
  node -e '
const fs=require("fs");let s=fs.readFileSync("wrangler.jsonc","utf8");
if(!s.includes("custom_domain")) s=s.replace(/\n}\s*$/, ",\n  \"routes\": [{ \"pattern\": \""+process.env.DOMAIN+"\", \"custom_domain\": true }]\n}\n");
fs.writeFileSync("wrangler.jsonc",s);'
fi

say "Build and test (stops on any failure)"
npm ci --no-audit --no-fund
npx playwright install chromium >/dev/null
npm run typecheck
npm run lint
npm test
npm run build
npm audit --audit-level=high
npm run e2e

say "Deploy to Cloudflare Workers"
npx wrangler deploy

say "Commit the live address"
git add src/config/site.json README.md wrangler.jsonc
git commit -m "Set the live address for canonical links and the README

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" || true
git push origin main

say "Repository secrets and variables for the deploy workflow"
printf %s "$CLOUDFLARE_API_TOKEN" | gh secret set CLOUDFLARE_API_TOKEN --repo "$REPO"
printf %s "$CLOUDFLARE_ACCOUNT_ID" | gh secret set CLOUDFLARE_ACCOUNT_ID --repo "$REPO"
gh variable set SITE_URL --repo "$REPO" --body "$SITE_URL"
gh api -X PUT "repos/$REPO/environments/production" >/dev/null

say "Make the repository public"
gh repo edit "$REPO" --visibility public --accept-visibility-change-consequences

say "Tag $TAG and create the GitHub release"
rm -f ladlelog-dist.zip
if command -v zip >/dev/null 2>&1; then
  (cd dist && zip -qr ../ladlelog-dist.zip .)
else
  powershell -NoProfile -Command "Compress-Archive -Path 'dist\\*' -DestinationPath 'ladlelog-dist.zip' -Force"
fi
git tag -a "$TAG" -m "Ladlelog $TAG"
git push origin "$TAG"
gh release create "$TAG" "ladlelog-dist.zip#Static site (dist)" --repo "$REPO" --title "Ladlelog $TAG" --notes-file CHANGELOG.md
rm -f ladlelog-dist.zip

say "Check the live site"
ok=""
for i in 1 2 3 4 5 6; do
  code=$(curl -s -o /tmp/ladlelog-live.html -w '%{http_code}' "$SITE_URL/") || code=000
  if [ "$code" = "200" ] && grep -q '<title>Ladlelog' /tmp/ladlelog-live.html; then ok=1; break; fi
  echo "Attempt $i: HTTP $code; retrying in 10 s"
  sleep 10
done
[ -n "$ok" ] || fail "live site did not return 200 with the Ladlelog title"
app=$(curl -s -o /dev/null -w '%{http_code}' "$SITE_URL/app/")
[ "$app" = "200" ] || fail "/app/ returned HTTP $app"

say "LIVE"
echo "Site:    $SITE_URL/"
echo "App:     $SITE_URL/app/"
echo "Repo:    https://github.com/$REPO"
echo "Release: https://github.com/$REPO/releases/tag/$TAG"
notify "LIVE: Ladlelog is at $SITE_URL"
