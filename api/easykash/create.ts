import type { IncomingMessage, ServerResponse } from 'http';
import { handleEasyKashCreate } from '../../server/easykash.ts';

interface VercelReq extends IncomingMessage {
  body?: Record<string, unknown> | string;
}
interface VercelRes extends ServerResponse {
  status: (code: number) => VercelRes;
  json: (data: unknown) => void;
}

async function readJsonBody(req: VercelReq): Promise<Record<string, unknown>> {
  if (req.body && typeof req.body === 'object' && !Array.isArray(req.body)) {
    return req.body;
  }
  if (typeof req.body === 'string' && req.body.trim()) {
    return JSON.parse(req.body) as Record<string, unknown>;
  }
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {};
  return JSON.parse(raw) as Record<string, unknown>;
}

export default async function handler(req: VercelReq, res: VercelRes) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }
  let body: Record<string, unknown> = {};
  try {
    body = await readJsonBody(req);
  } catch {
    res.status(400).json({ error: 'Invalid JSON body' });
    return;
  }

  try {
    const result = await handleEasyKashCreate(body);
    res.status(result.status).json(result.body);
  } catch (err) {
    console.error('[api/easykash/create] unhandled error:', (err as Error).message);
    res.status(500).json({ error: 'Internal server error' });
  }
}
