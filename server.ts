import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import {
  handleCatalogExcel,
  handleEasyKashCallback,
  handleEasyKashInitiate,
  handleEasyKashStatus,
  handleUploadImage,
  type HandlerResult,
} from './server/handlers.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function sendResult(res: express.Response, result: HandlerResult): void {
  if (result.headers) {
    for (const [k, v] of Object.entries(result.headers)) {
      res.setHeader(k, v);
    }
  }
  if (result.rawBuffer) {
    res.status(result.status).send(result.rawBuffer);
    return;
  }
  res.status(result.status).json(result.body ?? {});
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);

  app.use(express.json({ limit: '12mb' }));
  app.use(express.urlencoded({ extended: true, limit: '2mb' }));

  app.post('/api/easykash/initiate', async (req, res) => {
    try {
      const origin = `${req.protocol}://${req.get('host')}`;
      const result = await handleEasyKashInitiate(req.body || {}, origin);
      sendResult(res, result);
    } catch (err) {
      console.error('[api/easykash/initiate]', err);
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  app.post('/api/easykash/callback', async (req, res) => {
    try {
      const result = await handleEasyKashCallback(req.body || {});
      sendResult(res, result);
    } catch (err) {
      console.error('[api/easykash/callback]', err);
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  app.get('/api/easykash/status', async (req, res) => {
    try {
      const result = await handleEasyKashStatus({
        orderId: typeof req.query.orderId === 'string' ? req.query.orderId : undefined,
        invoiceCode: typeof req.query.invoiceCode === 'string' ? req.query.invoiceCode : undefined,
      });
      sendResult(res, result);
    } catch (err) {
      console.error('[api/easykash/status]', err);
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  app.post('/api/upload-image', async (req, res) => {
    try {
      const result = await handleUploadImage(req.headers.authorization, req.body || {});
      sendResult(res, result);
    } catch (err) {
      console.error('[api/upload-image]', err);
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  app.all('/api/admin/catalog-excel', async (req, res) => {
    if (req.method !== 'GET' && req.method !== 'POST') {
      res.status(405).json({ error: 'Method not allowed' });
      return;
    }
    try {
      const result = await handleCatalogExcel(req.method, req.headers.authorization);
      sendResult(res, result);
    } catch (err) {
      console.error('[api/admin/catalog-excel]', err);
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
    });
    app.get('/@vite/client', async (_req, res, next) => {
      try {
        const result = await vite.transformRequest('/@vite/client');
        if (!result?.code) return next();
        const patched = result.code
          .replace(
            'transport.connect(createHMRHandler(handleMessage));',
            '/* hmr disabled */'
          )
          .replace(
            'else throw new SendBeforeConnectError("send was called before connect");',
            'else return;'
          )
          .replace(
            'else throw new SendBeforeConnectError("invoke was called before connect");',
            'else return undefined;'
          );
        res.setHeader('Content-Type', 'application/javascript');
        res.setHeader('Cache-Control', 'no-cache');
        res.send(patched);
      } catch (err) {
        next(err);
      }
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use('/assets', express.static(path.join(distDir, 'assets'), { maxAge: '365d', immutable: true }));
    app.use(express.static(distDir, { maxAge: 0 }));
    app.get(/^(?!\/api\/).*/, (_req, res) => {
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Build output not found');
      }
    });
  }

  const port = Number(process.env.PORT || 3000);
  app.listen(port, '0.0.0.0', () => {
    console.log(`AYA SALAH GALLERY server running on http://localhost:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
