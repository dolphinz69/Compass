import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { GoogleGenAI } from '@google/genai';
import { dimensions, practiceScore } from '../shared/contracts';
import { generateAssessment, evaluateAssessment } from '../server/assessment';
import { ApiError, mapModelError, modelId, structuredGemini, type StructuredModel } from '../server/gemini';
import { handler } from '../server/http';
import { aiStatus } from '../server/access';

process.env.ASSESSMENT_TOKEN_SECRET = '11'.repeat(32);
const source = 'A sorted list lets binary search rule out half the candidates.';
const input = { source, subject: 'Programming', difficulty: 'Intermediate', focus: '', consent: true };
const criterion = { description: 'Identify sorted order', zero: 'No reasoning', one: 'Partial rationale', two: 'Complete rationale' };
const generation = {
  insufficientMaterial: false,
  subject: 'Programming',
  questions: dimensions.map(dimension => ({
    dimension, concept: 'Binary search', prompt: 'Question about ' + dimension, sourceQuote: source,
    reasoning: 'Use order to exclude a half', reference: 'Private reference answer', misconceptions: [],
    criteria: [criterion, criterion],
  })),
};
function modelReply(reply: unknown): StructuredModel {
  return async (_instruction, _data, schema) => schema.parse(reply);
}
async function createAttempt() { return generateAssessment(input, modelReply(generation)); }
function answerRequest(token: string) {
  return { token, consent: true, answers: dimensions.map((_, i) => ({ id: 'q' + i, text: 'Order lets us remove the wrong half.' })) };
}
const reviews = dimensions.map((_, i) => ({
  id: 'q' + i, evidence: 'Uses the ordering', missing: 'Explain the other direction', misconceptions: [],
  feedback: 'Explain both directions', practice: 'Trace a four-item list',
  criteria: [0, 1].map(j => ({
    id: 'q' + i + 'c' + j, score: j ? 2 : 0, explanation: j ? 'Connects order to elimination' : 'No relevant evidence',
    quote: j ? 'Order lets us remove the wrong half.' : '',
  })),
}));

test('structured generation hides private fields until evaluation against the authoritative rubric', async () => {
  const attempt = await createAttempt();
  assert.deepEqual(attempt.questions.map(q => q.dimension), dimensions);
  assert.doesNotMatch(JSON.stringify(attempt), /Private reference|Identify sorted order/);
  assert.doesNotMatch(Buffer.from(attempt.token, 'base64url').toString(), /Private reference/);
  const checkingModel: StructuredModel = async (_instruction, data, schema) => {
    const payload = JSON.stringify(data);
    assert.match(payload, /Private reference answer/);
    assert.ok(!payload.includes(source));
    return schema.parse({ reviews });
  };
  const result = await evaluateAssessment(answerRequest(attempt.token), checkingModel);
  assert.equal(result.questions[0].reference, 'Private reference answer');
  assert.equal(result.reviews[0].criteria[0].quote, '');
  assert.equal(result.reviews[0].criteria[1].quote, 'Order lets us remove the wrong half.');
});

test('positive scores require exact answer evidence and zero reviews report its absence', async () => {
  const attempt = await createAttempt();
  const request = answerRequest(attempt.token);
  for (const quote of ['Invented quote', '', ' ']) {
    const invalid = structuredClone(reviews);
    invalid[0].criteria[1].quote = quote;
    await assert.rejects(evaluateAssessment(request, modelReply({ reviews: invalid })), /invalid_model_response/);
  }
  const zero = structuredClone(reviews);
  zero[0].criteria[1].score = 0;
  const result = await evaluateAssessment(request, modelReply({ reviews: zero }));
  assert.match(result.reviews[0].evidence, /^No relevant evidence/);
  assert.deepEqual(result.reviews[0].criteria.map(criterion => criterion.quote), ['', '']);
  assert.equal(result.reviews[1].criteria[1].score, 2);
});

test('grounding, dimension coverage and insufficient material are checked', async () => {
  await assert.rejects(generateAssessment(input, modelReply({ ...generation, questions: generation.questions.map(q => ({ ...q, sourceQuote: 'Fabricated' })) })), /invalid_model_response/);
  await assert.rejects(generateAssessment(input, modelReply({ ...generation, questions: Array(3).fill(generation.questions[0]) })), /invalid_model_response/);
  await assert.rejects(generateAssessment(input, modelReply({ insufficientMaterial: true, subject: null, questions: [] })), /insufficient_material/);
  await assert.rejects(generateAssessment({ ...input, consent: false }, modelReply(generation)), /invalid_input/);
});

