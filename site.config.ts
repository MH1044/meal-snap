import site from './src/config/site.json' with { type: 'json' };
import links from './src/config/links.json' with { type: 'json' };

export interface PageDef {
  id: string;
  file: string;
  path: string;
  sitemap: boolean;
}

export const PAGES: PageDef[] = [
  { id: 'home', file: 'index.html', path: '/', sitemap: true },
  { id: 'app', file: 'app/index.html', path: '/app/', sitemap: true },
  { id: 'alt-cal-ai', file: 'alternatives/cal-ai/index.html', path: '/alternatives/cal-ai/', sitemap: true },
  { id: 'alt-mfp', file: 'alternatives/myfitnesspal/index.html', path: '/alternatives/myfitnesspal/', sitemap: true },
  { id: 'privacy', file: 'privacy/index.html', path: '/privacy/', sitemap: true },
  { id: 'support', file: 'support/index.html', path: '/support/', sitemap: true },
  { id: 'terms', file: 'terms/index.html', path: '/terms/', sitemap: true },
  { id: 'notfound', file: '404.html', path: '/404.html', sitemap: false },
];

export interface HeadOptions {
  title: string;
  description: string;
  path: string;
  noindex?: boolean;
  jsonld?: boolean;
}

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export function renderHead(o: HeadOptions, siteUrl: string): string {
  const url = siteUrl + o.path;
  const og = `${siteUrl}/og/og-1200x630.png`;
  const t = esc(o.title);
  const d = esc(o.description);
  const jsonld = o.jsonld
    ? `<script type="application/ld+json">${JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'SoftwareApplication',
        name: site.name,
        description: site.tagline,
        applicationCategory: 'HealthApplication',
        operatingSystem: 'Any (web browser)',
        url: siteUrl + '/app/',
        license: 'https://www.gnu.org/licenses/agpl-3.0.html',
        isAccessibleForFree: true,
        offers: { '@type': 'Offer', price: '0', priceCurrency: 'GBP' },
      })}</script>`
    : '';
  return `<meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
    <title>${t}</title>
    <meta name="description" content="${d}" />
    ${o.noindex ? '<meta name="robots" content="noindex" />' : `<link rel="canonical" href="${url}" />`}
    <meta name="theme-color" content="#f4ecdc" media="(prefers-color-scheme: light)" />
    <meta name="theme-color" content="#14211b" media="(prefers-color-scheme: dark)" />
    <meta name="color-scheme" content="light dark" />
    <link rel="icon" href="/icons/icon.svg" type="image/svg+xml" />
    <link rel="icon" href="/icons/icon-32.png" sizes="32x32" type="image/png" />
    <link rel="apple-touch-icon" href="/icons/apple-touch-icon.png" />
    <link rel="manifest" href="/manifest.webmanifest" />
    <meta property="og:type" content="website" />
    <meta property="og:site_name" content="${site.name}" />
    <meta property="og:title" content="${t}" />
    <meta property="og:description" content="${d}" />
    <meta property="og:url" content="${url}" />
    <meta property="og:image" content="${og}" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />
    <meta property="og:image:alt" content="${site.name}: a private food diary that estimates from photos" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${t}" />
    <meta name="twitter:description" content="${d}" />
    <meta name="twitter:image" content="${og}" />
    ${jsonld}`;
}

export function renderHeader(): string {
  return `<a class="skip" href="#main">Skip to content</a>
  <header class="site-header">
    <div class="wrap site-header__row">
      <a class="brand" href="/" aria-label="${site.name} home">
        <img src="/icons/icon.svg" alt="" width="32" height="32" />
        <span>${site.name}</span>
      </a>
      <nav aria-label="Main">
        <ul class="nav">
          <li><a href="/privacy/">Privacy</a></li>
          <li><a href="/support/">Support</a></li>
          <li><a class="btn btn--small" href="/app/">Open the app</a></li>
        </ul>
      </nav>
    </div>
  </header>`;
}

/** Supporter purchase and donation links from src/config/links.json. Unset links are not shown. */
export function renderSupportLinks(): string {
  const p = links.polar.supporterLifetime;
  const polar = p.url && !p.placeholder
    ? `<p><a class="btn" href="${esc(p.url)}">Become a supporter: ${esc(p.price)}</a></p>`
    : `<p><span class="btn" aria-disabled="true" style="opacity:.6;cursor:default">Supporter (lifetime), ${esc(p.price)}: coming soon</span></p>
       <p class="placeholder-note">Placeholder: the supporter checkout is not open yet. It will appear here once the payment account is approved.</p>`;
  const d = links.donations;
  const items = [
    d.githubSponsors ? `<li><a href="${esc(d.githubSponsors)}">GitHub Sponsors</a></li>` : '',
    d.kofi ? `<li><a href="${esc(d.kofi)}">Ko-fi</a></li>` : '',
    d.liberapay ? `<li><a href="${esc(d.liberapay)}">Liberapay</a></li>` : '',
  ].filter(Boolean);
  const donations = items.length ? `<ul>${items.join('')}</ul>` : '<p class="placeholder-note">Donation links are coming soon.</p>';
  return `<h2 id="supporter">Supporter (lifetime)</h2>
    <p>A one-time ${esc(p.price.replace(', one time', ''))} purchase that says “thank you” and helps pay for hosting and development. It does not unlock anything: every feature is free for everyone.</p>
    ${polar}
    <h2 id="donate">Donate</h2>
    <p>Prefer to give what you like, once or monthly?</p>
    ${donations}`;
}

export function renderFooter(): string {
  return `<footer class="site-footer">
    <div class="wrap site-footer__grid">
      <div>
        <p class="site-footer__brand">${site.name}</p>
        <p>A food diary that estimates. Estimates can be wrong. Not medical advice. For adults (18+).</p>
        <p>Struggling with food or eating? In the UK, <a href="https://www.beateatingdisorders.org.uk/get-information-and-support/get-help-for-myself/">Beat</a> offers free, confidential support: England 0808 801 0677, Scotland 0808 801 0432, Wales 0808 801 0433, Northern Ireland 0808 801 0434.</p>
      </div>
      <nav aria-label="Footer">
        <ul class="footer-links">
          <li><a href="/app/">Open the app</a></li>
          <li><a href="/privacy/">Privacy</a></li>
          <li><a href="/terms/">Terms</a></li>
          <li><a href="/support/">Support and pricing</a></li>
          <li><a href="/alternatives/cal-ai/">Compared with Cal AI</a></li>
          <li><a href="/alternatives/myfitnesspal/">Compared with MyFitnessPal</a></li>
        </ul>
      </nav>
      <div>
        <p>Free software under the <a href="https://www.gnu.org/licenses/agpl-3.0.html">GNU AGPL-3.0</a>. <a href="${site.repoUrl}">Source code</a>.</p>
        <p>Food data from <a href="https://world.openfoodfacts.org">Open Food Facts</a>, available under the <a href="https://opendatacommons.org/licenses/odbl/1-0/">Open Database Licence</a>.</p>
        <p>Built with AI assistance.</p>
        <p>The ${site.name} name and logo are not covered by the code licence.</p>
      </div>
    </div>
  </footer>`;
}
