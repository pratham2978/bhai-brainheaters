import { TOOL_LABELS } from '@/data/seed';
import {
  buildCacheKey,
  getCachedTurn,
  setCachedTurn,
} from '@/lib/agent/cache';
import { synthesizeWithFallback } from '@/lib/agent/llm';
import {
  consultKabir,
  consultLilic,
  consultUzi,
} from '@/lib/agent/specialists';
import { getDbVersion, readDb } from '@/lib/agent/store';
import {
  get_agent_artifacts,
  get_student_progress,
  get_study_plan,
  get_weak_topics,
  mutate_study_plan_or_recommend_action,
} from '@/lib/agent/tools';
import { cloneDeep, routeQuery } from '@/lib/orchestrator';
import type {
  ActionCard,
  PersonaId,
  ToolName,
  ToolOutputs,
  TraceData,
} from '@/types/bhai';

export type BhaiStreamEvent =
  | {
      type: 'pill';
      id: string;
      text: string;
      status: 'run' | 'done' | 'warn';
    }
  | { type: 'orb'; tool: string; state: '' | 'live' | 'used' }
  | { type: 'delta'; chunk: string }
  | { type: 'cards'; cards: ActionCard[] }
  | { type: 'trace'; trace: TraceData }
  | { type: 'db_dirty' }
  | { type: 'done' };

