import { z } from 'zod';
import { subjectLabel, subjects } from '../shared/contracts';

const record = z.object({
  id: z.string(), timestamp: z.string(),
  version: z.number().int(), scores: z.array(z.number().int().min(0).max(4)).length(3),
  prediction: z.number().int().min(0).max(100), sample: z.boolean(),
});
const savedAttempt = z.discriminatedUnion('mode', [
  record.extend({ mode: z.literal('ai'), subject: subjectLabel }),
  record.extend({ mode: z.literal('curated'), subject: z.enum(subjects) }),
]);
export type AttemptRecord = z.infer<typeof savedAttempt>;
const key = 'compass.history.v1';

export function readHistory(): AttemptRecord[] {
  const raw: unknown = JSON.parse(localStorage.getItem(key) ?? '[]');
  if (!Array.isArray(raw)) return [];
  return raw.flatMap(item => {
    const result = savedAttempt.safeParse(item);
    return result.success && Number.isFinite(Date.parse(result.data.timestamp)) ? [result.data] : [];
  });
}
export function saveHistory(entry: AttemptRecord) {
  let history: AttemptRecord[];
  try { history = readHistory(); } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    history = [];
  }
  localStorage.setItem(key, JSON.stringify([entry, ...history.filter(item => item.id !== entry.id)].slice(0, 100)));
}
export function clearHistory() { localStorage.removeItem(key); }

export function previousComparable(entry: AttemptRecord, history: AttemptRecord[]) {
  if (entry.mode !== 'curated' || entry.sample) return undefined;
  return history.find(other => other.mode === 'curated' && !other.sample && other.subject === entry.subject &&
    other.version === entry.version && other.timestamp < entry.timestamp);
}

