import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import type { ClientConfig } from './src/config/schema';

// Which client to build: CLIENT=<folder under ../clients>, default sonshine.
const CLIENT = process.env.CLIENT || 'sonshine';
const dir = path.resolve(__dirname, '../clients', CLIENT);
if (!fs.existsSync(path.join(dir, 'client.ts'))) throw new Error(`No client config at clients/${CLIENT}/client.ts`);

// client.ts is TypeScript, so bundle it with esbuild before reading it here.
async function loadClient(): Promise<ClientConfig> {
  const out = await build({ entryPoints: [path.join(dir, 'client.ts')], bundle: true, write: false, format: 'esm', platform: 'node', logLevel: 'silent' });
  return (await import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'))).default;
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

// Writes the page title, meta tags and web app manifest from the client config.
function clientShell(c: ClientConfig, dir: string): Plugin {
  const manifest = JSON.stringify({
    name: c.name, short_name: c.shortName, description: c.meta.manifestDescription, start_url: './', scope: './', display: 'standalone',
    background_color: c.meta.background, theme_color: c.meta.themeColor,
    icons: [
      { src: 'icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
      { src: 'apple-touch-icon.png', sizes: '180x180', type: 'image/png' },
      // Android's install prompt looks for a 192px icon; clients that have one list it.
      ...(fs.existsSync(path.join(dir, 'public', 'icon-192.png')) ? [{ src: 'icon-192.png', sizes: '192x192', type: 'image/png' }] : []),
      { src: 'icon-512.png', sizes: '512x512', type: 'image/png' }
    ]
  }, null, 2) + '\n';
  const vars: Record<string, string> = { TITLE: c.meta.title, SHORT_NAME: c.shortName, DESCRIPTION: c.meta.description, THEME_COLOR: c.meta.themeColor, LANG: c.locale };
  return {
    name: 'client-shell',
    transformIndexHtml: html => html.replace(/%CLIENT_(\w+)%/g, (m, k) => (k in vars ? esc(vars[k]) : m)),
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (!req.url?.endsWith('/manifest.webmanifest')) return next();
        res.setHeader('Content-Type', 'application/manifest+json'); res.end(manifest);
      });
    },
    generateBundle() { this.emitFile({ type: 'asset', fileName: 'manifest.webmanifest', source: manifest }); }
  };
}

export default defineConfig(async () => {
  const client = await loadClient();
  return {
    // Served from the root of the Worker, so /studio deep links find the assets.
    base: '/',
    plugins: [react(), clientShell(client, dir)],
    resolve: { alias: { '@client': dir } },
    // Each client brings its own images and icons (public/).
    publicDir: path.join(dir, 'public'),
    envDir: dir,
    // `npm run dev` talks to the Worker running under `npm run dev:worker`.
    server: { fs: { allow: [path.resolve(__dirname, '..')] }, proxy: { '/api': 'http://127.0.0.1:8787' } }
  };
});
