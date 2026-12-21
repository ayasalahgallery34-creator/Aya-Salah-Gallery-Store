import type { IncomingMessage, ServerResponse } from 'http';
import { handleUploadImage } from '../server/handlers.ts';

interface VercelReq extends IncomingMessage {
  body?: Record<string, unknown>;
}
interface VercelRes extends ServerResponse {
  status: (code: number) => VercelRes;
  json: (data: unknown) => void;
}

export default async function handler(req: VercelReq, res: VercelRes) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }
  const result = await handleUploadImage(req.headers.authorization, req.body || {});
  res.status(result.status).json(result.body ?? {});
}
