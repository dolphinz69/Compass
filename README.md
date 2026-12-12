# Compass

**Learn with AI. Think for yourself.**

Compass is a hackathon prototype for university students who want to check what they understand after working with AI. Finishing a polished solution can leave gaps in the underlying reasoning. Compass turns a learner's own material into three questions, then shows which parts of their reasoning were supported and what to practise next.

## Explain, Challenge, Transfer

| Dimension | What the learner does |
| --- | --- |
| **Explain** | Describe the concept and reasoning in their own words. |
| **Challenge** | Identify an error, assumption, limitation or alternative. |
| **Transfer** | Apply the same principle to an unfamiliar scenario. |

## Key features

- **AI-powered assessment across academic disciplines** from a text PDF, TXT file or pasted excerpt. Gemini detects the subject by default. Learners can select a suggested subject or enter their own, with optional difficulty and focus settings. Gemini adapts the three grounded questions and written-response rubrics to the discipline and material.
- **Understanding profile** with an overall score, radar chart, dimension breakdown, confidence comparison, and a recommended practice task. Learners can expand the rubric, references and feedback.
- **Curated offline practice** in programming, mathematics and economics, with guided self-assessment and an automatically graded objective item.
- **Local learning history** with comparable progress for attempts on the same curated topic and rubric version.

## Screenshots

The results screenshot uses synthetic binary-search material.

![Compass homepage and understanding profile preview](docs/screenshots/home.png)

![Compass results from a synthetic live Gemini assessment](docs/screenshots/results.png)

## Technical architecture

| Layer | Implementation |
| --- | --- |
| Browser | React, TypeScript and Vite. PDF.js extracts text in a bundled worker. The browser previews the excerpt and stores bounded completed-attempt summaries in LocalStorage. |
| Server | Vercel-compatible Node functions for availability, generation and evaluation. The official Google Gen AI SDK requests structured output, and Zod and application checks validate both requests and replies. |
| Assessment | The server returns questions plus an authenticated AES-256-GCM token containing the hidden rubric and reference answers. The token expires after two hours. Evaluation checks all answer and criterion IDs against the original assessment. |
| Resources | File, page, excerpt, answer, request and output limits bound each attempt. Requests have a deadline and at most one retry for transient or malformed responses. Quota errors are returned to the learner with a retry hint. |

## Installation and local setup

Use Node.js 22.13 or a supported newer version. In PowerShell, run:

```powershell
npm.cmd ci
npm.cmd run dev
```

Open the localhost URL printed by Vite. Curated practice works without credentials. To enable Gemini, copy `.env.example` to `.env.local` if the file does not already exist, then configure the server variables below.

| Variable | Setting |
| --- | --- |
| `COMPASS_ENABLE_AI` | Use `true` to enable the controlled adult AI demo. Defaults to disabled. |
| `GEMINI_API_KEY` | Set your Google AI Studio key locally or in Vercel's server environment. |
| `GEMINI_MODEL` | Defaults to `gemini-3.5-flash-lite`. Set a different model only after verifying structured generation and evaluation with it. |
| `ASSESSMENT_TOKEN_SECRET` | Set a random 32-byte value encoded as 64 hex characters. Keep it stable during active assessments. |
| `COMPASS_DEMO_ACCESS_TOKEN` | Set a **separate** random 32-byte value encoded as 64 hex characters for a hosted AI demo. Share it only with invited demo participants. Optional in local development. |

Generate each random secret separately with:

```powershell
node -p "require('node:crypto').randomBytes(32).toString('hex')"
```

Restart the dev server after changing environment variables. Keep secrets out of source files, client-prefixed variables, commits and screenshots.

## Testing

```powershell
npm.cmd test
npm.cmd run build
npm.cmd run test:browser
npm.cmd run preview
```

The browser checks load the production assets and exercise local ingestion, curated practice, chart edge cases, response preservation, history and a simulated Gemini flow. They use an installed Chrome or Edge. Set `COMPASS_BROWSER_PATH` if needed. The preview serves the built static app for offline practice. Use the dev server to run the local AI routes.

With Gemini configured, run these checks with synthetic material:

```powershell
npm.cmd run verify:gemini
npm.cmd run test:browser -- --live
npm.cmd run verify:grading
```

The live checks call the model and consume quota. They verify structured output across disciplines, the full browser journey, and how a fixed economics rubric scores correct, partial, incorrect, irrelevant, keyword-only and instruction-like responses. The grading check also repeats two cases to check consistency.

## GitHub and Vercel

- Before the first commit, review the staged files. Keep `.env.local`, deployment metadata, dependencies, and build artifacts excluded. Commit the placeholder `.env.example` and dependency lockfile.
- Use the Vite preset, `dist` output directory, and the included Node functions. A public curated-only demo works with AI disabled. A hosted AI demo fails closed unless a valid independent demo token is configured, and both model endpoints require the bearer credential before accepting an assessment request.
- For a hosted AI demo, configure **Vercel Deployment Protection** where available and apply a **shared WAF rate rule** to both model endpoints. The app's per-IP rate limit is per function instance. Keep the provider's project quota or budget appropriate for the demo and rotate the invite token if it is shared beyond the intended audience. Confirm that unauthenticated generation and evaluation requests are rejected on the deployed URL before distributing it. [Vercel Deployment Protection](https://vercel.com/docs/deployment-protection), [Vercel WAF Rate Limiting](https://vercel.com/docs/vercel-firewall/vercel-waf/rate-limiting)

## Privacy and assessment limitations

Only use public or synthetic material for the adult AI demo. Files are read locally. With consent, generation sends the previewed excerpt to Gemini, and evaluation sends written answers and the generated rubric. Compass does not intentionally log assignment text or answers, or store them in browser history. Local history contains dates, mode, subject, dimension points and confidence. Drafts and the full review are available in the current session and clear on refresh. Learners can clear local history from the dashboard. On Google's free tier, submitted content may be reviewed or used to improve its services. [Gemini API terms](https://ai.google.dev/gemini-api/terms)

A score is a **provisional practice indicator**. AI may misread valid reasoning. Curated self-assessment depends on the learner's judgments. The overall percentage is the rounded total out of 12, with equal dimension weights. The signed confidence gap is prediction minus displayed performance, in percentage points. Scores cannot establish mastery, detect AI use or prove learning improvement across different generated rubrics. Image-only PDFs require a pasted transcription.

## Future development

- Evaluate rubric consistency with a broader set of reviewed responses and subjects.
- Offer alternate Transfer tasks for repeat practice and comparisons.
- Explore opt-in accounts or export for learners who want to carry results across devices.

## AI-assisted development disclosure

AI assistance was used in planning, implementation, interface refinement, testing and documentation. Compass also uses Google Gemini at runtime for optional question generation and provisional written-response evaluation. The curated packs use authored content and local grading.
