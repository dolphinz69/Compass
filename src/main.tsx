import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ArrowRight, BookOpen, ChevronDown, CircleHelp, Compass, FileUp, Layers3, LoaderCircle, MoveUpRight, ScanLine } from 'lucide-react';
import { difficulties, dimensions, limits, practiceScore, subjectLabel, subjects, type AssessmentQuestion, type Difficulty, type PublicQuestion, type Review, type Subject } from '../shared/contracts';
import { curated } from './curated';
import { assessmentRequest } from './client';
import { readMaterial } from './ingest';
import { clearHistory, previousComparable, readHistory, saveHistory, type AttemptRecord } from './history';
import { Radar, ScorePanel } from './profile';
import './style.css';

type Page = 'home' | 'start' | 'confidence' | 'assessment' | 'review' | 'results' | 'dashboard';
type AttemptSetup = { sample: boolean; questions: PublicQuestion[] } &
  ({ mode: 'curated'; subject: Subject; token?: never } | { mode: 'ai'; subject: string; token: string });
type Attempt = AttemptSetup & { id: string };
type Evaluation = { questions: AssessmentQuestion[]; reviews: Review[]; model?: string };
const dimensionCopy = ['Put the reasoning into your own words.', 'Find where an assumption or argument breaks.', 'Use the same idea in an unfamiliar situation.'];
const icons = [BookOpen, ScanLine, Layers3];
const suggestedSubjects = ['Biology', 'Chemistry', 'Economics', 'History', 'Literature', 'Mathematics', 'Physics', 'Programming'];
const pageFromHash = (): Page => ({ '#start': 'start', '#dashboard': 'dashboard' }[location.hash] as Page || 'home');