export interface OrchestratorRunResult {
  html: string;
  cards: ActionCard[];
  trace: TraceData;
  dbMutated: boolean;
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function runBhaiOrchestration(params: {
  studentId: PersonaId;
  query: string;
  simulateFallback?: boolean;
  skipToolDelay?: boolean;
  emit?: (ev: BhaiStreamEvent) => void;
}): Promise<OrchestratorRunResult> {
  const {
    studentId,
    query,
    simulateFallback = false,
    skipToolDelay = false,
    emit,
  } = params;

  const t0 = performance.now();
  const db = await readDb();
  const dbVersion = await getDbVersion();
  const profile = db[studentId];
  const route = routeQuery(query, profile);
  const cacheKey = buildCacheKey(studentId, query, dbVersion);
  const cached = !simulateFallback ? getCachedTurn(cacheKey) : null;

  const trace: TraceData = {
    toolsCalled: [],
    totalLatencyMs: 0,
    tokenUsage: { input: 0, output: 0 },
    estimatedCostUsd: 0,
    fallbackTriggered: false,
    cacheHit: false,
    model: 'primary-model (grounded-local)',
  };

  let finalHtml = '';
  let finalCards: ActionCard[] = [];
  let dbMutated = false;

  if (cached) {
    finalHtml = cached.html;
    finalCards = cached.cards;
    trace.cacheHit = true;
    trace.model = 'cache';
    trace.toolsCalled = cloneDeep(cached.tools);
    emit?.({
      type: 'pill',
      id: 'cache',
      text: 'Cache hit, same sawaal same data',
      status: 'done',
    });
  } else {
    const out: ToolOutputs = {};

    for (const name of route.tools) {
      const args: Record<string, string | undefined> =
        name === 'get_study_plan'
          ? { id: studentId, range: '3days' }
          : {
              id: studentId,
              ...(route.subject && name !== 'ask_uzi'
                ? { subject: route.subject }
                : {}),
            };

      const pillId = `tool-${name}`;
      emit?.({
        type: 'pill',
        id: pillId,
        text: TOOL_LABELS[name],
        status: 'run',
      });
      emit?.({ type: 'orb', tool: name, state: 'live' });

      const sTime = performance.now();
      if (!skipToolDelay) {
        await wait(650);
      }

      const result = await executeToolOrSpecialist(
        name,
        studentId,
        route.subject,
      );
      if (result.mutatedDb) dbMutated = true;
      (out as Record<string, unknown>)[name] = result.output;

      emit?.({ type: 'orb', tool: name, state: 'used' });
      emit?.({
        type: 'pill',
        id: pillId,
        text: TOOL_LABELS[name],
        status: 'done',
      });

      trace.toolsCalled.push({
        name,
        args,
        latencyMs: Math.round(performance.now() - sTime),
        output: cloneDeep(result.output),
      });
    }

    if (simulateFallback) {
      emit?.({
        type: 'pill',
        id: 'fallback',
        text: 'Primary model ko call kar raha hai',
        status: 'run',
      });
    }

    const latestProfile = (await readDb())[studentId];
    const synthesis = await synthesizeWithFallback({
      query,
      route,
      toolOutputs: out,
      profile: latestProfile,
      simulateFallback,
      onFallbackTriggered: (notice) => {
        emit?.({
          type: 'pill',
          id: 'fallback',
          text: notice,
          status: 'warn',
        });
      },
    });

    // Validate every recommended card through Zod tool #5
    const validatedCards: ActionCard[] = [];
    for (const card of synthesis.cards) {
      const res = await mutate_study_plan_or_recommend_action({
        studentId,
        mode: 'recommend',
        action: card,
      });
      validatedCards.push(res.card);
    }

    finalHtml = synthesis.html;
    finalCards = validatedCards;
    trace.model = synthesis.model;
    trace.fallbackTriggered = synthesis.fallbackTriggered;
    trace.tokenUsage = synthesis.tokenUsage;
    trace.estimatedCostUsd = synthesis.estimatedCostUsd;
  }

  emit?.({
    type: 'pill',
    id: 'writing',
    text: 'Jawab likh raha hai',
    status: 'done',
  });

  if (dbMutated) {
    emit?.({ type: 'db_dirty' });
  }

  // Stream HTML in word-sized chunks over SSE
  const chunks = finalHtml.split(/(?<=\s|>)/);
  for (const chunk of chunks) {
    if (!chunk) continue;
    emit?.({ type: 'delta', chunk });
    if (!skipToolDelay && chunk.trim()) {
      await wait(12);
    }
  }

  trace.totalLatencyMs = Math.round(performance.now() - t0);

  if (!trace.cacheHit && !simulateFallback) {
    const latestVersion = await getDbVersion();
    setCachedTurn(buildCacheKey(studentId, query, latestVersion), {
      html: finalHtml,
      cards: finalCards,
      tools: trace.toolsCalled,
      at: Date.now(),
    });
  }

  emit?.({ type: 'cards', cards: finalCards });
  emit?.({ type: 'trace', trace });
  emit?.({ type: 'done' });

  return {
    html: finalHtml,
    cards: finalCards,
    trace,
    dbMutated,
  };
}

async function executeToolOrSpecialist(
  name: ToolName,
  studentId: PersonaId,
  subject?: string,
): Promise<{ output: unknown; mutatedDb: boolean }> {
  switch (name) {
    case 'get_student_progress':
      return {
        output: await get_student_progress({ studentId, subject }),
        mutatedDb: false,
      };
    case 'get_weak_topics':
      return {
        output: await get_weak_topics({ studentId, subject }),
        mutatedDb: false,
      };
    case 'get_agent_artifacts':
      return {
        output: await get_agent_artifacts({ studentId, subject }),
        mutatedDb: false,
      };
    case 'get_study_plan':
      return {
        output: await get_study_plan({ studentId, range: '3days' }),
        mutatedDb: false,
      };
    case 'ask_uzi': {
      const uzi = await consultUzi(studentId);
      return {
        output: {
          backlogs: uzi.backlogs,
          note: uzi.note,
          checklist: uzi.checklist,
        },
        mutatedDb: false,
      };
    }
    case 'ask_kabir': {
      const kabir = await consultKabir(studentId, subject, true);
      return {
        output: kabir.pack,
        mutatedDb: kabir.persisted,
      };
    }
    case 'ask_lilic': {
      const lilic = await consultLilic(studentId, subject);
      return {
        output: {
          topic: lilic.topic,
          steps: lilic.steps,
        },
        mutatedDb: false,
      };
    }
  }
}
