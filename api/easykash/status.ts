import type { IncomingMessage, ServerResponse } from 'http';
import { handleEasyKashStatus } from '../../server/handlers.ts';

interface VercelReq extends IncomingMessage {
  query?: Record<string, string | string[] | undefined>;
}
interface VercelRes extends ServerResponse {
  status: (code: number) => VercelRes;
  json: (data: unknown) => void;
}

export default async function handler(req: VercelReq, res: VercelRes) {
  if (req.method !== 'GET') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }
  const orderId = Array.isArray(req.query?.orderId) ? req.query?.orderId[0] : req.query?.orderId;
  const invoiceCode = Array.isArray(req.query?.invoiceCode)
    ? req.query?.invoiceCode[0]
    : req.query?.invoiceCode;
  const result = await handleEasyKashStatus({ orderId, invoiceCode });
  res.status(result.status).json(result.body ?? {});
}
