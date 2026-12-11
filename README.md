# Bhai: The Agentic Study Orchestrator

**Bhai** is BrainHeaters' agentic study orchestrator built with **Next.js (App Router)**, **strict TypeScript**, **Tailwind CSS**, and **Zod**. It connects isolated student telemetry (study material completion, quiz/lab scores, study planner) with specialist AI agents (**Pluto** for notes, **Kabir** for QBanks/PYQs, **Lilic** for doubts, **Uzi** for university/ATKT rules), streams grounded responses via SSE, and updates persisted student plans through interactive Action Cards.

---

## Architecture

```mermaid
flowchart LR
    UI["Client UI (BhaiApp.tsx + 3D Stage)"] -->|POST /api/bhai SSE| API["app/api/bhai/route.ts"]
    UI -->|GET / PATCH / POST /api/student| ST["app/api/student/route.ts"]
    API --> Cache["Short-TTL Cache (60s)"]
    API --> Orch["lib/agent/orchestrator.ts (AI SDK v7 streamText)"]
    Orch --> Tools["lib/agent/tools.ts (Zod I/O)"]
    Orch --> Spec["lib/agent/specialists.ts (Uzi, Kabir, Lilic)"]
    Orch --> LLM["lib/agent/llm.ts (Groq/Gemini/Gateway Timeout + Fallback)"]
    Tools --> Store["lib/agent/store.ts (.data/db.json / tmp)"]
    ST --> Store
```

### Key Directories
- `src/lib/agent/` — Zod schemas (`schemas.ts`), persistent JSON store (`store.ts`), 5 Zod-validated tools (`tools.ts`), specialist delegation (`specialists.ts`), 60s TTL cache (`cache.ts`), multi-provider LLM target registry (`llm.ts` for Groq, Gemini, OpenRouter, OpenAI, and Vercel AI Gateway), and AI SDK v7 multi-step orchestrator (`orchestrator.ts`).
- `src/app/api/bhai/route.ts` — Streaming SSE endpoint emitting live tool pills, 3D orb focus events, streamed HTML deltas, validated Action Cards, and per-turn `TraceData`.
- `src/app/api/student/route.ts` — REST endpoint (`GET`/`PATCH`/`POST`) persisting study-plan mutations, task completions, quiz scores, XP, and dataset resets in `.data/db.json`.
- `src/components/` — 2-column workspace (`BhaiApp.tsx`, `Header.tsx`, `AgentStage3D.tsx`, `ChatPanel.tsx`, `SidePanel.tsx`, `ModalDialog.tsx`).
- `scripts/eval.ts` — 8-prompt automated eval verifying tool routing, grounding, zero hallucinations, fallback behavior, and cache hits.

---

## < 3 Minute Setup

```bash
npm install
cp .env.example .env.local   # Optional: works out-of-the-box without API keys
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
npx tsc --noEmit   # Strict TypeScript check
npm run lint       # ESLint check
npm run eval       # Runs 8-prompt tool-calling & grounding evaluation
npm run build      # Production build
```
