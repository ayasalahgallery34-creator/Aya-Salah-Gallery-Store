import type { IncomingMessage, ServerResponse } from 'http';
import {
  handleEasyKashCallback,
  type EasyKashCallbackFields,
} from '../../server/easykash.ts';

interface VercelReq extends IncomingMessage {
  body?: Record<string, unknown> | string;
  query?: Record<string, string | string[] | undefined>;
}
interface VercelRes extends ServerResponse {
  status: (code: number) => VercelRes;
  json: (data: unknown) => void;
}

function mergeQueryInto(target: Record<string, unknown>, req: VercelReq): void {
  if (req.url) {
    try {
      const parsedUrl = new URL(req.url, 'http://localhost');
      parsedUrl.searchParams.forEach((value, key) => {
        target[key] = value;
      });
    } catch {
      // ignore malformed URL
    }
  }
  if (req.query && typeof req.query === 'object') {
    for (const [k, v] of Object.entries(req.query)) {
      if (v !== undefined) {
        target[k] = Array.isArray(v) ? v[0] : v;
      }
    }
  }
}

async function extractBodyFields(req: VercelReq): Promise<Record<string, unknown>> {
  if (req.body && typeof req.body === 'object' && !Array.isArray(req.body)) {
    return req.body;
  }
  if (typeof req.body === 'string' && req.body.trim()) {
    const trimmed = req.body.trim();
    try {
      return JSON.parse(trimmed) as Record<string, unknown>;
    } catch {
      const params = new URLSearchParams(trimmed);
      const out: Record<string, unknown> = {};
      params.forEach((val, key) => {
        out[key] = val;
      });
      return out;
    }
  }
  if (req.method !== 'POST') return {};
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {};
  try {
    return JSON.parse(raw) as Record<string, unknown>;
  } catch {
    const params = new URLSearchParams(raw);
    const out: Record<string, unknown> = {};
    params.forEach((val, key) => {
      out[key] = val;
    });
    return out;
  }
}

export default async function handler(req: VercelReq, res: VercelRes) {
  if (req.method !== 'POST' && req.method !== 'GET') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  try {
    const merged: Record<string, unknown> = {};
    mergeQueryInto(merged, req);
    if (req.method === 'POST') {
      const bodyFields = await extractBodyFields(req);
      Object.assign(merged, bodyFields);
    }

    const result = await handleEasyKashCallback(
      merged as EasyKashCallbackFields,
      req.method
    );
    res.status(result.status).json(result.body);
  } catch (err) {
    console.error('[api/easykash/callback] unhandled error:', (err as Error).message);
    res.status(500).json({ error: 'Internal server error' });
  }
}
