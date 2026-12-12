import { dimensions, type AssessmentQuestion, type Subject } from '../shared/contracts';

type Item = [prompt: string, reference: string, first: string, second: string, practice: string];
const packs: Record<Subject, { topic: string; source: string; items: [Item, Item, Item]; choice: { options: string[]; correct: number; rationale: string } }> = {
  Programming: {
    topic: 'Binary search',
    source: 'Binary search looks at the midpoint of a sorted sequence. Each comparison lets you discard the side that cannot contain the target.',
    items: [
      ['Why can binary search discard half of a sorted list after comparing the midpoint with the target?', 'If the target is smaller than the midpoint, all entries to its right are also greater than the target. If larger, the argument reverses.', 'Connects the comparison to sorted order.', 'Explains why the discarded side cannot contain the target.','Trace the search for 7 in [1, 3, 5, 7, 9]. Name the invariant after each comparison.'],
      ['Ordinary binary search checks the middle entry (3) first in [1, 9, 3, 5, 7]. Where does it search for 9 next? Explain the assumption behind its choice.', 'It searches right because 9 > 3. It incorrectly rules out the left because this list is not sorted.', 'Predicts the next search direction.', 'Identifies the broken sorted-order assumption and its consequence.','Construct another list where the search discards the target after one comparison.'],
      ['How would you adapt binary search to return the first occurrence when a sorted sequence contains duplicates?', 'Record a matching midpoint as a candidate and continue left. The best recorded match is the earliest occurrence when the range is empty.', 'Records the current match as a candidate.', 'Continues searching left and accounts for what to return.','Trace a first-match search for 4 in [1, 4, 4, 4, 8], recording the candidate at each step.'],
    ],
    choice: {options:['Search the left half','Search the right half','Check both halves'],correct:1,rationale:'The usual rule moves right because 9 > 3. Here that discards the target because the input is unsorted.'},
  },
  Mathematics: {
    topic: 'Conditional probability',
    source: 'A conditional probability restricts the sample space to cases where the condition holds. Reversing the condition changes the denominator.',
    items: [
      ['Explain what changes in the denominator when we ask for P(A given B).','We restrict attention to B and take the share of those cases that also satisfy A.','Identifies B as the restricted sample space.','Connects the numerator to the overlap of A and B.','Draw a two-way table and shade the denominator for P(A given B).'],
      ['Nine out of ten defective items are flagged. Someone concludes nine out of ten flagged items are defective. Is that conclusion justified? Explain.', 'The two statements condition on different events. The second also depends on how common defects and false flags are.','Identifies the relationship between the two conditional probabilities.','Explains the role of false flags or the defect base rate.','Build a table in which rare defects produce many false positives, even with high sensitivity.'],
      ['Of 1,000 parts, 20 are defective. The scanner flags 18 defective and 42 sound parts. What fraction of flagged parts are defective? Explain your denominator.', '18 out of 60, or 30%. The denominator includes all flags, both true and false.', 'Counts 60 total flags.','Uses the 18 defective flagged parts as the numerator and explains the fraction.','Recompute the fraction if the false flags fall from 42 to 12.'],
    ],
    choice:{options:['Yes, the same two events are involved','No, the probabilities condition on different events','Only if the scanner flags no defective parts'],correct:1,rationale:'The original rate conditions on defects. The conclusion conditions on flags.'},
  },
  Economics: {
    topic: 'Opportunity cost',
    source: 'Opportunity cost is the value of the next-best forgone alternative. A sunk cost is irrecoverable and does not change across current choices.',
    items: [
      ['Explain why opportunity cost uses the next-best alternative instead of adding the value of all rejected options.','When the options are mutually exclusive, choosing differently lets you take only the best alternative you gave up.','References the best feasible forgone alternative.','Explains why mutually exclusive alternatives cannot be added together.','List three competing uses of one hour and identify the single forgone option.'],
      ['You paid a non-refundable $30 for a ticket. Staying home now offers higher value and costs nothing more. Should the $30 determine today’s decision? Explain.', 'No. Paying $30 is unchanged across both choices. Compare only the costs and benefits that differ now.','Recognises the $30 as irrecoverable.','Explains how to compare the remaining options.','Repeat the decision if the ticket becomes refundable and identify what changes.'],
      ['A student group has one room and can earn $80 net from a workshop, $50 net from a meetup, or nothing from leaving it empty. What is the opportunity cost of choosing the workshop? Justify it.', 'The meetup is the best alternative forgone. Its net value is $50.', 'Identifies the meetup as the next-best use.','Quantifies the net value of the forgone option.','Re-rank the options if the meetup has a new sponsor offering $45.'],
    ],
    choice:{options:['Yes, attending recovers the $30','No, the $30 applies either way','Yes, the $30 is the value of staying home'],correct:1,rationale:'The ticket payment is already sunk. Compare the incremental costs and benefits of attending and staying home.'},
  },
};

export function curated(subject: Subject) {
  const pack = packs[subject];
  const questions: AssessmentQuestion[] = pack.items.map(([prompt, reference, first, second], i) => ({
    id: 'q' + i, dimension: dimensions[i], concept: pack.topic, prompt, reference, reasoning: reference,
    sourceQuote: pack.source, misconceptions: [], criteria: [first, second].map((description, j) => ({
      id: 'q' + i + 'c' + j, description, zero: 'The response does not show this yet.',
      one: 'The response shows part of this reasoning.', two: 'The response clearly shows this reasoning.',
    })),
  }));
  return { ...pack, questions, practice: pack.items.map(item => item[4]), version: 1 };
}

