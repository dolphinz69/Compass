import { timingSafeEqual } from 'node:crypto';
import { ApiError } from './gemini.js';

const validSecret = (value: string | undefined) => /^[a-f0-9]{64}$/i.test(value ?? '');
const hosted = () => process.env.VERCEL === '1' || process.env.NODE_ENV === 'production';

export function aiStatus() {
  const demoToken = process.env.COMPASS_DEMO_ACCESS_TOKEN;
  const hasDemoToken = validSecret(demoToken) &&
    demoToken?.toLowerCase() !== process.env.ASSESSMENT_TOKEN_SECRET?.toLowerCase() &&
    demoToken !== process.env.GEMINI_API_KEY;
  const configured = process.env.COMPASS_ENABLE_AI === 'true' &&
    Boolean(process.env.GEMINI_API_KEY?.trim()) &&
    validSecret(process.env.ASSESSMENT_TOKEN_SECRET) &&
    (!(hosted() || demoToken) || hasDemoToken);
  return { configured, accessRequired: configured && hasDemoToken };
}

export function requireAiAccess(authorization: string | undefined) {
  const { configured, accessRequired } = aiStatus();
  if (!configured) throw new ApiError(503, 'ai_unavailable');
  if (!accessRequired) return;
  const match = /^Bearer ([a-f0-9]{64})$/i.exec(authorization ?? '');
  if (!match || !timingSafeEqual(Buffer.from(match[1], 'hex'), Buffer.from(process.env.COMPASS_DEMO_ACCESS_TOKEN!, 'hex'))) {
    throw new ApiError(401, 'demo_access_denied');
  }
}
