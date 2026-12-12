import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { dimensions } from '../shared/contracts';
import { generateAssessment, evaluateAssessment } from '../server/assessment';
import { geminiClient, mapModelError, modelId } from '../server/gemini';

async function runStage<T>(label: string, operation: () => Promise<T>) {
  try {
    return await operation();
  } catch (error) {
    if (mapModelError(error).code !== 'invalid_model_response') throw error;
    console.log(label + ': retrying a rejected Gemini response.');
    return operation();
  }
}

async function verify() {
  if (!process.env.GEMINI_API_KEY) {
    console.error('Set GEMINI_API_KEY in .env.local to run the live Gemini check.');
    process.exitCode = 1;
    return;
  }
  process.env.ASSESSMENT_TOKEN_SECRET ||= randomBytes(32).toString('hex');
  const metadata = await geminiClient().models.get({ model: modelId() });
  console.log('API model:', metadata.name);
  const fixtures = [
    {
      expected: /biolog|botan|plant physiol/i, label: 'Biology (auto-detected)',
      request: { source: 'Stomata are pores in leaf surfaces that allow carbon dioxide to enter and water vapour to escape. In many plants, stomata close when the leaf loses water faster than the roots can replace it. Closing stomata conserves water but also reduces carbon dioxide uptake, which may slow photosynthesis.' },
      answers: [
        'Open stomata let carbon dioxide diffuse into the leaf but also allow water vapour to escape.',
        'Closing stomata limits water loss, but that does not mean it improves photosynthesis because the leaf has less access to carbon dioxide.',
        'During a hot, dry afternoon, water may leave the leaf faster than the roots can supply it. The plant may close stomata, which reduces water loss and carbon dioxide uptake.',
      ],
    },
    {
      expected: /^Social History$/, label: 'History (custom subject)',
      request: { subject: 'Social History', difficulty: 'Advanced', focus: 'Comparing primary sources', source: 'In nineteenth-century industrial towns, newspapers sometimes celebrated factory expansion as progress. Factory inspectors recorded working hours and safety conditions. Letters from workers described family routines and wages. These sources were written for different audiences and survive unevenly. Historians ask who produced each source, why it was written, and whose experience it leaves out.' },
      answers: [
        'An inspector records conditions in an official role, while a newspaper writes for its readers. Comparing them can reveal how the intended audience shaped the account.',
        'A newspaper praising expansion does not tell us how all workers experienced it. Compare that claim with inspection records and workers’ letters, and consider whose accounts survive.',
        'For a different town I would compare publicity from factory owners with inspection records and letters from workers, checking their dates, purposes and missing perspectives.',
      ],
    },
  ];
  for (const fixture of fixtures) {
    const attempt = await runStage(fixture.label + ' generation', () => generateAssessment({ ...fixture.request, consent: true }));
    assert.match(attempt.subject, fixture.expected);
    assert.deepEqual(attempt.questions.map(question => question.dimension), dimensions);
    const submission = {
      token: attempt.token, consent: true,
      answers: attempt.questions.map((question, i) => ({ id: question.id, text: fixture.answers[i] })),
    };
    const evaluation = await runStage(fixture.label + ' evaluation', () => evaluateAssessment(submission));
    assert.equal(evaluation.reviews.length, 3);
    assert.ok(evaluation.reviews.every(review => review.criteria.length === 2 && review.feedback.trim()));
    console.log(fixture.label + ': 3 grounded questions and 6 criterion scores.');
  }
}

verify().catch(error => {
  const failure = mapModelError(error);
  console.error(error instanceof assert.AssertionError ? 'Live Gemini output failed the discipline or assessment checks.' :
    'Live Gemini check failed: ' + failure.code + ' (HTTP ' + failure.status + ').');
  process.exitCode = 1;
});

