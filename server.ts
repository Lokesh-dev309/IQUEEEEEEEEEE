import express from 'express';
import path from 'node:path';
import { app, attachApiErrorHandlers } from './server/app.ts';
import { isSupabaseEnabled } from './server/supabase.ts';

const PORT = Number(process.env.PORT || 3000);

async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  attachApiErrorHandlers(app);

  app.listen(PORT, '0.0.0.0', () => {
    console.log(
      `VettedDesk server listening on http://localhost:${PORT} (storage: ${
        isSupabaseEnabled() ? 'supabase' : 'local'
      })`
    );
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