test('AI infers a subject by default and retains a safe custom subject through evaluation', async () => {
  const model: StructuredModel = async (_instruction, data, schema) => {
    assert.equal((data as { subject: string | null }).subject, null);
    assert.equal((data as { difficulty: string }).difficulty, 'Intermediate');
    return schema.parse(generation);
  };
  const automatic = await generateAssessment({ source, consent: true }, model);
  assert.equal(automatic.subject, 'Programming');
  const manual = await generateAssessment({ ...input, subject: ' Digital Humanities ' }, modelReply(generation));
  assert.equal(manual.subject, 'Digital Humanities');
  const evaluator: StructuredModel = async (_instruction, data, schema) => {
    assert.equal((data as { subject: string }).subject, 'Digital Humanities');
    assert.ok(!JSON.stringify(data).includes(source));
    return schema.parse({ reviews });
  };
  await evaluateAssessment(answerRequest(manual.token), evaluator);
  await assert.rejects(generateAssessment({ ...input, subject: null }, modelReply({ ...generation, subject: null })), /invalid_model_response/);
  for (const subject of [' ', 'a'.repeat(101), 'Art\nHistory', 'Art\u202eHistory']) {
    await assert.rejects(generateAssessment({ ...input, subject }, modelReply(generation)), /invalid_input/);
  }
});

test('tampered and expired tokens, duplicate answers, and unknown criterion IDs are rejected', async () => {
  const { token } = await createAttempt();
  const model = modelReply({ reviews });
  await assert.rejects(evaluateAssessment(answerRequest((token[0] === 'A' ? 'B' : 'A') + token.slice(1)), model), /invalid_assessment/);
  const now = Date.now;
  try {
    Date.now = () => now() + 3 * 60 * 60 * 1000;
    await assert.rejects(evaluateAssessment(answerRequest(token), model), /expired_assessment/);
  } finally { Date.now = now; }
  const badAnswers = answerRequest(token);
  badAnswers.answers[1].id = 'q0';
  await assert.rejects(evaluateAssessment(badAnswers, model), /invalid_input/);
  const bad = structuredClone(reviews);
  bad[0].criteria[0].id = 'unknown';
  await assert.rejects(evaluateAssessment(answerRequest(token), modelReply({ reviews: bad })), /invalid_model_response/);
});

test('provider errors and score boundaries map predictably', () => {
  assert.equal(mapModelError({ status: 429 }).code, 'quota');
  assert.equal(mapModelError({ status: 503 }).code, 'service_unavailable');
  assert.equal(mapModelError({ status: 504 }).code, 'timeout');
  assert.equal(practiceScore([0, 0, 0]), 0);
  assert.equal(practiceScore([3, 2, 3]), 67);
  assert.equal(practiceScore([4, 4, 4]), 100);
});

test('official SDK sends a structured request and Compass bounds retries', async () => {
  let attempts = 0;
  const transport: typeof fetch = async (url, init) => {
    attempts++;
    assert.match(String(url), new RegExp('/models/' + modelId().replaceAll('.', '\\.') + ':generateContent'));
    const request = JSON.parse(String(init?.body));
    assert.equal(request.generationConfig.responseMimeType, 'application/json');
    assert.ok(request.generationConfig.responseJsonSchema.properties.questions);
    if (attempts === 1) {
      return Response.json({ candidates: [{ content: { parts: [{ text: 'invalid JSON' }] }, finishReason: 'STOP' }] });
    }
    return Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(generation) }] }, finishReason: 'STOP' }] });
  };
  const client = () => new GoogleGenAI({ apiKey: 'local-test-key', httpOptions: { fetch: transport, retryOptions: { attempts: 1 } } });
  assert.equal((await generateAssessment(input, structuredGemini(client))).questions.length, 3);
  assert.equal(attempts, 2);
  let quotaCalls = 0;
  const unavailable = () => new GoogleGenAI({ apiKey: 'local-test-key', httpOptions: {
    retryOptions: { attempts: 1 },
    fetch: async () => {
      quotaCalls++;
      return Response.json({ error: { code: 429, message: 'Quota exceeded', status: 'RESOURCE_EXHAUSTED' } }, { status: 429 });
    },
  } });
  await assert.rejects(generateAssessment(input, structuredGemini(unavailable)), /quota/);
  assert.equal(quotaCalls, 1);
});

