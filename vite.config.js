import fs from 'node:fs';
import path from 'node:path';
import { defineConfig } from 'vite';

function lightmapSavePlugin() {
  return {
    name: 'acg-lightmap-save',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (!req.url || req.method !== 'POST') return next();
        const url = new URL(req.url, 'http://localhost');
        if (!url.pathname.endsWith('/__save-lightmap')) return next();

        const name = url.searchParams.get('name') || '';
        if (!/^[a-z0-9_.-]+$/i.test(name) || name.includes('..')) {
          res.statusCode = 400;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ ok: false, error: 'Invalid filename' }));
          return;
        }

        const chunks = [];
        req.on('data', (chunk) => chunks.push(chunk));
        req.on('end', () => {
          try {
            const outDir = path.join(process.cwd(), 'public', 'lightmaps');
            fs.mkdirSync(outDir, { recursive: true });
            const buf = Buffer.concat(chunks);
            fs.writeFileSync(path.join(outDir, name), buf);
            res.statusCode = 200;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ ok: true, name, bytes: buf.length }));
          } catch (err) {
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ ok: false, error: String(err) }));
          }
        });
      });
    },
  };
}

export default defineConfig({
  base: '/ACG-Project/',
  plugins: [lightmapSavePlugin()],
  server: {
    watch: {
      usePolling: true,
      interval: 300,
      ignored: ['**/public/lightmaps/**'],
    },
  },
});
