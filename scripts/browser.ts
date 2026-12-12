import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import { chromium } from 'playwright-core';
import { dimensions } from '../shared/contracts';
import { createServer } from 'vite';

const executablePath = [
  process.env.COMPASS_BROWSER_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].find(path => path && existsSync(path));
if (!executablePath) throw new Error('Set COMPASS_BROWSER_PATH to a local Chromium executable.');
const base = 'http://localhost';
const dist = resolve('dist');
const live = process.argv.includes('--live');
const screenshots = process.argv.includes('--screenshots');
if (screenshots) mkdirSync('docs/screenshots', { recursive: true });
if (live) process.env.COMPASS_DEMO_ACCESS_TOKEN ||= randomBytes(32).toString('hex');
const server = live ? await createServer({ server: { host: '127.0.0.1', port: 0 }, logLevel: 'silent' }) : undefined;
await server?.listen();
const address = server?.httpServer?.address();
const liveOrigin = address && typeof address !== 'string' ? 'http://127.0.0.1:' + address.port : '';
const browser = await chromium.launch({ executablePath });
const context = await browser.newContext({ viewport: { width: 390, height: 815 } });
const page = await context.newPage();
page.setDefaultTimeout(8_000);
const runtimeErrors: string[] = [];
const consoleErrors: string[] = [];
page.on('pageerror', error => runtimeErrors.push(error.message));
page.on('console', message => {
  if (message.type() === 'error' && !/Failed to load resource: the server responded with a status of (429|502)/.test(message.text())) consoleErrors.push(message.text());
});

function textPdf(): Buffer {
  const stream = 'BT /F1 14 Tf 20 100 Td (Binary search uses sorted order.) Tj ET';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 150] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Length ' + stream.length + ' >>\nstream\n' + stream + '\nendstream',
  ];
  let document = '%PDF-1.4\n';
  const offsets = objects.map((object, i) => {
    const offset = document.length;
    document += (i + 1) + ' 0 obj\n' + object + '\nendobj\n';
    return offset;
  });
  const xref = document.length;
  document += 'xref\n0 6\n0000000000 65535 f \n' + offsets.map(offset => String(offset).padStart(10, '0') + ' 00000 n \n').join('');
  document += 'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF';
  return Buffer.from(document);
}
async function waitText(text: string) { await page.getByText(text, { exact: true }).first().waitFor(); }
async function prediction(value: string) {
  await page.getByLabel('My predicted score (%)').fill(value);
  await page.getByRole('button', { name: 'Begin assessment' }).click();
}
async function answer(text: string) { await page.getByLabel('Your response').fill(text); }
const material = () => page.getByRole('textbox', { name: /Learning material/ });