test('HTTP validates origin and size, reports quota, and enforces local rate limit', async () => {
  process.env.COMPASS_ENABLE_AI = 'true';
  process.env.GEMINI_API_KEY = 'local-test-key';
  const server = createServer(handler(async () => { throw new ApiError(429, 'quota'); }));
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const origin = 'http://127.0.0.1:' + address.port;
  const post = (body: string, from = origin) => fetch(origin, { method: 'POST', headers: { Origin: from, 'Content-Type': 'application/json' }, body });
  try {
    assert.equal((await fetch(origin)).status, 405);
    assert.equal((await post('{}', 'http://other.local')).status, 403);
    assert.equal((await post('x'.repeat(160_001))).status, 413);
    assert.equal((await post('{')).status, 400);
    for (let i = 0; i < 4; i++) {
      const response = await post('{}');
      assert.equal(response.status, 429);
      assert.equal(response.headers.get('retry-after'), '60');
      assert.equal((await response.json()).error, 'quota');
    }
    assert.equal((await (await post('{}')).json()).error, 'rate_limit');
  } finally {
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
});

test('hosted API fails closed and verifies demo credentials before executing a request', async () => {
  const oldVercel = process.env.VERCEL;
  const oldDemoToken = process.env.COMPASS_DEMO_ACCESS_TOKEN;
  const oldAssessmentSecret = process.env.ASSESSMENT_TOKEN_SECRET;
  const assessmentSecret = 'aB'.repeat(32);
  const token = 'Cd'.repeat(32);
  process.env.ASSESSMENT_TOKEN_SECRET = assessmentSecret;
  process.env.VERCEL = '1';
  delete process.env.COMPASS_DEMO_ACCESS_TOKEN;
  let invocations = 0;
  const server = createServer(handler(async () => { invocations++; return { ok: true }; }));
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const post = (token?: string) => fetch('http://127.0.0.1:' + address.port, { method: 'POST', headers: {
    Origin: 'https://127.0.0.1:' + address.port, 'Content-Type': 'application/json',
    'x-vercel-forwarded-for': '192.0.2.10', ...(token ? { Authorization: 'Bearer ' + token } : {}),
  }, body: '{}' });
  try {
    assert.deepEqual(aiStatus(), { configured: false, accessRequired: false });
    assert.equal((await post()).status, 503);
    process.env.COMPASS_DEMO_ACCESS_TOKEN = assessmentSecret.toLowerCase();
    assert.equal((await post()).status, 503);
    process.env.COMPASS_DEMO_ACCESS_TOKEN = token;
    assert.deepEqual(aiStatus(), { configured: true, accessRequired: true });
    for (const name of ['ASSESSMENT_TOKEN_SECRET', 'COMPASS_DEMO_ACCESS_TOKEN']) {
      const valid = process.env[name]!;
      for (const invalid of [
        valid.slice(1), valid + '0', 'G' + valid.slice(1), ' ' + valid, valid + '\n', '0x' + valid.slice(2),
      ]) {
        process.env[name] = invalid;
        assert.deepEqual(aiStatus(), { configured: false, accessRequired: false });
      }
      process.env[name] = valid;
    }
    assert.equal((await post()).status, 401);
    assert.equal((await post('33'.repeat(32))).status, 401);
    assert.equal(invocations, 0);
    assert.equal((await post(token.toUpperCase())).status, 200);
    assert.equal(invocations, 1);
  } finally {
    if (oldVercel === undefined) delete process.env.VERCEL; else process.env.VERCEL = oldVercel;
    if (oldDemoToken === undefined) delete process.env.COMPASS_DEMO_ACCESS_TOKEN; else process.env.COMPASS_DEMO_ACCESS_TOKEN = oldDemoToken;
    if (oldAssessmentSecret === undefined) delete process.env.ASSESSMENT_TOKEN_SECRET; else process.env.ASSESSMENT_TOKEN_SECRET = oldAssessmentSecret;
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
});

