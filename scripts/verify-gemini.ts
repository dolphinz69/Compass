import { randomBytes } from 'node:crypto';
import { generateAssessment, evaluateAssessment } from '../server/assessment';
import { geminiClient, mapModelError, modelId } from '../server/gemini';

async function verify() {
  if (!process.env.GEMINI_API_KEY) {
    console.error('Set GEMINI_API_KEY in .env.local to run the live Gemini check.');
    process.exitCode = 1;
    return;
  }
  process.env.ASSESSMENT_TOKEN_SECRET ||= randomBytes(32).toString('hex');
  const metadata = await geminiClient().models.get({ model: modelId() });
  console.log('API model:', metadata.name);
  const attempt = await generateAssessment({
    source: 'Binary search needs a sorted sequence. Compare the target to the midpoint and discard the half where it cannot appear. To find the first duplicate, save the matching index and continue searching left.',
    subject: 'Programming', difficulty: 'Intermediate', focus: 'Search invariants', consent: true,
  });
  const evaluation = await evaluateAssessment({
    token: attempt.token, consent: true, answers: attempt.questions.map(question => ({
      id: question.id, text: 'The order lets us rule out values on one side of the midpoint. On an unsorted list this fails. For the first duplicate, remember the match and search to its left.',
    })),
  });
  console.log('Structured generation and evaluation passed:', evaluation.reviews.length, 'reviewed dimensions.');
}

verify().catch(error => {
  const failure = mapModelError(error);
  console.error('Live Gemini check failed:', failure.code, '(HTTP ' + failure.status + ').');
  process.exitCode = 1;
});

