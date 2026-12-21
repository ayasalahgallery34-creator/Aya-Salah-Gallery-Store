import type { IncomingMessage, ServerResponse } from 'http';
import { handleCatalogExcel } from '../../server/handlers.ts';

interface VercelRes extends ServerResponse {
  status: (code: number) => VercelRes;
  json: (data: unknown) => void;
  send: (data: Buffer) => void;
}

export default async function handler(req: IncomingMessage, res: VercelRes) {
  if (req.method !== 'GET' && req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }
  const result = await handleCatalogExcel(req.method, req.headers.authorization);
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
