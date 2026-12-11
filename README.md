# Bhai: The Agentic Study Orchestrator

**Bhai** is BrainHeaters' agentic study orchestrator built with **Next.js (App Router)**, **strict TypeScript**, **Tailwind CSS**, **Zod**, and **Vercel AI SDK v7 (`ai`)**. It inspects real student telemetry across isolated modules (Study Materials, Quizzes/Labs, Study Planner), delegates to specialist agents (**Pluto**, **Kabir**, **Lilic**, **Uzi**), streams grounded responses via Server-Sent Events, and mutates persisted study plans through clickable Action Cards.

---

## Architecture

```mermaid
flowchart LR
    UI["Client UI (BhaiApp.tsx + 3D Stage)"] -->|POST /api/bhai SSE| API["app/api/bhai/route.ts"]
    UI -->|GET / PATCH / POST /api/student| ST["app/api/student/route.ts"]
    API --> Cache["Short-TTL Cache (60s)"]
    API --> Orch["lib/agent/orchestrator.ts (AI SDK v7 streamText)"]
    Orch --> AITools["lib/agent/ai-tools.ts (Zod I/O)"]
    Orch --> Spec["lib/agent/specialists.ts (Uzi, Kabir, Lilic)"]
    Orch --> LLM["lib/agent/llm.ts (Groq/Gemini/Gateway Timeout + Fallback)"]
    Orch --> Fallback["lib/agent/fallback.ts (Tag-safe Streaming + Grounding Check)"]
    AITools --> Store["lib/agent/store.ts (.data/db.json / tmp)"]
    ST --> Store
```

### Key Directories
- `src/lib/agent/`
  - `schemas.ts` — Zod input/output contracts for all 5 tools, 3 specialists, and API routes.
  - `tools.ts` — `get_student_progress`, `get_weak_topics`, `get_agent_artifacts`, `get_study_plan`, `mutate_study_plan_or_recommend_action`.
  - `specialists.ts` — Specialist handlers (`consultUzi`, `consultKabir`, `consultLilic`).
  - `ai-tools.ts` — AI SDK v7 `tool()` bindings scoped per student.
  - `llm.ts` — Ordered multi-provider/model registry (`Groq`, `Google Gemini`, `OpenRouter`, `OpenAI`, `Vercel AI Gateway`).
  - `fallback.ts` — Grounding audit (`verifyGrounding`), partial-tag-safe streaming (`HtmlTagSafeStreamer`), and deterministic local backup.
  - `cache.ts` — 60-second short-TTL cache keyed by `[studentId, normalizedQuery, dbVersion]`.
  - `store.ts` — Serialized JSON store (`.data/db.json` locally, `/tmp` fallback on serverless).
- `src/app/api/bhai/route.ts` — Streaming SSE endpoint emitting live tool pills, 3D orb focus updates, HTML chunks, Action Cards, and per-turn `TraceData`.
- `src/app/api/student/route.ts` — REST endpoint (`GET`/`PATCH`/`POST`) persisting study-plan mutations, task toggles, quiz scores, XP, and dataset resets.
- `src/components/` — 2-column UI (`BhaiApp.tsx`, `Header.tsx`, `AgentStage3D.tsx`, `ChatPanel.tsx`, `SidePanel.tsx`, `ModalDialog.tsx`).
- `scripts/eval.ts` — Zod I/O contract tests + 8-prompt grounding & cache assertions (`--live` flag runs real LLM assertions).

---

## Tools & Specialist Contracts

| Tool / Specialist | Purpose | Zod Validated |
| --- | --- | --- |
| `get_student_progress(studentId, subject?)` | BH Notes, PYQs, VIVA, QBanks % & remaining count, hours, streak | Input & Output |
| `get_weak_topics(studentId, subject?)` | Aggregates quiz + lab scores per module, sorted weakest-first | Input & Output |
| `get_agent_artifacts(studentId, subject?)` | Fetches Pluto notes, Kabir packs, and Lilic doubts | Input & Output |
| `get_study_plan(studentId, range)` | Fetches overdue & upcoming tasks (`today`, `3days`, `week`) + exam date | Input & Output |
| `mutate_study_plan_or_recommend_action(studentId, action)` | Persists `SCHEDULE_REVISION` tasks or validates Action Card payloads | Input & Output |
| `ask_uzi` / `ask_kabir` / `ask_lilic` | Specialist delegation for ATKT rules, QBank creation, and concept breakdowns | Output |

---

## < 3 Minute Setup

```bash
npm install
cp .env.example .env.local   # Add GROQ_API_KEY (or GEMINI_API_KEY / OPENROUTER_API_KEY), or run grounded-local without keys
npm run dev
```

Open **http://localhost:3000** (or the port printed by Next.js).

### Seeded Personas (1-Click Switcher in Header)
1. **Rohan** (`Sem 5, OS ATKT`) — Exam in 4 days, 42% OS BH Notes read (18 pages left), 30% in Deadlocks, saved Pluto note (*Banker's Algorithm*), Kabir *Deadlocks QBank*, and 1 overdue task.
2. **Priya** (`Sem 3, exam week`) — DS exam in 2 days, 11-day streak, weak in *M4: Graphs* (38%) and *DBMS Normalization* (47%).
3. **Arjun** (`Sem 4, 2 ATKTs`) — Active ATKTs in AOA & Maths IV, 22% in Dynamic Programming.

---

## Verification & Eval Commands

```bash
npx tsc --noEmit     # Strict TypeScript check
npm run lint         # ESLint check
npm run eval         # 8-prompt grounding + Zod contract + cacheHit evals
npm run eval:live    # Optional live Groq/LLM tool-calling eval (reads .env.local)
npm run build        # Production build
```

---

## 2–3 Min Loom Walkthrough Flow
1. **Persona Switch + Multi-Tool Query:** Select **Rohan** and click *"How can I clear my ATKT in Operating Systems?"* — watch live pills (`get_student_progress`, `get_weak_topics`, `get_agent_artifacts`, `get_study_plan`, `ask_uzi`) and grounded citation of `42%`, `18 pages left`, `30%`, *Banker's Algorithm*, and *Deadlocks QBank*.
2. **Action Card Persistence:** Click **+ Add 3-Day OS ATKT Recovery Plan** -> side panel `"My plan"` updates immediately and survives a full page refresh.
3. **Cache Hit & Specialist Handoff:** Switch to **Priya** and run `"Where am I weak right now and what should I fix first?"` twice to observe `cacheHit: true`; ask **Arjun** to generate a new QBank via **Kabir**.
4. **Simulated Fallback & Trace Drawer:** Toggle *"Primary model fail karo (fallback test)"*, run a query, and open **Trace** to inspect `fallbackTriggered: true`, `Zod I/O ✓`, `Grounded ✓`, latency, tokens, cost, and tool JSON.
