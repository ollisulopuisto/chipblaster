import { createHash } from 'node:crypto';
import { defineConfig, loadEnv, type Plugin } from 'vite';

// The content security policy of the published page: what it may load and whom it may call. GitHub Pages sends no headers of our
// choosing, so the policy sits in the page. A new outside address has to be added here, or the browser refuses it.
const csp = (signer?: string): Plugin => ({
  name: 'csp',
  apply: 'build',
  transformIndexHtml: {
    order: 'post',
    handler(html) {
      const styles = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map(m => `'sha256-${createHash('sha256').update(m[1]).digest('base64')}'`);
      const policy = [
        "default-src 'none'",
        "script-src 'self' 'wasm-unsafe-eval'",
        "worker-src 'self'",
        `style-src 'self' ${styles.join(' ')}`,
        "font-src 'self'",
        "img-src 'self' data:",
        'media-src blob:',
        "connect-src 'self' https://ftp.modland.com https://hvsc.c64.org" + (signer ? ' https://ws.audioscrobbler.com ' + new URL(signer).origin : ''),
        "manifest-src 'self'",
        "base-uri 'none'",
        "form-action 'none'",
      ].join('; ');
      const out = html.replace(/<meta charset="UTF-8" ?\/?>/, m => `${m}\n    <meta http-equiv="Content-Security-Policy" content="${policy}" />`);
      if (out === html) throw Error('No place found for the content security policy.');
      return out;
    },
  },
});

// Relative paths work at a repository subpath and at a custom-domain root.
// Workers are built as modules: the libsidplayfp loader imports its engines dynamically.
export default defineConfig(({ mode }) => ({
  base: './',
  worker: { format: 'es' },
  json: { stringify: true },
  plugins: [csp(loadEnv(mode, process.cwd()).VITE_LASTFM_SIGNER)],
}));
