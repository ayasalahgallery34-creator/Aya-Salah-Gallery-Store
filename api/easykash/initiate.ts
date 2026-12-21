import type { IncomingMessage, ServerResponse } from 'http';
import { handleEasyKashInitiate } from '../../server/handlers.ts';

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
  const proto = (req.headers['x-forwarded-proto'] as string) || 'https';
  const host = (req.headers['x-forwarded-host'] as string) || req.headers.host || '';
  const result = await handleEasyKashInitiate(req.body || {}, host ? `${proto}://${host}` : undefined);
  res.status(result.status).json(result.body ?? {});
}
