import type { IncomingMessage, ServerResponse } from 'node:http';
import { aiStatus } from '../../server/access.js';

export default function status(req: IncomingMessage, res: ServerResponse) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET') {
    res.statusCode = 405;
    res.setHeader('Allow', 'GET');
    res.end(JSON.stringify({ error: 'method_not_allowed' }));
    return;
  }
  res.end(JSON.stringify(aiStatus()));
}
