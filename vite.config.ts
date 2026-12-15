/// <reference types="vitest/config" />
import { defineConfig, type Plugin } from 'vite';
import preact from '@preact/preset-vite';
import { resolve, sep } from 'node:path';
import { readdirSync, rmSync, statSync, writeFileSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import site from './src/config/site.json' with { type: 'json' };
import { APP_PAGES, PAGES, pickParts, renderAppHead, renderAppHeader, renderFooter, renderHead, renderHeader } from './site.config.ts';

const SITE_URL = (process.env.SITE_URL || site.siteUrl).replace(/\/$/, '');

/** Expands <!--@head {...}-->, <!--@header--> and <!--@footer--> in static pages. */
function partials(app: boolean): Plugin {
  return {
    name: 'ladlelog-partials',
    transformIndexHtml: {
      order: 'pre',
      handler(html) {
        return pickParts(html.replace(/\r\n/g, '\n'), app)
          .replace(/<!--@head (\{[\s\S]*?\})-->/, (_m, json: string) => (app ? renderAppHead(JSON.parse(json)) : renderHead(JSON.parse(json), SITE_URL)))
          .replace(/<!--@header-->/g, app ? renderAppHeader() : renderHeader())
          .replace(/<!--@footer-->/g, app ? '' : renderFooter());
      },
    },
  };
}

function walk(dir: string, base = dir): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = resolve(dir, f);
    return statSync(p).isDirectory() ? walk(p, base) : [p.slice(base.length + 1).split(sep).join('/')];
  });
}

/** Writes sw.js (precache of every built file), sitemap.xml and robots.txt after the build. */
function postBuild(): Plugin {
  return {
    name: 'ladlelog-postbuild',
    apply: 'build',
    closeBundle() {
      const out = resolve(import.meta.dirname, 'dist');
      const files = walk(out).filter((f) => !/^(sw\.js|_headers|robots\.txt|sitemap\.xml)$/.test(f) && !f.endsWith('.map'));
      const urls = files
        // Large or rarely needed files are cached on first use instead of at install.
        .filter((f) => !/^(og|screenshots)\//.test(f) && !/\.(wasm|woff)$/.test(f))
        .map((f) => '/' + f.replace(/(^|\/)index\.html$/, '$1'));
      const hash = createHash('sha256');
      for (const f of files.sort()) hash.update(f).update(readFileSync(resolve(out, f)));
      const version = hash.digest('hex').slice(0, 12);
      const tpl = readFileSync(resolve(import.meta.dirname, 'src/sw-template.js'), 'utf8');
      writeFileSync(resolve(out, 'sw.js'), tpl.replace('__VERSION__', version).replace('__PRECACHE__', JSON.stringify(urls)));
      const sitemap = PAGES.filter((p) => p.sitemap)
        .map((p) => `  <url><loc>${SITE_URL}${p.path}</loc><lastmod>${site.lastReviewed}</lastmod></url>`)
        .join('\n');
      writeFileSync(resolve(out, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${sitemap}\n</urlset>\n`);
      writeFileSync(resolve(out, 'robots.txt'), `User-agent: *\nAllow: /\nDisallow: /api/\n\nSitemap: ${SITE_URL}/sitemap.xml\n`);
    },
  };
}

/** The downloaded app does not carry the website's own files. */
function trimApp(): Plugin {
  return {
    name: 'ladlelog-trim-app',
    apply: 'build',
    closeBundle() {
      for (const f of ['_headers', 'manifest.webmanifest', 'og', 'screenshots']) rmSync(resolve(import.meta.dirname, 'dist-app', f), { recursive: true, force: true });
    },
  };
}

/** `vite build` makes the website in dist/; `vite build --mode app` makes the downloaded app's pages in dist-app/. */
export default defineConfig(({ mode }) => {
  const app = mode === 'app';
  return {
  plugins: [preact({ prerender: { enabled: false } }), partials(app), app ? trimApp() : postBuild()],
  build: {
    outDir: app ? 'dist-app' : 'dist',
    target: 'es2022',
    sourcemap: false,
    rollupOptions: {
      input: Object.fromEntries(PAGES.filter((p) => !app || APP_PAGES.includes(p.id)).map((p) => [p.id, resolve(import.meta.dirname, p.file)])),
    },
  },
  server: { port: 5173, strictPort: true },
  preview: { port: 4173, strictPort: true },
  test: {
    include: ['tests/unit/**/*.test.ts'],
    environment: 'node',
    setupFiles: ['tests/unit/setup.ts'],
  },
  };
});
