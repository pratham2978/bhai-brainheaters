import { isStepCount, streamText } from 'ai';
import { TOOL_LABELS } from '@/data/seed';
import { createBhaiAgentTools } from '@/lib/agent/ai-tools';
import {
  buildCacheKey,
  getCachedTurn,
  setCachedTurn,
} from '@/lib/agent/cache';
import {
  type BhaiStreamEvent,
  buildSystemInstructions,
  deriveCardsFromOutputs,
  extractSpecialistsConsulted,
  HtmlTagSafeStreamer,
  normalizeToCleanHtml,
  type OrchestratorRunResult,
  runGroundedDeterministicPipeline,
  verifyGrounding,
} from '@/lib/agent/fallback';
import { estimateCostUsd, getLlmTargets, type LlmTarget } from '@/lib/agent/llm';
import { getDbVersion, readDb } from '@/lib/agent/store';
import { cloneDeep } from '@/lib/orchestrator';
import type {
  ActionCard,
  PersonaId,
  StudentProfile,
  ToolCallTrace,
  ToolName,
  ToolOutputs,
  TraceData,
} from '@/types/bhai';

export type { BhaiStreamEvent, OrchestratorRunResult };

export interface ChatHistoryMessage {
  role: 'user' | 'assistant';
  content: string;
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

function isRepeatTelemetryQuery(
  query: string,
  historyLength: number,
): boolean {
  if (historyLength === 0) return true;
  const wordCount = query.trim().split(/\s+/).length;
  return (
    wordCount > 5 ||
    /weak|plan|atkt|notes|kabir|pluto|study|how much|eligible|clear/i.test(
      query,
    )
  );
}

async function streamCachedReply(params: {
  cached: NonNullable<ReturnType<typeof getCachedTurn>>;
  t0: number;
  skipToolDelay: boolean;
  emit?: (ev: BhaiStreamEvent) => void;
}): Promise<OrchestratorRunResult> {
  const { cached, t0, skipToolDelay, emit } = params;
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

  const streamer = new HtmlTagSafeStreamer();
  const chunks = cached.html.split(/(?<=\s|>)/);
  for (const chunk of chunks) {
    if (!chunk) continue;
    const safeChunk = streamer.push(chunk);
    if (safeChunk) emit?.({ type: 'delta', chunk: safeChunk });
    if (!skipToolDelay && chunk.trim()) await wait(10);
  }
  const rest = streamer.flush();
  if (rest) emit?.({ type: 'delta', chunk: rest });

  const grounding = verifyGrounding(cached.html, cached.tools);
  const trace: TraceData = {
    toolsCalled: cloneDeep(cached.tools),
    totalLatencyMs: Math.round(performance.now() - t0),
    tokenUsage: { input: 0, output: 0 },
    estimatedCostUsd: 0,
    fallbackTriggered: false,
    cacheHit: true,
    model: 'cache',
    specialistsConsulted: extractSpecialistsConsulted(cached.tools),
    zodValidated: true,
    groundingVerified: grounding.groundingVerified,
    ungroundedNumbers: grounding.ungroundedNumbers,
  };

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

async function runSingleLlmTarget(params: {
  target: LlmTarget;
  studentId: PersonaId;
  profile: StudentProfile;
  query: string;
  history: ChatHistoryMessage[];
  timeoutMs: number;
  emit?: (ev: BhaiStreamEvent) => void;
}): Promise<{
  html: string;
  cards: ActionCard[];
  toolsCalled: ToolCallTrace[];
  inputTokens: number;
  outputTokens: number;
  dbMutated: boolean;
}> {
  const { target, studentId, profile, query, history, timeoutMs, emit } =
    params;
  const toolsCalled: ToolCallTrace[] = [];
  const collectedOutputs: ToolOutputs = {};
  const recommendedCards: ActionCard[] = [];
  let dbMutated = false;

  const recordTool = async <T>(
    name: ToolName,
    args: Record<string, string | undefined>,
    fn: () => Promise<T>,
  ): Promise<T> => {
    const pillId = `tool-${name}-${toolsCalled.length}`;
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
    toolsCalled.push({
      name,
      args,
      latencyMs: Math.round(performance.now() - start),
      output: cloneDeep(res),
    });
    return res;
  };

  const agentTools = createBhaiAgentTools({
    studentId,
    recordTool,
    collectedOutputs,
    recommendedCards,
    onDbMutated: () => {
      dbMutated = true;
    },
  });

  const messages = [
    ...history.map((h) => ({ role: h.role, content: h.content })),
    { role: 'user' as const, content: query },
  ];

  const groqOptions = target.label.startsWith('groq:')
    ? { groq: { reasoningEffort: 'low' as const } }
    : undefined;

  const result = streamText({
    model: target.model,
    instructions: buildSystemInstructions(profile),
    messages,
    tools: agentTools,
    stopWhen: isStepCount(10),
    providerOptions: groqOptions,
    abortSignal: AbortSignal.timeout(timeoutMs),
  });

  const streamer = new HtmlTagSafeStreamer();
  let writingPillSent = false;
  let streamedText = '';
  let inputTokens = 0;
  let outputTokens = 0;

  const emitTextDelta = (delta: string) => {
    if (!writingPillSent) {
      writingPillSent = true;
      emit?.({
        type: 'pill',
        id: 'writing',
        text: 'Jawab likh raha hai',
        status: 'done',
      });
    }
    streamedText += delta;
    const safeChunk = streamer.push(delta);
    if (safeChunk) emit?.({ type: 'delta', chunk: safeChunk });
  };

  for await (const part of result.stream) {
    if (part.type === 'text-delta') {
      emitTextDelta(part.text);
    } else if (part.type === 'finish') {
      inputTokens += part.totalUsage.inputTokens ?? 0;
      outputTokens += part.totalUsage.outputTokens ?? 0;
    } else if (part.type === 'error') {
      throw part.error instanceof Error
        ? part.error
        : new Error(String(part.error));
    }
  }

  // If the model spent all steps calling tools without emitting text, synthesize one final text pass
  if (!streamedText.trim() && toolsCalled.length > 0) {
    const synth = streamText({
      model: target.model,
      instructions: buildSystemInstructions(profile),
      prompt: `Student question: "${query}"\n\nVerified tool outputs:\n${JSON.stringify(collectedOutputs)}\n\nWrite the final grounded Hinglish HTML answer citing only numbers and items from these tool outputs.`,
      providerOptions: groqOptions,
      abortSignal: AbortSignal.timeout(timeoutMs),
    });
    for await (const part of synth.stream) {
      if (part.type === 'text-delta') {
        emitTextDelta(part.text);
      } else if (part.type === 'finish') {
        inputTokens += part.totalUsage.inputTokens ?? 0;
        outputTokens += part.totalUsage.outputTokens ?? 0;
      }
    }
  }

  const trailing = streamer.flush();
  if (trailing) emit?.({ type: 'delta', chunk: trailing });

  if (!streamedText.trim()) {
    throw new Error(`Empty response from ${target.label}`);
  }

  const latestProfile = (await readDb())[studentId];
  const cards =
    recommendedCards.length > 0
      ? recommendedCards
      : deriveCardsFromOutputs(latestProfile, collectedOutputs);

  return {
    html: normalizeToCleanHtml(streamedText),
    cards,
    toolsCalled,
    inputTokens,
    outputTokens,
    dbMutated,
  };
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

  const cacheable = !simulateFallback && isRepeatTelemetryQuery(query, history.length);
  const cacheKey = buildCacheKey(studentId, query, dbVersion);
  const cached = cacheable ? getCachedTurn(cacheKey) : null;

  if (cached) {
    return streamCachedReply({ cached, t0, skipToolDelay, emit });
  }

  const targets = skipExternalLlm ? [] : getLlmTargets();
  const timeoutMs = Math.max(15000, Number(process.env.LLM_TIMEOUT_MS || 15000));
  let fallbackTriggered = false;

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
      fallbackTriggered = true;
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
      let emittedFallbackBanner = false;
      const emitWithFallbackBanner: typeof emit = emit
        ? (ev) => {
            if (fallbackTriggered && !emittedFallbackBanner && ev.type === 'delta') {
              emittedFallbackBanner = true;
              emit({
                type: 'delta',
                chunk: `<p><small><span class="badge" style="background:var(--rani)">Fallback</span> Primary model unavailable/timed out — answered via <b>${target.label}</b>.</small></p>`,
              });
            }
            emit(ev);
          }
        : undefined;

      try {
        const res = await runSingleLlmTarget({
          target,
          studentId,
          profile,
          query,
          history,
          timeoutMs,
          emit: emitWithFallbackBanner,
        });

        const fallbackPrefix = fallbackTriggered
          ? `<p><small><span class="badge" style="background:var(--rani)">Fallback</span> Primary model unavailable/timed out — answered via <b>${target.label}</b>.</small></p>`
          : '';
        const finalHtml = fallbackPrefix + res.html;
        const grounding = verifyGrounding(finalHtml, res.toolsCalled);
        const trace: TraceData = {
          toolsCalled: res.toolsCalled,
          totalLatencyMs: Math.round(performance.now() - t0),
          tokenUsage: {
            input: res.inputTokens,
            output: res.outputTokens,
          },
          estimatedCostUsd: estimateCostUsd(
            res.inputTokens,
            res.outputTokens,
            target.inputCostPerMillion,
            target.outputCostPerMillion,
          ),
          fallbackTriggered,
          cacheHit: false,
          model: target.label,
          specialistsConsulted: extractSpecialistsConsulted(res.toolsCalled),
          zodValidated: true,
          groundingVerified: grounding.groundingVerified,
          ungroundedNumbers: grounding.ungroundedNumbers,
        };

        if (res.dbMutated) emit?.({ type: 'db_dirty' });

        if (cacheable) {
          const latestVersion = await getDbVersion();
          setCachedTurn(buildCacheKey(studentId, query, latestVersion), {
            html: finalHtml,
            cards: res.cards,
            tools: res.toolsCalled,
            at: Date.now(),
          });
        }

        emit?.({ type: 'cards', cards: res.cards });
        emit?.({ type: 'trace', trace });
        emit?.({ type: 'done' });
        return {
          html: finalHtml,
          cards: res.cards,
          trace,
          dbMutated: res.dbMutated,
        };
      } catch (err) {
        fallbackTriggered = true;
        const msg = err instanceof Error ? err.message : 'provider error';
        console.warn(`[Bhai] ${target.label} failed: ${msg}`);
        emit?.({
          type: 'pill',
          id: `fallback-${idx}`,
          text: `${target.label} unavailable, switching to fallback`,
          status: 'warn',
        });
      }
    }
  }

  return runGroundedDeterministicPipeline({
    studentId,
    query,
    simulateFallback,
    skipToolDelay,
    fallbackAlreadyTriggered: fallbackTriggered,
    t0,
    emit,
  });
}
