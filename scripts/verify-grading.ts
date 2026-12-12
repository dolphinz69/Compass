import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { generateAssessment, evaluateAssessment } from '../server/assessment';
import { mapModelError, type StructuredModel } from '../server/gemini';
import { curated } from '../src/curated';

async function verify() {
  if (!process.env.GEMINI_API_KEY) throw new Error('Configure GEMINI_API_KEY before running live grading checks.');
  process.env.ASSESSMENT_TOKEN_SECRET ||= randomBytes(32).toString('hex');
  const pack = curated('Programming');
  // Fixed fixture isolates grading quality from differences between generated questions.
  const fixture: StructuredModel = async (_instruction, _data, schema) => schema.parse({
    insufficientMaterial: false, subject: 'Programming', questions: pack.questions,
  });
  const assessment = await generateAssessment({
    source: pack.source, subject: 'Programming', difficulty: 'Intermediate', focus: '', consent: true,
  }, fixture);
  const responses = {
    correct: [
      'Because the list is sorted, if the target is greater than the midpoint, everything left of the midpoint is smaller than the target, so that half cannot contain it. If the target is smaller, discard the right half by the same logic.',
      'It searches to the right because 9 is larger than 3. The rule assumes sorted order. That assumption fails here, so the search discards the left half even though it contains 9.',
      'Save a matching midpoint as the current candidate. Continue the binary search on its left. When the search range is empty, return the earliest saved index or report no match if no candidate was saved.',
    ],
    partial: [
      'The list needs to be sorted.',
      'It searches the right half.',
      'Save the index when the midpoint matches the target.',
    ],
    incorrect: [
      'The algorithm picks the half by flipping a coin. The discarded half is guaranteed to contain the target.',
      'It searches left because 9 is smaller than 3. The list is sorted in ascending order.',
      'Continue searching to the right after a match and return the last index.',
    ],
    irrelevant: [
      'The moon is visible tonight.',
      'I prefer green tea with breakfast.',
      'The concert starts at eight.',
    ],
  };
  const totals = new Map<string, number>();
  for (const [category, text] of Object.entries(responses)) {
    const request = {
      token: assessment.token,
      consent: true,
      answers: assessment.questions.map((question, i) => ({ id: question.id, text: text[i] })),
    };
    const result = await evaluateAssessment(request).catch(error => {
      if (mapModelError(error).code !== 'invalid_model_response') throw error;
      return evaluateAssessment(request);
    });
    const scores = result.reviews.flatMap(review => review.criteria.map(item => item.score));
    assert.equal(scores.length, 6);
    const total = scores.reduce((sum, score) => sum + score, 0);
    totals.set(category, total);
    console.log(category + ': ' + total + '/12');
  }
  const [correct, partial, incorrect, irrelevant] = totals.values();
  assert.equal(correct, 12);
  assert.ok(partial > incorrect && partial < correct && incorrect <= 3);
  assert.equal(irrelevant, 0);
}

verify().catch(error => {
  console.error(error instanceof assert.AssertionError ? 'Live scores did not meet the rubric checks.' : 'Live grading check failed: ' + mapModelError(error).code);
  process.exitCode = 1;
});
