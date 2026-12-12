import type { IncomingMessage, ServerResponse } from 'node:http';
import { ApiError } from './gemini.js';
import { requireAiAccess } from './access.js';

const maxBytes = 160_000;
const requests = new Map<string, { count: number; expires: number }>();

function enforceLimit(ip: string) {
  const now = Date.now();
  for (const [address, entry] of requests) if (entry.expires <= now) requests.delete(address);
  const entry = requests.get(ip) ?? { count: 0, expires: now + 60_000 };
  if (entry.count >= 6) throw new ApiError(429, 'rate_limit');
  entry.count++;
  requests.set(ip, entry);
}

async function readJson(req: IncomingMessage & { body?: unknown }) {
  if (Number(req.headers['content-length']) > maxBytes) throw new ApiError(413, 'input_too_large');
  if (req.body !== undefined) {
    if (Buffer.byteLength(JSON.stringify(req.body)) > maxBytes) throw new ApiError(413, 'input_too_large');
    return req.body;
  }
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > maxBytes) throw new ApiError(413, 'input_too_large');
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { throw new ApiError(400, 'invalid_input'); }
}

export function handler(operation: (input: unknown) => Promise<unknown>) {
  return async (req: IncomingMessage, res: ServerResponse) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    try {
      if (req.method !== 'POST') {
        res.setHeader('Allow', 'POST');
        throw new ApiError(405, 'method_not_allowed');
      }
      const origin = req.headers.origin;
      const host = req.headers.host;
      const protocol = process.env.VERCEL === '1' ? 'https' : 'http';
      if (origin !== protocol + '://' + host || req.headers['sec-fetch-site'] === 'cross-site') {
        throw new ApiError(403, 'invalid_origin');
      }
      if (!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] ?? '')) throw new ApiError(415, 'invalid_input');
      requireAiAccess(req.headers.authorization);
      const ip = process.env.VERCEL === '1' ? String(req.headers['x-vercel-forwarded-for'] || '') : req.socket.remoteAddress;
      enforceLimit(ip || 'unknown');
      res.end(JSON.stringify(await operation(await readJson(req))));
    } catch (error) {
      const failure = error instanceof ApiError ? error : new ApiError(500, 'unexpected_error');
      res.statusCode = failure.status;
      if (failure.status === 429) res.setHeader('Retry-After', '60');
      res.end(JSON.stringify({ error: failure.code }));
    }
  };
}

