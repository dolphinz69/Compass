import { dimensions, practiceScore } from '../shared/contracts';
import type { AttemptRecord } from './history';

const center = [150, 107] as const;
const axes = [[150, 34], [222, 153], [78, 153]] as const;
const point = (axis: readonly [number, number], fraction: number) =>
  axis.map((value, i) => center[i] + (value - center[i]) * fraction).join(',');
const outline = (fractions: number[]) => axes.map((axis, i) => point(axis, fractions[i])).join(' ');

export function Radar({ scores }: { scores?: number[] }) {
  const label = scores
    ? dimensions.map((dimension, i) => `${dimension}: ${scores[i]} out of 4`).join(', ')
    : 'Understanding profile preview showing the three Compass dimensions';
  const empty = scores?.every(score => score === 0);
  return <svg className="radar-chart" viewBox="0 0 300 190" role="img" aria-label={label}>
    {[1, 2, 3, 4].map(level => <polygon className="radar-grid" key={level} points={outline(axes.map(() => level / 4))} />)}
    {axes.map(([x, y]) => <line className="radar-grid" key={x} x1={center[0]} y1={center[1]} x2={x} y2={y} />)}
    {scores && !empty && <polygon className="radar-shape" points={outline(scores.map(score => score / 4))} />}
    {scores && (empty ? <circle className="radar-dot" cx={center[0]} cy={center[1]} r="4" /> : axes.map((axis, i) => {
      const [x, y] = point(axis, scores[i] / 4).split(',');
      return <circle className="radar-dot" key={i} cx={x} cy={y} r="4" />;
    }))}
    <text x="150" y="21" textAnchor="middle">Explain</text>
    <text x="231" y="174" textAnchor="middle">Challenge</text>
    <text x="69" y="174" textAnchor="middle">Transfer</text>
  </svg>;
}

export function DimensionMeters({ scores }: { scores: number[] }) {
  return <div className="dimension-scores">{dimensions.map((dimension, i) =>
    <div key={dimension}><p><strong>{dimension}</strong><span>{scores[i]} / 4</span></p>
      <progress aria-label={dimension} max={4} value={scores[i]} /></div>)}</div>;
}

export function ScorePanel({ entry }: { entry: AttemptRecord }) {
  const score = practiceScore(entry.scores);
  const total = entry.scores.reduce((sum, value) => sum + value, 0);
  const gap = entry.prediction - score;
  const highest = Math.max(...entry.scores);
  const lowest = Math.min(...entry.scores);
  const tied = highest === lowest;
  const strongest = dimensions.filter((_, i) => entry.scores[i] === highest).join(' and ');
  const priorities = dimensions.filter((_, i) => entry.scores[i] === lowest).join(' and ');
  return <div className="profile-grid">
    <section className="panel profile-overview" aria-label="Score overview">
      <p className="eyebrow">Overall practice score</p>
      <div className="score-ring" role="img" aria-label={`${score}% overall, ${total} out of 12 points`}>
        <svg viewBox="0 0 144 144" aria-hidden="true"><circle className="ring-track" cx="72" cy="72" r="61" />
          {score > 0 && <circle className="ring-value" cx="72" cy="72" r="61" pathLength="100" strokeDasharray={`${score} ${100 - score}`} transform="rotate(-90 72 72)" />}
        </svg>
        <span aria-hidden="true">{score}<small>%</small></span>
      </div>
      <p className="score-caption">{total} / 12 points · Equal dimension weights</p>
    </section>
    <section className="panel profile-dimensions" aria-label="Understanding profile">
      <p className="eyebrow">Understanding profile</p>
      <div className="profile-breakdown"><Radar scores={entry.scores} /><DimensionMeters scores={entry.scores} /></div>
      <div className="profile-insights">
        <div><strong>Strongest dimension</strong><p>{tied ? (highest === 0 ? 'No dimension scored above zero' : 'All three dimensions tied') : strongest}</p></div>
        <div><strong>Priority for improvement</strong><p>{lowest === 4 ? 'Ready for a stretch exercise' : tied ? 'Practise all three dimensions' : priorities}</p></div>
      </div>
    </section>
    <section className="panel profile-calibration">
      <div><p className="eyebrow">Confidence check</p><h2>Prediction vs. performance</h2>
        <p className="gap">Gap {gap > 0 ? '+' : ''}{gap} percentage points</p>
        <p className="muted">{gap === 0 ? 'Your prediction matched this practice result.' : gap > 0 ? 'Your prediction was higher. Look for a criterion your response only partially showed.' : 'Your score was higher. Identify a piece of reasoning you can reuse.'}</p>
      </div>
      <div className="dimension-scores confidence-meters">{[['Predicted', entry.prediction], ['Assessed', score]].map(([label, value]) =>
        <div key={label}><p><strong>{label}</strong><span>{value}%</span></p><progress aria-label={String(label)} max={100} value={Number(value)} /></div>)}</div>
    </section>
  </div>;
}