function App() {
  const [page, setPage] = useState<Page>(pageFromHash);
  const [mode, setMode] = useState<'ai' | 'curated'>('ai');
  const [aiStatus, setAiStatus] = useState<'checking' | 'configured' | 'offline'>('checking');
  const [accessRequired, setAccessRequired] = useState(false);
  const [accessToken, setAccessToken] = useState('');
  const [subject, setSubject] = useState<Subject>('Programming');
  const [aiSubject, setAiSubject] = useState('auto');
  const [customSubject, setCustomSubject] = useState('');
  const [difficulty, setDifficulty] = useState<Difficulty | ''>('');
  const [focus, setFocus] = useState('');
  const [source, setSource] = useState('');
  const [consent, setConsent] = useState(false);
  const [attempt, setAttempt] = useState<Attempt>();
  const [prediction, setPrediction] = useState('');
  const [step, setStep] = useState(0);
  const [answers, setAnswers] = useState(['', '', '']);
  const [choice, setChoice] = useState<number>();
  const [ratings, setRatings] = useState<Record<string, number>>({});
  const [evaluation, setEvaluation] = useState<Evaluation>();
  const [result, setResult] = useState<AttemptRecord>();
  const [history, setHistory] = useState<AttemptRecord[]>(() => { try { return readHistory(); } catch { return []; } });
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [materialName, setMaterialName] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const main = useRef<HTMLElement>(null);
  const requestVersion = useRef(0);

  function go(next: Page, external = false) {
    requestVersion.current++;
    setBusy(false);
    setError('');
    setPage(next);
    if (!external) {
      const hash = next === 'home' ? '' : next === 'dashboard' ? '#dashboard' : '#start';
      if (location.hash !== hash) window.history.pushState(null, '', location.pathname + location.search + hash);
    }
  }

  useEffect(() => {
    const request = new AbortController();
    fetch('/api/assessments/status', { signal: AbortSignal.any([request.signal, AbortSignal.timeout(2500)]) })
      .then(async response => response.ok ? await response.json() : null)
      .then(status => {
        if (request.signal.aborted) return;
        setAiStatus(status?.configured === true ? 'configured' : 'offline');
        setAccessRequired(status?.accessRequired === true);
      })
      .catch(() => { if (!request.signal.aborted) setAiStatus('offline'); });
    return () => request.abort();
  }, []);
  useEffect(() => {
    const onRoute = () => { go(pageFromHash(), true); };
    window.addEventListener('popstate', onRoute);
    window.addEventListener('hashchange', onRoute);
    return () => { window.removeEventListener('popstate', onRoute); window.removeEventListener('hashchange', onRoute); };
  }, []);
  useEffect(() => {
    main.current?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }, [page, step]);

  async function run(operation: (current: () => boolean) => Promise<void>) {
    const version = ++requestVersion.current;
    const current = () => requestVersion.current === version;
    setBusy(true);
    setError('');
    try { await operation(current); }
    catch (failure) { if (current()) setError((failure as Error).message); }
    finally { if (current()) setBusy(false); }
  }

  function begin(setup: AttemptSetup) {
    setAttempt({ ...setup, id: crypto.randomUUID() });
    setAnswers(['', '', '']); setPrediction(''); setChoice(undefined); setRatings({});
    setEvaluation(undefined); setResult(undefined); setStep(0); setNotice('');
    go('confidence');
  }
  function sample() {
    setMode('curated');
    setSubject('Programming');
    startCurated('Programming', true);
  }
  function startCurated(selected = subject, sample = false) {
    const questions = curated(selected).questions.map(({ id, prompt, dimension, concept }) => ({ id, prompt, dimension, concept }));
    begin({ mode: 'curated', subject: selected, questions, sample });
  }
  function loadFile(files: FileList | null) {
    if (busy || !files?.length) return;
    if (files.length !== 1) { setError('Choose one PDF or TXT file at a time.'); return; }
    const file = files[0];
    setUploading(true);
    void run(async current => {
      const text = await readMaterial(file);
      if (current()) { setSource(text); setMaterialName(file.name); }
    }).finally(() => setUploading(false));
  }
  const selectedAiSubject = aiSubject === 'auto' ? null : aiSubject === 'custom' ? customSubject.trim() : aiSubject;
  const validAiSubject = selectedAiSubject === null || subjectLabel.safeParse(selectedAiSubject).success;

  async function generate() {
    if (!validAiSubject) return;
    await run(async current => {
      const generated = await assessmentRequest<{ token: string; subject: string; questions: PublicQuestion[] }>('generate', {
        source, subject: selectedAiSubject, difficulty: difficulty || undefined, focus, consent,
      }, accessToken.trim());
      if (current()) begin({ ...generated, mode: 'ai', sample: false });
    });
  }

  function complete(scores: number[], details: Evaluation) {
    if (!attempt) return;
    const summary = { id: attempt.id, timestamp: new Date().toISOString(), scores, version: 1, prediction: Number(prediction), sample: attempt.sample };
    const entry: AttemptRecord = attempt.mode === 'ai'
      ? { ...summary, mode: 'ai', subject: attempt.subject }
      : { ...summary, mode: 'curated', subject: attempt.subject };
    setResult(entry);
    setEvaluation(details);
    setNotice('');
    try {
      saveHistory(entry);
      setHistory(readHistory());
    } catch { setNotice('Your result is visible here, but browser storage could not save it.'); }
    go('results');
  }

  async function submit() {
    if (!attempt) return;
    if (!attempt.token) { go('review'); return; }
    await run(async current => {
      const details = await assessmentRequest<Evaluation>('evaluate', {
        token: attempt.token, consent: true,
        answers: attempt.questions.map(({ id }, i) => ({ id, text: answers[i] })),
      }, accessToken.trim());
      if (current()) complete(details.reviews.map(review => review.criteria.reduce((sum, item) => sum + item.score, 0)), details);
    });
  }

  const pack = attempt?.mode === 'curated' ? curated(attempt.subject) : undefined;
  const currentQuestion = attempt?.questions[step];
  const heading = (kicker: string, title: string, description: string) => <header className="page-heading"><p className="eyebrow">{kicker}</p><h1>{title}</h1><p>{description}</p></header>;
  const problem = error && <p className="error" role="alert">{error}</p>;
  function changeMode(next: 'ai' | 'curated') { setMode(next); setError(''); }
  const aiFirst = aiStatus !== 'offline';
  const lowest = result ? Math.min(...result.scores) : undefined;
  const practiceIndices = lowest === 4 ? [2] : dimensions.flatMap((_, i) => result?.scores[i] === lowest ? [i] : []);
  function openSetup(next: 'ai' | 'curated') { setMode(next); go('start'); }

  return <div className="shell">
    <header className="site-header"><div className="nav-wrap">
      <a className="brand" href="#" aria-label="Compass home" onClick={e => { e.preventDefault(); go('home'); }}><Compass size={29} aria-hidden="true" />Compass<span>.</span></a>
      <nav aria-label="Main navigation">
        <a href="#dashboard" aria-current={page === 'dashboard' ? 'page' : undefined} onClick={e => { e.preventDefault(); go('dashboard'); }}>My learning</a>
        <a className="button nav-cta" href="#start" aria-current={page === 'start' ? 'page' : undefined} onClick={e => { e.preventDefault(); openSetup(aiFirst ? 'ai' : 'curated'); }}>{aiFirst ? 'Start AI assessment' : 'Start offline practice'} <ArrowRight size={15} /></a>
      </nav>
    </div></header>
    <main ref={main} tabIndex={-1} className={page === 'home' ? '' : 'inner' + (page === 'results' || page === 'dashboard' ? ' wide-page' : '')}>
      {page === 'home' && <>
        <section className="hero"><div className="hero-grid wrap">
          <div className="hero-copy"><p className="eyebrow"><span className="signal" /> A practice space for independent thinking</p>
          <h1>Learn with AI.<br /><em>Think for yourself.</em></h1>
          <p>Finishing coursework with AI can feel like understanding it. Compass turns your own notes, code or worked solutions into three questions that show where your reasoning holds up and what to practise next.</p>
          <div className="actions">{aiFirst && <button className="button light" onClick={() => openSetup('ai')}>Start AI assessment <ArrowRight size={18} /></button>}
          <button className={'button ' + (aiFirst ? 'ghost' : 'light')} onClick={() => openSetup('curated')}>Explore offline practice <MoveUpRight size={17} /></button></div>
          {aiStatus === 'offline' && <p className="availability">Gemini is unavailable on this instance. Curated practice works offline.</p>}</div>
          <div className="hero-card"><div className="card-top"><Compass size={22} /><span>Your understanding profile</span></div>
          <Radar /><p className="preview-caption">Your profile fills in after an assessment.</p></div>
        </div></section>
        <section className="wrap home-lower"><div><p className="eyebrow">The Compass framework</p><h2>Three ways to test understanding</h2></div>
          <div className="how-grid">{dimensions.map((dimension, i) => {
            const Icon = icons[i];
            return <article key={dimension}><Icon size={22} aria-hidden="true" /><h3>{dimension}</h3><p>{dimensionCopy[i]}</p></article>;
          })}</div>
        </section>
        <section className="wrap journey"><h2>How it works</h2><ol>
          <li><strong>Bring your material</strong><p>Preview a text PDF, TXT file or pasted excerpt.</p></li>
          <li><strong>Predict and answer</strong><p>Estimate your score, then answer three questions in your own words.</p></li>
          <li><strong>Choose what to practise</strong><p>Review your understanding profile and feedback tied to your answers.</p></li>
        </ol></section>
        <section className="wrap paths"><h2>Two ways to practise</h2>
          <div className="mode-grid">
            <article className="mode-card"><ScanLine size={23} /><h3>AI-powered assessment</h3><p>Bring a text PDF, TXT file or excerpt from any academic discipline. Gemini can detect the subject, create questions from your material, and evaluate your written answers.</p>
              <p className="muted">Requires Gemini and an internet connection.</p></article>
            <article className="mode-card"><BookOpen size={23} /><h3>Curated self-assessment · Offline</h3><p>Choose an authored topic in programming, maths or economics. Compass grades the multiple-choice item and guides you through scoring your own written reasoning.</p>
              <button className="text-action" onClick={sample}>Try the offline binary search sample <ArrowRight size={15} /></button></article>
          </div>
        </section>
        <aside className="wrap limitation"><CircleHelp size={22} /><p>Compass supports formative practice. AI feedback is provisional, and practice scores cannot verify mastery or detect AI use.</p></aside>
      </>}

      {page === 'start' && <>
        {heading('New assessment', 'What are you learning?', 'Choose how Compass creates your questions and evaluates your answers.')}
        <div className="mode-grid setup-modes" role="group" aria-label="Assessment mode">
          <button className="mode-card" aria-pressed={mode === 'ai'} onClick={() => changeMode('ai')} disabled={busy}><ScanLine size={22} /><strong>AI-powered assessment</strong><span>Questions from your material. Gemini scores each written answer and gives personalised feedback.</span><small>{aiStatus === 'offline' ? 'Gemini unavailable on this instance' : 'Automatic rubric evaluation'}</small></button>
          <button className="mode-card" aria-pressed={mode === 'curated'} onClick={() => changeMode('curated')} disabled={busy}><BookOpen size={22} /><strong>Curated self-assessment · Offline</strong><span>Choose a prepared topic and use a guided rubric to score your written reasoning.</span><small>Works without Gemini</small></button>
        </div>
        {mode === 'ai' && aiStatus === 'offline' && <p className="callout status-note">You can prepare an excerpt here. To complete an assessment on this instance, choose curated self-assessment above.</p>}
        <form className="panel stack" onSubmit={e => { e.preventDefault(); if (mode === 'ai') void generate(); else startCurated(); }}>
          <div className="fields">{mode === 'ai'
            ? <label>Subject<select aria-label="Subject" value={aiSubject} onChange={e => setAiSubject(e.target.value)} disabled={busy}>
                <option value="auto">Detect automatically</option>{suggestedSubjects.map(item => <option key={item}>{item}</option>)}<option value="custom">Enter a custom subject</option>
              </select></label>
            : <label>Subject<select aria-label="Subject" value={subject} onChange={e => setSubject(e.target.value as Subject)} disabled={busy}>{subjects.map(item => <option key={item}>{item}</option>)}</select></label>}
          {mode === 'ai' && <><label>Difficulty<select value={difficulty} onChange={e => setDifficulty(e.target.value as Difficulty | '')} disabled={busy}><option value="">Default · Intermediate</option>{difficulties.map(item => <option key={item}>{item}</option>)}</select></label><label>Focus area <small>Optional</small><input value={focus} maxLength={160} onChange={e => setFocus(e.target.value)} placeholder="e.g. Evidence and assumptions" disabled={busy} /></label></>}</div>
          {mode === 'ai' ? <>
            {aiSubject === 'custom' && <label>Custom subject <small>Use a discipline name without personal or course identifiers.</small><input required maxLength={limits.subject} value={customSubject} onChange={e => setCustomSubject(e.target.value)} placeholder="e.g. Environmental History" disabled={busy} /></label>}
            <label className={'file-control' + (dragging ? ' dragging' : '')}
              onDragOver={e => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); e.dataTransfer.dropEffect = busy ? 'none' : 'copy'; if (!busy) setDragging(true); } }}
              onDragLeave={e => { if (!(e.relatedTarget instanceof Node) || !e.currentTarget.contains(e.relatedTarget)) setDragging(false); }}
              onDrop={e => { e.preventDefault(); setDragging(false); loadFile(e.dataTransfer.files); }}>
              <span className="upload-icon"><FileUp size={24} aria-hidden="true" /></span>
              <span><strong>{dragging ? 'Drop to preview your document' : 'Drop a PDF or TXT file here'}</strong><small>Text PDFs or UTF-8 TXT · Up to 10 MiB · PDFs up to 40 pages</small></span>
              <span className="browse">Browse files</span>
              <input type="file" aria-label="Choose a PDF or TXT file" accept=".pdf,.txt" disabled={busy}
                onChange={e => { loadFile(e.currentTarget.files); e.currentTarget.value = ''; }} />
            </label>
            {materialName && <p className="muted" role="status">Preview loaded from {materialName}. Check the text before sending it.</p>}
            <label className="material-editor">Learning material <small>Paste notes, code or a worked solution, or edit the extracted text below.</small><textarea rows={8} value={source} onChange={e => setSource(e.target.value)} placeholder="Paste your learning material here…" disabled={busy} />
              <span className={source.length > limits.source ? 'error' : 'muted'}>{source.length.toLocaleString()} / {limits.source.toLocaleString()} characters{source.length > limits.source && ' · Trim the excerpt before sending.'}</span></label>
            <div className="callout"><strong>Controlled demo for adults</strong><p>Use public or synthetic materials only. Gemini receives the excerpt shown above and your topic settings. Google may review and use free-tier content to improve its services. Leave out personal, confidential and restricted coursework.</p></div>
            {accessRequired && <label>Demo access token <small>Use the token provided by the demo organiser.</small><input type="password" value={accessToken} onChange={e => setAccessToken(e.target.value)} maxLength={64} autoComplete="off" spellCheck={false} disabled={busy} /></label>}
            <label className="check"><input type="checkbox" checked={consent} onChange={e => setConsent(e.target.checked)} disabled={busy} />I’m 18 or older and agree to send this excerpt to Gemini.</label>
          </> : <div className="callout"><strong>{curated(subject).topic}</strong><p>{curated(subject).source}</p><p>Three authored questions. Objective grading and guided self-assessment run locally.</p></div>}
          {problem}
          {busy && <div className="loading-note" role="status"><LoaderCircle size={21} aria-hidden="true" /><span><strong>{uploading ? 'Reading your document locally' : 'Building your assessment with Gemini'}</strong><small>{uploading ? 'Your file stays in this browser.' : 'Compass is grounding one Explain, Challenge and Transfer question in your excerpt.'}</small></span></div>}
          <div className="actions"><button className="button" disabled={busy || (mode === 'ai' && (aiStatus !== 'configured' || !validAiSubject || (accessRequired && !/^[a-f0-9]{64}$/i.test(accessToken)) || !consent || !source.trim() || source.length > limits.source))}>{busy ? (uploading ? 'Reading document…' : 'Generating questions…') : mode === 'ai' ? 'Generate with Gemini' : 'Start curated practice'} <ArrowRight size={17} /></button>
          {error && mode === 'ai' && <button className="button subtle" type="button" onClick={() => changeMode('curated')}>Choose curated practice</button>}</div>
        </form>
      </>}

      {page === 'confidence' && attempt && <>
        {heading(attempt.token ? 'Generated from your material · ' + attempt.subject : attempt.sample ? 'Curated sample' : 'Curated practice', 'How do you expect to do?', 'Predict the overall percentage you expect to earn across all three questions.')}
        <form className="panel stack" onSubmit={e => { e.preventDefault(); go('assessment'); }}>
          {!attempt.token && pack && <div className="callout"><strong>{pack.topic}</strong><p>{pack.source}</p></div>}
          <label>My predicted score (%)<input className="prediction" type="number" min="0" max="100" step="1" required placeholder="0–100" value={prediction} onChange={e => setPrediction(e.target.value)} /></label>
          <p className="muted">Your prediction is a reflection prompt. It does not affect your score.</p>
          <div className="actions"><button className="button">Begin assessment <ArrowRight size={17} /></button><button type="button" className="button subtle" onClick={() => go('start')}>Back to setup</button></div>
        </form>
      </>}

      {page === 'assessment' && attempt && currentQuestion && <>
        {heading(attempt.token ? 'Gemini-generated assessment' : 'Curated assessment', currentQuestion.dimension, dimensionCopy[step])}
        <div className="steps" aria-label={'Step ' + (step + 1) + ' of 3'}>{dimensions.map((dimension, i) => <button key={dimension} className={i === step ? 'active' : ''} aria-current={i === step ? 'step' : undefined} disabled={busy || (i > step && !answers.slice(0, i).every(answer => answer.trim()))} onClick={() => { setError(''); setStep(i); }}>{dimension}</button>)}</div>
        <form className="panel stack" onSubmit={e => { e.preventDefault(); if (step < 2) { setStep(step + 1); setError(''); } else void submit(); }}>
          <p className="eyebrow">{currentQuestion.concept}</p><h2 className="question">{currentQuestion.prompt}</h2>
          {!attempt.token && step === 1 && pack && <fieldset><legend>Choose an answer</legend>{pack.choice.options.map((option, i) => <label className="check option" key={option}><input type="radio" name="objective" checked={choice === i} onChange={() => setChoice(i)} required />{option}</label>)}</fieldset>}
          <label>Your response<textarea required rows={7} maxLength={limits.answer} value={answers[step]} disabled={busy} onChange={e => { const value = e.target.value; setAnswers(items => items.map((item, i) => i === step ? value : item)); }} placeholder="Explain your reasoning in your own words." /></label>
          {step === 2 && attempt.token && <p className="muted">Submitting sends all three answers and your assessment rubric to Gemini for provisional feedback.</p>}
          {problem}
          <div className="actions">
            <button className="button" disabled={busy || !answers[step].trim() || (!attempt.token && step === 1 && choice === undefined) || (step === 2 && (!answers.every(answer => answer.trim()) || (!attempt.token && choice === undefined)))}>{busy ? 'Reviewing your answers…' : step < 2 ? 'Continue' : attempt.token ? 'Submit to Gemini for feedback' : 'Review my answers'} <ArrowRight size={17} /></button>
            {step > 0 && <button type="button" className="button subtle" disabled={busy} onClick={() => { setError(''); setStep(step - 1); }}>Previous question</button>}
            {error && attempt.token && <button type="button" className="button subtle" onClick={() => { setMode('curated'); go('start'); }}>Choose curated practice</button>}
          </div>
        </form>
      </>}

      {page === 'review' && attempt && pack && <>
        {heading('Guided self-assessment', 'Review your reasoning.', 'Compare your response with the reference and decide which parts your reasoning shows.')}
        <form className="stack" onSubmit={e => {
          e.preventDefault();
          const reviews: Review[] = pack.questions.map((question, i) => ({
            id: question.id, evidence: '', missing: '', misconceptions: [], practice: pack.practice[i],
            feedback: i === 1 ? pack.choice.rationale : 'Compare your reasoning with the reference answer and try the practice task.',
            criteria: question.criteria.map((criterion, j) => ({
              id: criterion.id, score: i === 1 && j === 0 ? (choice === pack.choice.correct ? 2 : 0) : ratings[criterion.id],
              explanation: i === 1 && j === 0 ? pack.choice.rationale : 'Guided self-assessment', quote: '',
            })),
          }));
          complete(reviews.map(review => review.criteria.reduce((sum, item) => sum + item.score, 0)), { questions: pack.questions, reviews });
        }}>
          {pack.questions.map((question, i) => <section className="panel stack" key={question.id}>
            <h2>{question.dimension}</h2><p>{question.prompt}</p><blockquote>{answers[i]}</blockquote><p><strong>Reference answer</strong><br />{question.reference}</p>
            {question.criteria.map((criterion, j) => i === 1 && j === 0 ? <div className="callout" key={criterion.id}><strong>Objective grading · {choice === pack.choice.correct ? '2 / 2' : '0 / 2'}</strong><p>{pack.choice.rationale}</p></div> :
              <label key={criterion.id}>{criterion.description}<select required value={ratings[criterion.id] ?? ''} onChange={e => {
                const value = e.target.value;
                setRatings(previous => { const next = { ...previous }; if (value === '') delete next[criterion.id]; else next[criterion.id] = Number(value); return next; });
              }}><option value="">Choose an evidence level</option><option value="0">0 · Not yet shown</option><option value="1">1 · Partly shown</option><option value="2">2 · Clearly shown</option></select></label>)}
          </section>)}
          <div><button className="button">See my results <ArrowRight size={17} /></button></div>
        </form>
      </>}

      {page === 'results' && result && <>
        {heading(result.mode === 'ai' ? 'Provisional AI evaluation' : 'Objective grading + guided self-assessment', 'Your understanding profile', 'These provisional practice scores reflect one assessment. Use the rubric evidence to decide what to revisit.')}
        {notice && <p className="error" role="status">{notice}</p>}
        <ScorePanel entry={result} />
        <section className="panel next"><p className="eyebrow">Recommended next step</p><h2>{lowest === 4 ? 'Stretch your reasoning' : 'Put feedback into practice'}</h2>
          <div className="practice-list">{practiceIndices.map(i => <article key={i}><h3>{dimensions[i]}</h3><p>{evaluation?.reviews[i].practice ?? (result.mode === 'curated' ? curated(result.subject).practice[i] : dimensionCopy[i] + ' Use a fresh example from the same subject.')}</p></article>)}</div>
        </section>
        {evaluation && <>
          <div className="stack result-details"><h2>Review the evidence</h2>{evaluation.questions.map((question, i) => {
            const review = evaluation.reviews[i];
            return <details className="panel review-detail" key={question.id}><summary><span>{question.dimension}</span><span className="detail-score">{result.scores[i]} / 4 <ChevronDown size={17} aria-hidden="true" /></span></summary>
              <div className="stack"><p><strong>{question.concept}</strong><br />{question.prompt}</p>
              {review.evidence && <p><strong>Evidence of understanding</strong><br />{review.evidence}</p>}
              {review.missing && <p><strong>Reasoning to revisit</strong><br />{review.missing}</p>}
              <p><strong>Feedback</strong><br />{review.feedback}</p>
              <details className="evidence-detail"><summary>Criterion-level feedback</summary>
              {question.criteria.map((criterion, j) => <article className="criterion" key={criterion.id}>
                <strong>{review.criteria[j].score} / 2 · {criterion.description}</strong><p>{review.criteria[j].explanation}</p>
                {review.criteria[j].quote && <blockquote>{review.criteria[j].quote}</blockquote>}
                {result.mode === 'ai' && <small>0 · {criterion.zero} 1 · {criterion.one} 2 · {criterion.two}</small>}
              </article>)}</details>
              <details className="evidence-detail"><summary>{result.mode === 'ai' ? 'Reference answer and source evidence' : 'Reference answer'}</summary>
                <div className="stack"><p><strong>Your answer</strong></p><blockquote>{answers[i]}</blockquote><p><strong>Reference answer</strong><br />{question.reference}</p>
                {result.mode === 'ai' && <><p><strong>Expected reasoning</strong><br />{question.reasoning}</p><p><strong>Source excerpt</strong><br />{question.sourceQuote}</p></>}</div>
              </details>
              {review.misconceptions.length > 0 && <details className="evidence-detail"><summary>Possible misconceptions</summary><ul>{review.misconceptions.map((item, index) => <li key={index}>{item}</li>)}</ul></details>}
              <p><strong>Practice</strong><br />{review.practice}</p></div>
            </details>;
          })}</div>
        </>}
        {result.mode === 'ai' && <p className="muted result-note">Gemini can misread reasoning or miss an alternative solution. Check its judgment against the source, reference answer and rubric while this review is open.</p>}
        <div className="actions result-note"><button className="button" onClick={() => go('dashboard')}>Go to my learning <ArrowRight size={17} /></button><button className="button subtle" onClick={() => go('start')}>Start another</button></div>
      </>}

      {page === 'dashboard' && <>
        {heading('My learning', 'Your practice history', 'Revisit the results saved on this browser.')}
        {problem}
        {history.length === 0 ? <div className="panel empty"><Compass size={36} /><h2>Your first result starts here.</h2><p>Complete an assessment to see your Explain, Challenge and Transfer breakdown.</p><button className="button" onClick={sample}>Try the sample <ArrowRight size={17} /></button></div> :
          <div className="stack"><section className="panel stack"><h2>Recent assessments</h2>
          {history.map(entry => {
            const previous = previousComparable(entry, history);
            const delta = previous ? practiceScore(entry.scores) - practiceScore(previous.scores) : undefined;
            return <button className="history-row" key={entry.id} onClick={() => { setEvaluation(undefined); setNotice(''); setResult(entry); go('results'); }}>
              <span><strong>{entry.mode === 'curated' ? curated(entry.subject).topic : entry.subject}</strong><small>{entry.sample ? 'Sample · ' : ''}{entry.mode === 'ai' ? 'Provisional AI' : 'Curated'} · {new Date(entry.timestamp).toLocaleDateString()}</small>
                <span className="history-dimensions">{dimensions.map((dimension, i) => <span key={dimension}>{dimension} <b>{entry.scores[i]}/4</b></span>)}</span></span>
              <span className="history-score"><strong>{practiceScore(entry.scores)}%</strong>{delta !== undefined && <small>{delta > 0 ? '+' : ''}{delta} pp vs prior</small>}<ArrowRight size={16} aria-hidden="true" /></span>
            </button>;
          })}</section><p className="muted">Comparisons use the previous regular attempt with the same curated topic and rubric version. Repeated practice can reflect familiarity with the questions.</p>
          <div><button className="button subtle" onClick={() => { if (confirm('Clear all Compass assessment history on this device?')) { try { clearHistory(); setHistory([]); } catch { setError('History could not be cleared in this browser.'); } } }}>Clear local history</button></div></div>}
      </>}
    </main>
    <footer><div className="wrap footer-wrap"><span><Compass size={17} /> Compass</span><p>Learn with AI. Think for yourself.</p></div></footer>
  </div>;
}

createRoot(document.getElementById('root')!).render(<App />);


