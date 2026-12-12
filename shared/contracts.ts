import { z } from 'zod';

export const dimensions = ['Explain', 'Challenge', 'Transfer'] as const;
export const subjects = ['Programming', 'Mathematics', 'Economics'] as const;
export const difficulties = ['Foundational', 'Intermediate', 'Advanced'] as const;
export const limits = { file: 10 * 1024 * 1024, pages: 40, source: 20_000, answer: 4_000, subject: 100 };
export const defaultModel = 'gemini-3.5-flash-lite';

const line = (max: number) => z.string().trim().min(1).max(max);
const material = (max: number) => z.string().max(max).refine(text => text.trim().length > 0);
export const subjectLabel = line(limits.subject).refine(label => !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(label));
export const generateInput = z.strictObject({
  source: material(limits.source),
  subject: subjectLabel.nullable().default(null),
  difficulty: z.enum(difficulties).default('Intermediate'),
  focus: z.string().trim().max(160).default(''),
  consent: z.literal(true),
});
export const evaluateInput = z.strictObject({
  token: line(80_000),
  answers: z.array(z.strictObject({ id: line(30), text: material(limits.answer) })).length(3),
  consent: z.literal(true),
});
const criterion = z.object({
  description: line(235).describe('Observable understanding of a concept, relationship, application or justification.'),
  zero: line(235).describe('No correct evidence. Vocabulary alone or repetition of the question earns zero.'),
  one: line(235).describe('A specific, correct but incomplete claim, inference or application.'),
  two: line(235).describe('Evidence sufficient to demonstrate the entire criterion, including equivalent reasoning.'),
});
const generatedQuestion = z.object({
  dimension: z.enum(dimensions), prompt: line(900), concept: line(100), sourceQuote: line(300),
  reasoning: line(550), reference: line(850), misconceptions: z.array(line(200)).max(3),
  criteria: z.array(criterion).length(2),
});
export const generated = z.object({
  insufficientMaterial: z.boolean(), subject: subjectLabel.nullable(), questions: z.array(generatedQuestion).max(3),
});
export const evaluated = z.object({
  reviews: z.array(z.object({
    id: line(30),
    criteria: z.array(z.object({
      id: line(30),
      quote: z.string().max(220).describe('Exact contiguous student text supporting the awarded points. Empty if zero.'),
      explanation: line(440).describe('What the quoted text establishes for this criterion and what, if anything, is missing.'),
      score: z.number().int().min(0).max(2),
    })).length(2),
    evidence: line(440), missing: line(440), misconceptions: z.array(line(220)).max(3),
    feedback: line(500), practice: line(500),
  })).length(3),
});

export type Generation = z.infer<typeof generated>;
export type AssessmentQuestion = Omit<Generation['questions'][number], 'criteria'> & {
  id: string; criteria: (z.infer<typeof criterion> & { id: string })[];
};
export type PublicQuestion = Pick<AssessmentQuestion, 'id' | 'dimension' | 'prompt' | 'concept'>;
export type Review = z.infer<typeof evaluated>['reviews'][number];
export type Subject = typeof subjects[number];
export type Difficulty = typeof difficulties[number];

export function practiceScore(scores: number[]) {
  return Math.round(100 * scores.reduce((sum, score) => sum + score, 0) / 12);
}