try {
  let apiCalls = 0;
  await context.route('**/*', route => {
    if (!route.request().url().startsWith(base + '/')) return route.abort();
    if (route.request().url().endsWith('/api/assessments/status')) return route.fulfill({ json: { configured: false } });
    if (route.request().url().includes('/api/')) { apiCalls++; return route.abort(); }
    const pathname = new URL(route.request().url()).pathname;
    const path = resolve(dist, pathname === '/' ? 'index.html' : '.' + pathname);
    if (!path.startsWith(dist + sep) || !existsSync(path)) return route.fulfill({ status: 404 });
    if (path.endsWith('.mjs')) return route.fulfill({ path, contentType: 'application/javascript' });
    return route.fulfill({ path });
  });
  await page.goto(base);
  assert.ok(await page.getByRole('heading', { name: /Learn with AI/ }).isVisible());
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  await page.getByRole('link', { name: 'My learning' }).click();
  await page.getByRole('heading', { name: 'Your practice history' }).waitFor();
  await page.getByRole('link', { name: 'Compass home' }).click();
  await page.getByRole('button', { name: 'Explore offline practice' }).click();
  await page.getByRole('heading', { name: 'What are you learning?' }).waitFor();
  await page.getByRole('link', { name: 'Compass home' }).click();
  for (const [i, subject] of ['Programming', 'Mathematics', 'Economics'].entries()) {
    if (i === 0) await page.getByRole('button', { name: 'Try the offline binary search sample' }).click();
    else {
      await page.getByRole('link', { name: 'Start offline practice' }).click();
      await page.getByLabel('Subject').selectOption(subject);
      await page.getByRole('button', { name: 'Start curated practice' }).click();
    }
    await prediction('80');
    await answer('Explain the assumption and why the method works.');
    await page.getByRole('button', { name: 'Continue' }).click();
    await page.getByRole('radio').nth(1).check();
    await answer('The conclusion depends on a condition.');
    await page.getByRole('button', { name: 'Continue' }).click();
    if (i === 0) {
      await page.getByRole('button', { name: 'Previous question' }).click();
      assert.equal(await page.getByLabel('Your response').inputValue(), 'The conclusion depends on a condition.');
      await page.getByRole('button', { name: 'Continue' }).click();
    }
    await answer('Apply that condition to the new example.');
    await page.getByRole('button', { name: 'Review my answers' }).click();
    for (const select of await page.getByRole('combobox').all()) await select.selectOption('2');
    await page.getByRole('button', { name: 'See my results' }).click();
    await waitText('12 / 12 points · Equal dimension weights');
    await page.getByRole('button', { name: 'Go to my learning' }).click();
  }
  assert.equal(apiCalls, 0);
  await page.reload();
  await waitText('Recent assessments');
  assert.equal(await page.locator('.history-row').count(), 3);
  console.log('Passed: three curated subjects without any external requests, mobile layout, scoring and history reload.');

  const profiles = [
    { scores: [0, 0, 0], prediction: 0, overall: 0, gap: '0', strongest: 'No dimension scored above zero', priority: 'Practise all three dimensions' },
    { scores: [4, 4, 4], prediction: 25, overall: 100, gap: '-75', strongest: 'All three dimensions tied', priority: 'Ready for a stretch exercise' },
    { scores: [4, 4, 0], prediction: 100, overall: 67, gap: '+33', strongest: 'Explain and Challenge', priority: 'Transfer' },
    { scores: [1, 1, 4], prediction: 50, overall: 50, gap: '0', strongest: 'Transfer', priority: 'Explain and Challenge' },
  ];
  for (const profile of profiles) {
    await page.evaluate(({ scores, prediction }) => localStorage.setItem('compass.history.v1', JSON.stringify([{
      id: 'profile-test', timestamp: '2026-12-01T00:00:00Z', mode: 'ai', subject: 'Programming', scores, prediction, sample: false, version: 1,
    }])), profile);
    await page.reload();
    await page.locator('.history-row').click();
    await page.getByRole('img', { name: new RegExp('^' + profile.overall + '% overall') }).waitFor();
    await page.getByRole('img', { name: dimensions.map((dimension, i) => dimension + ': ' + profile.scores[i] + ' out of 4').join(', ') }).waitFor();
    await waitText('Gap ' + profile.gap + ' percentage points');
    assert.equal(await page.locator('.profile-insights p').first().textContent(), profile.strongest);
    assert.equal(await page.locator('.profile-insights p').last().textContent(), profile.priority);
    assert.equal(await page.locator('.radar-shape').count(), profile.overall === 0 ? 0 : 1);
    assert.equal(await page.locator('.radar-dot').count(), profile.overall === 0 ? 1 : 3);
    assert.equal(await page.locator('.ring-value').getAttribute('stroke-dasharray', { timeout: 500 }).catch(() => null), profile.overall === 0 ? null : profile.overall + ' ' + (100 - profile.overall));
    assert.deepEqual(await page.locator('.confidence-meters progress').evaluateAll(elements => elements.map(element => (element as HTMLProgressElement).value)), [profile.prediction, profile.overall]);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    await page.getByRole('button', { name: 'Go to my learning' }).click();
  }
  console.log('Passed: ring, radar, confidence bars and dimension insights for zero, perfect, tied, positive, negative and zero-gap results.');
  page.once('dialog', dialog => void dialog.accept());
  await page.getByRole('button', { name: 'Clear local history' }).click();
  await page.getByRole('heading', { name: 'Your first result starts here.' }).waitFor();

  await page.route('**/api/assessments/status', async route => {
    if (!live) return route.fulfill({ json: { configured: true } });
    const response = await fetch(liveOrigin + '/api/assessments/status');
    return route.fulfill({ status: response.status, body: await response.text(), contentType: 'application/json' });
  });
  await page.goto(base);
  if (screenshots) await page.setViewportSize({ width: 1440, height: 1000 });
  await page.getByRole('button', { name: 'Start AI assessment' }).waitFor();
  if (screenshots) await page.screenshot({ path: 'docs/screenshots/home.png', fullPage: true });
  await page.getByRole('button', { name: 'Start AI assessment' }).click();
  await page.getByRole('button', { name: /AI-powered assessment/ }).waitFor();
  assert.equal(await page.getByRole('button', { name: /AI-powered assessment/ }).getAttribute('aria-pressed'), 'true');
  assert.equal(await page.getByLabel('Subject', { exact: true }).inputValue(), 'auto');
  const upload = page.getByLabel('Choose a PDF or TXT file');
  await upload.setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('Plain text notes') });
  await page.waitForFunction(() => (document.querySelector('textarea') as HTMLTextAreaElement)?.value === 'Plain text notes');
  const transfer = await page.evaluateHandle(() => {
    const data = new DataTransfer();
    data.items.add(new File(['Dropped notes'], 'dropped.txt', { type: 'text/plain' }));
    return data;
  });
  await page.locator('.file-control').dispatchEvent('dragover', { dataTransfer: transfer });
  await waitText('Drop to preview your document');
  await page.locator('.file-control').dispatchEvent('drop', { dataTransfer: transfer });
  await page.waitForFunction(() => (document.querySelector('textarea') as HTMLTextAreaElement)?.value === 'Dropped notes');
  await upload.setInputFiles({ name: 'notes.pdf', mimeType: 'application/pdf', buffer: textPdf() });
  await page.waitForFunction(() => (document.querySelector('textarea') as HTMLTextAreaElement)?.value.includes('Binary search uses sorted order.'));
  await upload.setInputFiles({ name: 'incorrect.csv', mimeType: 'text/csv', buffer: Buffer.from('a,b') });
  await waitText('Choose a PDF or TXT file, or paste your material.');
  assert.equal(apiCalls, 0);
  console.log('Passed: local TXT and actual PDF extraction, editable preview and unsupported-file recovery.');

  if (live) {
    const replies: Record<string, unknown> = {};
    await page.route('**/api/assessments/{generate,evaluate}', async route => {
      const pathname = new URL(route.request().url()).pathname;
      const response = await fetch(liveOrigin + pathname, {
        method: 'POST', headers: { Origin: liveOrigin, 'Content-Type': 'application/json', Authorization: route.request().headers().authorization ?? '' },
        body: route.request().postData() ?? '',
      });
      const body = await response.text();
      replies[pathname] = JSON.parse(body);
      if (!response.ok) console.error(pathname, response.status, replies[pathname]);
      await route.fulfill({ status: response.status, body, contentType: 'application/json' });
    });
    await material().fill('Binary search works on a sorted list. Comparing a target with the midpoint tells us which half cannot contain the target. To find the first matching index in a list with duplicates, save a matching midpoint and keep searching to the left.');
    await page.getByLabel(/Demo access token/).fill(process.env.COMPASS_DEMO_ACCESS_TOKEN!);
    await page.getByRole('checkbox').check();
    await page.getByRole('button', { name: 'Generate with Gemini' }).click();
    await page.getByLabel('My predicted score (%)').waitFor({ timeout: 35_000 });
    await prediction('80');
    const generation = replies['/api/assessments/generate'] as { questions: Record<string, unknown>[] };
    assert.equal(generation.questions.length, 3);
    assert.ok(generation.questions.every(question => !('reference' in question) && !('criteria' in question)));
    await answer('Sorted order tells me that the elements on one side of the midpoint cannot equal the target.');
    await page.getByRole('button', { name: 'Continue' }).click();
    await answer('This reasoning depends on the list being sorted. In an unsorted list, the matching element may be in the discarded half.');
    await page.getByRole('button', { name: 'Continue' }).click();
    await answer('I would keep the matching index as a candidate and continue searching to its left until the search interval is empty.');
    const submit = page.getByRole('button', { name: 'Submit to Gemini for feedback' });
    const resultHeading = page.getByRole('heading', { name: 'Your understanding profile' });
    await submit.click();
    await resultHeading.or(page.getByRole('alert')).first().waitFor({ timeout: 35_000 });
    if (!(await resultHeading.isVisible())) {
      assert.match(await page.getByLabel('Your response').inputValue(), /matching index as a candidate/);
      await submit.click();
    }
    await resultHeading.waitFor({ timeout: 35_000 });
    await waitText('Provisional AI evaluation');
    await waitText('Recommended next step');
    const detail = page.locator('.review-detail').first();
    assert.equal(await detail.getAttribute('open'), null);
    await detail.locator('summary').first().focus();
    await page.keyboard.press('Enter');
    await detail.getByText('Criterion-level feedback', { exact: true }).click();
    await detail.locator('.criterion').first().waitFor();
    assert.equal(await page.getByRole('combobox').count(), 0);
    const evaluation = replies['/api/assessments/evaluate'] as { reviews: { feedback: string; practice: string; criteria: { score: number }[] }[] };
    assert.equal(evaluation.reviews.length, 3);
    assert.equal(evaluation.reviews.flatMap(review => review.criteria).length, 6);
    assert.ok(evaluation.reviews.every(review => review.feedback && review.practice && review.criteria.every(item => [0, 1, 2].includes(item.score))));
    if (screenshots) await page.screenshot({ path: 'docs/screenshots/results.png', fullPage: true });
    assert.deepEqual(runtimeErrors, []);
    console.log('Passed: live browser journey through Compass API and Gemini, with 3 generated questions, 6 criterion scores, personalised feedback and no self-grading.');
  } else {
  const questions = dimensions.map((dimension, i) => ({ id: 'q' + i, dimension, prompt: dimension + ' sorted order.', concept: 'Binary search' }));
  await page.route('**/api/assessments/generate', async route => {
    const payload = route.request().postDataJSON();
    assert.equal(payload.source, 'Binary search uses sorted order.');
    assert.equal(payload.consent, true);
    assert.equal(payload.subject, 'Computer Science');
    assert.equal(payload.difficulty, 'Advanced');
    assert.equal(payload.focus, 'Search invariants');
    await route.fulfill({ json: { questions, subject: 'Computer Science', token: 'opaque-test-token' } });
  });
  let evaluateCalls = 0;
  await page.route('**/api/assessments/evaluate', async route => {
    const payload = route.request().postDataJSON();
    assert.equal(payload.token, 'opaque-test-token');
    assert.equal(payload.answers[2].text, 'Transfer response preserved.');
    assert.equal(payload.source, undefined);
    if (++evaluateCalls === 1) { await route.fulfill({ status: 429, json: { error: 'quota' } }); return; }
    const criteria = (id: string) => [0, 1].map(i => ({ id: id + 'c' + i, description: 'Describe the reasoning', zero: 'Absent', one: 'Partial', two: 'Complete' }));
    await route.fulfill({ json: {
      questions: questions.map(q => ({ ...q, sourceQuote: 'Binary search uses sorted order.', reasoning: 'Order', reference: 'Reference answer fixture.', criteria: criteria(q.id), misconceptions: [] })),
      reviews: questions.map(q => ({ id: q.id, criteria: criteria(q.id).map(c => ({ id: c.id, score: 1, explanation: 'Partial', quote: '' })), evidence: 'Uses order', missing: 'Explain both sides', misconceptions: [], feedback: 'Check an invariant.', practice: 'Trace the next search.' })),
    } });
  });
  await material().fill('Binary search uses sorted order.');
  await page.getByLabel('Subject', { exact: true }).selectOption('custom');
  await page.getByLabel(/Custom subject/).fill('Computer Science');
  await page.getByLabel('Difficulty').selectOption('Advanced');
  await page.getByLabel(/Focus area/).fill('Search invariants');
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Generate with Gemini' }).click();
  await prediction('80');
  assert.equal(await page.getByText('Reference answer fixture.').count(), 0);
  await answer('Explain response.');
  await page.getByRole('button', { name: 'Continue' }).click();
  await answer('Challenge response.');
  await page.getByRole('button', { name: 'Continue' }).click();
  await answer('Transfer response preserved.');
  await page.getByRole('button', { name: 'Submit to Gemini for feedback' }).click();
  await waitText('Gemini reached its request quota. Wait at least a minute before trying again.');
  assert.equal(await page.getByLabel('Your response').inputValue(), 'Transfer response preserved.');
  await page.getByRole('button', { name: 'Submit to Gemini for feedback' }).click();
  await waitText('Gap +30 percentage points');
  await waitText('Trace the next search.');
  assert.ok(!(await page.evaluate(() => JSON.stringify(localStorage))).includes('Transfer response preserved.'));
  await page.getByRole('button', { name: 'Go to my learning' }).click();
  await waitText('Computer Science');
  assert.equal(evaluateCalls, 2);
  assert.deepEqual(runtimeErrors, []);
  console.log('Passed: simulated Gemini browser flow, hidden reference, quota retry, confidence gap and raw-response privacy.');
  }
  assert.deepEqual(consoleErrors, []);
} finally {
  await browser.close();
  await server?.close();
}

