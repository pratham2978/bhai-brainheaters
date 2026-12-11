import { isStepCount, streamText, tool } from 'ai';
import { z } from 'zod';
import { TOOL_LABELS } from '@/data/seed';
import {
  buildCacheKey,
  getCachedTurn,
  setCachedTurn,
} from '@/lib/agent/cache';
import { estimateCostUsd, getLlmTargets } from '@/lib/agent/llm';
import {
  ActionCardSchema,
  StudyRangeSchema,
} from '@/lib/agent/schemas';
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
import {
  cloneDeep,
  composeAnswer,
  routeQuery,
} from '@/lib/orchestrator';
import type {
  ActionCard,
  AgentArtifactsOutput,
  KabirPack,
  PersonaId,
  StudentProfile,
  ToolCallTrace,
  ToolName,
  ToolOutputs,
  TraceData,
  WeakTopicsOutput,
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

export interface ChatHistoryMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface OrchestratorRunResult {
  html: string;
  cards: ActionCard[];
  trace: TraceData;
  dbMutated: boolean;
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

function buildSystemInstructions(profile: StudentProfile): string {
  const subjectsSummary = profile.subs
    .map((s) => `${s.code} (${s.name})`)
    .join(', ');
  return [
    `You are Bhai, BrainHeaters' energetic Hinglish study orchestrator helping ${profile.name} (${profile.tag}).`,
    `Student exam: ${profile.exam.sub} in ${profile.exam.days} days. Active ATKTs: ${profile.atkt.length ? profile.atkt.join(', ') : 'none'}. Subjects: ${subjectsSummary}.`,
    'RULES:',
    '1. ALWAYS call the relevant tools in parallel BEFORE answering. Specifically:',
    '   - For ATKT clearing, study plan, or "what should I study" queries: call ALL of get_student_progress, get_weak_topics, get_agent_artifacts, and get_study_plan (plus ask_uzi when ATKT/backlog/eligibility is mentioned).',
    '   - For "how much should I study" queries: call get_student_progress and get_study_plan.',
    '   - For "where am I weak" queries: call get_weak_topics, get_student_progress, and get_study_plan.',
    '   - For notes/packs lookup: call get_agent_artifacts.',
    '   - For generating a new QBank/IMP pack: call get_weak_topics, get_agent_artifacts, and ask_kabir.',
    '   - For concept doubts/explanations: call get_weak_topics, get_agent_artifacts, and ask_lilic.',
    '   - For university/eligibility rules: call get_student_progress and ask_uzi.',
    '2. STRICT GROUNDING: Never guess or invent scores, percentages, page counts, Pluto notes, Kabir packs, or tasks not returned by a tool. Always cite exact numbers (% done, pages/papers left, module quiz/lab %) and existing Pluto/Kabir work.',
    '3. After receiving tool results, IMMEDIATELY write your final grounded answer (clickable Action Cards are automatically surfaced from your tool calls; only call mutate_study_plan_or_recommend_action if explicitly persisting a plan).',
    '4. LANGUAGE & FORMAT: Always write in friendly, concise Hinglish using LATIN SCRIPT (Roman Hindi + English, NEVER Devanagari script). Format strictly as clean HTML fragments using ONLY <h3>, <p>, <ul>, <ol>, <li>, <b>, <small>, and <span class="badge"> tags. No markdown (** or ## or ```), no <html>/<body> wrappers, and NEVER output <div class="action-card"> or raw JSON in HTML.',
    '5. Cite the exact numbers, percentages, remaining pages, module names, and saved Pluto/Kabir titles returned by your tools.',
  ].join('\n');
}

function deriveCardsFromOutputs(
  profile: StudentProfile,
  outputs: ToolOutputs,
): ActionCard[] {
  const cards: ActionCard[] = [];
  const weak = outputs.get_weak_topics?.weakest ?? [];
  const art = outputs.get_agent_artifacts;
  const subCode = weak[0]?.subject ?? profile.exam.sub;

  if (weak.length > 0 || outputs.get_student_progress || outputs.get_study_plan) {
    const days = profile.exam.sub === subCode ? Math.min(3, profile.exam.days) : 3;
    cards.push({
      type: 'SCHEDULE_REVISION',
      label: `➕ Add ${days}-Day ${subCode} ${profile.atkt.includes(subCode) ? 'ATKT Recovery' : 'Revision'} Plan`,
      sub: subCode,
    });
  }

  art?.pluto.forEach((n) =>
    cards.push({
      type: 'OPEN_PLUTO_NOTE',
      label: `📝 Open Pluto note: ${n.title}`,
      title: n.title,
    }),
  );

  art?.kabir.forEach((k) =>
    cards.push({
      type: 'OPEN_KABIR_PACK',
      label: `📦 Open Kabir pack: ${k.title}`,
      title: k.title,
    }),
  );

  if (outputs.ask_kabir) {
    cards.push({
      type: 'OPEN_KABIR_PACK',
      label: `📦 Open ${outputs.ask_kabir.title}`,
      title: outputs.ask_kabir.title,
    });
  }

  if (weak[0]) {
    cards.push({
      type: 'START_QUIZ',
      label: `🎯 Start ${weak[0].module.split(':')[0]} practice quiz`,
      sub: weak[0].subject,
      module: weak[0].module,
    });
  }

  if (outputs.ask_uzi) {
    cards.push({
      type: 'ASK_UZI_RULE',
      label: '⚖️ Ask Uzi about eligibility',
    });
  }

  return cards;
}

function normalizeToCleanHtml(raw: string): string {
  const cleaned = raw
    .replace(/^```(?:html)?\s*/i, '')
    .replace(/```\s*$/i, '')
    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, '')
    .replace(/<div\b[^>]*class=["'][^"']*action-card[^"']*["'][^>]*>[\s\S]*?<\/div>/gi, '')
    .trim();

  if (/<(p|h3|ul|ol|li)\b/i.test(cleaned)) {
    return cleaned;
  }

  return cleaned
    .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
    .split(/\n{2,}/)
    .map((para) => `<p>${para.replace(/\n/g, '<br>')}</p>`)
    .join('');
}

export async function runBhaiOrchestration(params: {
  studentId: PersonaId;
  query: string;
  history?: ChatHistoryMessage[];
  simulateFallback?: boolean;
  skipToolDelay?: boolean;
  skipExternalLlm?: boolean;
  emit?: (ev: BhaiStreamEvent) => void;
}): Promise<OrchestratorRunResult> {
  const {
    studentId,
    query,
    history = [],
    simulateFallback = false,
    skipToolDelay = false,
    skipExternalLlm = false,
    emit,
  } = params;

  const t0 = performance.now();
  const db = await readDb();
  const dbVersion = await getDbVersion();
  const profile = db[studentId];

  // Short-TTL cache for repeat telemetry/FAQ queries (bypass for fallback test or short context-dependent follow-ups)
  const isContextFollowUp =
    history.length > 0 &&
    query.trim().split(/\s+/).length <= 5 &&
    !/weak|plan|atkt|notes|kabir|pluto|study|how much|eligible|clear/i.test(query);
  const cacheKey = buildCacheKey(studentId, query, dbVersion);
  const cached =
    !simulateFallback && !isContextFollowUp ? getCachedTurn(cacheKey) : null;

  const trace: TraceData = {
    toolsCalled: [],
    totalLatencyMs: 0,
    tokenUsage: { input: 0, output: 0 },
    estimatedCostUsd: 0,
    fallbackTriggered: false,
    cacheHit: false,
    model: 'grounded-local-fallback',
  };

  if (cached) {
    emit?.({
      type: 'pill',
      id: 'cache',
      text: 'Cache hit, same sawaal same data',
      status: 'done',
    });
    emit?.({
      type: 'pill',
      id: 'writing',
      text: 'Jawab likh raha hai',
      status: 'done',
    });
    const chunks = cached.html.split(/(?<=\s|>)/);
    for (const chunk of chunks) {
      if (!chunk) continue;
      emit?.({ type: 'delta', chunk });
      if (!skipToolDelay && chunk.trim()) await wait(10);
    }
    trace.cacheHit = true;
    trace.model = 'cache';
    trace.toolsCalled = cloneDeep(cached.tools);
    trace.totalLatencyMs = Math.round(performance.now() - t0);
    emit?.({ type: 'cards', cards: cached.cards });
    emit?.({ type: 'trace', trace });
    emit?.({ type: 'done' });
    return {
      html: cached.html,
      cards: cached.cards,
      trace,
      dbMutated: false,
    };
  }

  const targets = skipExternalLlm ? [] : getLlmTargets();
  const timeoutMs = Math.max(15000, Number(process.env.LLM_TIMEOUT_MS || 15000));

  if (targets.length > 0) {
    let startIndex = 0;
    if (simulateFallback) {
      emit?.({
        type: 'pill',
        id: 'fallback',
        text: 'Primary model ko call kar raha hai',
        status: 'run',
      });
      await wait(1500);
      trace.fallbackTriggered = true;
      emit?.({
        type: 'pill',
        id: 'fallback',
        text: 'Primary timeout (1.5 s), fallback model chalu',
        status: 'warn',
      });
      if (targets.length > 1) startIndex = 1;
    }

    for (let idx = startIndex; idx < targets.length; idx++) {
      const target = targets[idx]!;
      const stepTools: ToolCallTrace[] = [];
      const collectedOutputs: ToolOutputs = {};
      const recommendedCards: ActionCard[] = [];
      let dbMutated = false;
      let streamedText = '';

      const recordTool = async <T>(
        name: ToolName,
        args: Record<string, string | undefined>,
        fn: () => Promise<T>,
      ): Promise<T> => {
        const pillId = `tool-${name}-${stepTools.length}`;
        emit?.({
          type: 'pill',
          id: pillId,
          text: TOOL_LABELS[name],
          status: 'run',
        });
        emit?.({ type: 'orb', tool: name, state: 'live' });
        const start = performance.now();
        const res = await fn();
        emit?.({ type: 'orb', tool: name, state: 'used' });
        emit?.({
          type: 'pill',
          id: pillId,
          text: TOOL_LABELS[name],
          status: 'done',
        });
        stepTools.push({
          name,
          args,
          latencyMs: Math.round(performance.now() - start),
          output: cloneDeep(res),
        });
        return res;
      };

      const agentTools = {
        get_student_progress: tool({
          description:
            'Get study material completion (% done, remaining pages/papers/questions), study hours vs target, and streak for the student.',
          inputSchema: z.object({
            subject: z
              .string()
              .nullish()
              .describe('Optional subject code (e.g. OS, CN, TCS, DS, DBMS, AOA, M4). Omit or pass null for all subjects.'),
          }),
          execute: async ({ subject }) => {
            const sub = subject ?? undefined;
            const out = await recordTool(
              'get_student_progress',
              { id: studentId, subject: sub },
              () => get_student_progress({ studentId, subject: sub }),
            );
            collectedOutputs.get_student_progress = out;
            return out;
          },
        }),

        get_weak_topics: tool({
          description:
            'Aggregate quiz and lab scores by subject and module to identify weakest modules.',
          inputSchema: z.object({
            subject: z.string().nullish().describe('Optional subject code. Omit or pass null for all subjects.'),
          }),
          execute: async ({ subject }) => {
            const sub = subject ?? undefined;
            const out = await recordTool(
              'get_weak_topics',
              { id: studentId, subject: sub },
              () => get_weak_topics({ studentId, subject: sub }),
            );
            collectedOutputs.get_weak_topics = out as WeakTopicsOutput;
            return out;
          },
        }),

        get_agent_artifacts: tool({
          description:
            'Fetch saved Pluto notes, Kabir QBank/PYQ/Formula packs, and recent Lilic doubts created by the student.',
          inputSchema: z.object({
            subject: z.string().nullish().describe('Optional subject code. Omit or pass null for all subjects.'),
          }),
          execute: async ({ subject }) => {
            const sub = subject ?? undefined;
            const out = await recordTool(
              'get_agent_artifacts',
              { id: studentId, subject: sub },
              () => get_agent_artifacts({ studentId, subject: sub }),
            );
            collectedOutputs.get_agent_artifacts = out as AgentArtifactsOutput;
            return out;
          },
        }),

        get_study_plan: tool({
          description:
            'Fetch overdue tasks, upcoming tasks, and exam countdown for today, 3days, or week.',
          inputSchema: z.object({
            range: StudyRangeSchema.default('3days'),
          }),
          execute: async ({ range }) => {
            const out = await recordTool(
              'get_study_plan',
              { id: studentId, range },
              () => get_study_plan({ studentId, range }),
            );
            collectedOutputs.get_study_plan = out;
            return out;
          },
        }),

        mutate_study_plan_or_recommend_action: tool({
          description:
            'Recommend a clickable UI Action Card (mode="recommend") or persist a revision plan (mode="persist") grounded in student data.',
          inputSchema: z.object({
            mode: z.enum(['recommend', 'persist']).default('recommend'),
            action: ActionCardSchema,
          }),
          execute: async ({ mode, action }) => {
            const res = await mutate_study_plan_or_recommend_action({
              studentId,
              mode,
              action,
            });
            if (res.persisted) dbMutated = true;
            if (!recommendedCards.some((c) => c.label === res.card.label)) {
              recommendedCards.push(res.card);
            }
            return res;
          },
        }),

        ask_uzi: tool({
          description:
            'Delegate to specialist Uzi for university ATKT rules, passing heads, exam form, and grace-mark guidance.',
          inputSchema: z.object({
            question: z.string().describe('The ATKT or university-rule question'),
          }),
          execute: async ({ question }) => {
            const out = await recordTool(
              'ask_uzi',
              { id: studentId, question },
              async () => {
                const u = await consultUzi(studentId);
                return {
                  backlogs: u.backlogs,
                  note: u.note,
                  checklist: u.checklist,
                };
              },
            );
            collectedOutputs.ask_uzi = out;
            return out;
          },
        }),

        ask_kabir: tool({
          description:
            'Delegate to specialist Kabir to generate and save a new QBank / IMP pack for the weakest module of a subject.',
          inputSchema: z.object({
            subject: z.string().nullish().describe('Optional subject code to generate pack for'),
          }),
          execute: async ({ subject }) => {
            const sub = subject ?? undefined;
            const out = await recordTool(
              'ask_kabir',
              { id: studentId, subject: sub },
              async () => {
                const k = await consultKabir(studentId, sub, true);
                if (k.persisted) dbMutated = true;
                return k.pack;
              },
            );
            collectedOutputs.ask_kabir = out as KabirPack;
            return out;
          },
        }),

        ask_lilic: tool({
          description:
            'Delegate to specialist Lilic for a 3-step concept breakdown on the student’s weakest module.',
          inputSchema: z.object({
            subject: z.string().nullish().describe('Optional subject code for concept help'),
          }),
          execute: async ({ subject }) => {
            const sub = subject ?? undefined;
            const out = await recordTool(
              'ask_lilic',
              { id: studentId, subject: sub },
              async () => {
                const l = await consultLilic(studentId, sub);
                return { topic: l.topic, steps: l.steps };
              },
            );
            collectedOutputs.ask_lilic = out;
            return out;
          },
        }),
      };

      try {
        const messages = [
          ...history.map((h) => ({
            role: h.role,
            content: h.content,
          })),
          { role: 'user' as const, content: query },
        ];

        const result = streamText({
          model: target.model,
          instructions: buildSystemInstructions(profile),
          messages,
          tools: agentTools,
          stopWhen: isStepCount(10),
          providerOptions: target.label.startsWith('groq:')
            ? { groq: { reasoningEffort: 'low' } }
            : undefined,
          abortSignal: AbortSignal.timeout(timeoutMs),
        });

        let writingPillSent = false;
        let inputTokens = 0;
        let outputTokens = 0;
        let streamError: unknown = null;

        for await (const part of result.stream) {
          if (part.type === 'text-delta') {
            if (!writingPillSent) {
              writingPillSent = true;
              emit?.({
                type: 'pill',
                id: 'writing',
                text: 'Jawab likh raha hai',
                status: 'done',
              });
            }
            streamedText += part.text;
            emit?.({ type: 'delta', chunk: part.text });
          } else if (part.type === 'finish') {
            inputTokens += part.totalUsage.inputTokens ?? 0;
            outputTokens += part.totalUsage.outputTokens ?? 0;
          } else if (part.type === 'error') {
            streamError = part.error;
          }
        }

        if (streamError) {
          throw streamError instanceof Error
            ? streamError
            : new Error(String(streamError));
        }

        if (!streamedText.trim() && stepTools.length > 0) {
          const synth = streamText({
            model: target.model,
            instructions: buildSystemInstructions(profile),
            prompt: `Student question: "${query}"\n\nVerified tool outputs:\n${JSON.stringify(collectedOutputs)}\n\nWrite the final grounded Hinglish HTML answer citing only numbers and items from these tool outputs.`,
            providerOptions: target.label.startsWith('groq:')
              ? { groq: { reasoningEffort: 'low' } }
              : undefined,
            abortSignal: AbortSignal.timeout(timeoutMs),
          });
          for await (const part of synth.stream) {
            if (part.type === 'text-delta') {
              if (!writingPillSent) {
                writingPillSent = true;
                emit?.({
                  type: 'pill',
                  id: 'writing',
                  text: 'Jawab likh raha hai',
                  status: 'done',
                });
              }
              streamedText += part.text;
              emit?.({ type: 'delta', chunk: part.text });
            } else if (part.type === 'finish') {
              inputTokens += part.totalUsage.inputTokens ?? 0;
              outputTokens += part.totalUsage.outputTokens ?? 0;
            }
          }
        }

        if (!streamedText.trim()) {
          throw new Error(`Empty response from ${target.label}`);
        }

        const finalHtml = normalizeToCleanHtml(streamedText);
        const latestProfile = (await readDb())[studentId];
        const finalCards =
          recommendedCards.length > 0
            ? recommendedCards
            : deriveCardsFromOutputs(latestProfile, collectedOutputs);

        trace.model = target.label;
        trace.toolsCalled = stepTools;
        trace.tokenUsage = { input: inputTokens, output: outputTokens };
        trace.estimatedCostUsd = estimateCostUsd(
          inputTokens,
          outputTokens,
          target.inputCostPerMillion,
          target.outputCostPerMillion,
        );
        trace.totalLatencyMs = Math.round(performance.now() - t0);

        if (dbMutated) {
          emit?.({ type: 'db_dirty' });
        }

        if (!trace.cacheHit && !simulateFallback && !isContextFollowUp) {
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
      } catch (err) {
        trace.fallbackTriggered = true;
        const msg = err instanceof Error ? err.message : 'provider error';
        const shortMsg = msg.length > 90 ? `${msg.slice(0, 87)}...` : msg;
        emit?.({
          type: 'pill',
          id: `fallback-${idx}`,
          text: `${target.label} failed (${shortMsg}), trying next fallback`,
          status: 'warn',
        });
      }
    }
  }

  // Grounded deterministic fallback (used in offline evals or when all external LLM providers are unconfigured/unavailable)
  return runGroundedDeterministicPipeline({
    studentId,
    query,
    simulateFallback,
    skipToolDelay,
    fallbackAlreadyTriggered: trace.fallbackTriggered,
    t0,
    emit,
  });
}

async function runGroundedDeterministicPipeline(params: {
  studentId: PersonaId;
  query: string;
  simulateFallback: boolean;
  skipToolDelay: boolean;
  fallbackAlreadyTriggered: boolean;
  t0: number;
  emit?: (ev: BhaiStreamEvent) => void;
}): Promise<OrchestratorRunResult> {
  const {
    studentId,
    query,
    simulateFallback,
    skipToolDelay,
    fallbackAlreadyTriggered,
    t0,
    emit,
  } = params;

  const db = await readDb();
  const profile = db[studentId];
  const route = routeQuery(query, profile);
  const out: ToolOutputs = {};
  const toolsCalled: ToolCallTrace[] = [];
  let dbMutated = false;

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
    if (!skipToolDelay) await wait(550);

    const res = await executeDeterministicTool(name, studentId, route.subject);
    if (res.mutatedDb) dbMutated = true;
    (out as Record<string, unknown>)[name] = res.output;

    emit?.({ type: 'orb', tool: name, state: 'used' });
    emit?.({
      type: 'pill',
      id: pillId,
      text: TOOL_LABELS[name],
      status: 'done',
    });

    toolsCalled.push({
      name,
      args,
      latencyMs: Math.round(performance.now() - sTime),
      output: cloneDeep(res.output),
    });
  }

  let fallbackTriggered = fallbackAlreadyTriggered;
  if (simulateFallback && !fallbackAlreadyTriggered) {
    emit?.({
      type: 'pill',
      id: 'fallback',
      text: 'Primary model ko call kar raha hai',
      status: 'run',
    });
    if (!skipToolDelay) await wait(1500);
    emit?.({
      type: 'pill',
      id: 'fallback',
      text: 'Primary timeout (1.5 s), fallback model chalu',
      status: 'warn',
    });
    fallbackTriggered = true;
  }

  const latestProfile = (await readDb())[studentId];
  const composed = composeAnswer(route, out, latestProfile);

  const validatedCards: ActionCard[] = [];
  for (const card of composed.cards) {
    const res = await mutate_study_plan_or_recommend_action({
      studentId,
      mode: 'recommend',
      action: card,
    });
    validatedCards.push(res.card);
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

  const chunks = composed.html.split(/(?<=\s|>)/);
  for (const chunk of chunks) {
    if (!chunk) continue;
    emit?.({ type: 'delta', chunk });
    if (!skipToolDelay && chunk.trim()) await wait(12);
  }

  const inputTokens = Math.ceil(
    (query.length + JSON.stringify(out).length) / 4,
  );
  const outputTokens = Math.ceil(composed.html.length / 4);

  const trace: TraceData = {
    toolsCalled,
    totalLatencyMs: Math.round(performance.now() - t0),
    tokenUsage: { input: inputTokens, output: outputTokens },
    estimatedCostUsd: estimateCostUsd(inputTokens, outputTokens),
    fallbackTriggered,
    cacheHit: false,
    model: fallbackTriggered
      ? 'fallback-model (grounded-local)'
      : 'primary-model (grounded-local)',
  };

  if (!simulateFallback) {
    const latestVersion = await getDbVersion();
    setCachedTurn(buildCacheKey(studentId, query, latestVersion), {
      html: composed.html,
      cards: validatedCards,
      tools: toolsCalled,
      at: Date.now(),
    });
  }

  emit?.({ type: 'cards', cards: validatedCards });
  emit?.({ type: 'trace', trace });
  emit?.({ type: 'done' });

  return {
    html: composed.html,
    cards: validatedCards,
    trace,
    dbMutated,
  };
}

async function executeDeterministicTool(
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
