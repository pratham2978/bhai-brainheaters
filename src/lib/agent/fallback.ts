import { TOOL_LABELS } from '@/data/seed';
import { buildCacheKey, setCachedTurn } from '@/lib/agent/cache';
import { estimateCostUsd } from '@/lib/agent/llm';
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
import { cloneDeep, composeAnswer, routeQuery } from '@/lib/orchestrator';
import type {
  ActionCard,
  PersonaId,
  StudentProfile,
  ToolCallTrace,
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

export function buildSystemInstructions(profile: StudentProfile): string {
  const subjectsSummary = profile.subs
    .map((s) => `${s.code} (${s.name})`)
    .join(', ');
  return [
    `You are Bhai, BrainHeaters' energetic Hinglish study orchestrator helping ${profile.name} (${profile.tag}).`,
    `Student exam: ${profile.exam.sub} in ${profile.exam.days} days. Active ATKTs: ${profile.atkt.length ? profile.atkt.join(', ') : 'none'}. Subjects: ${subjectsSummary}.`,
    'RULES:',
    '0. EXACT TOOL NAMES ONLY: You may ONLY call these exact 8 tool names: get_student_progress, get_weak_topics, get_agent_artifacts, get_study_plan, mutate_study_plan_or_recommend_action, ask_uzi, ask_kabir, ask_lilic. Never invent any other tool name.',
    '1. ALWAYS call ALL required tools in parallel BEFORE answering. Specifically:',
    '   - For ATKT clearing, study plan, or "what should I study" queries: you MUST call ALL of get_student_progress, get_weak_topics, get_agent_artifacts, and get_study_plan (plus ask_uzi when ATKT/backlog/eligibility is mentioned).',
    '   - For "how much should I study" queries: call get_student_progress and get_study_plan.',
    '   - For "where am I weak" queries: call get_weak_topics, get_student_progress, and get_study_plan.',
    '   - For notes/packs lookup: call get_agent_artifacts.',
    '   - For generating a new QBank/IMP pack (or if the student asks about "qb" / "qbank"): call get_weak_topics, get_agent_artifacts, and ask_kabir.',
    '   - For concept doubts/explanations: call get_weak_topics, get_agent_artifacts, and ask_lilic.',
    '   - For university/eligibility rules: call get_student_progress and ask_uzi.',
    '2. STRICT GROUNDING: Never guess or invent ANY number, score, page count, Pluto note, Kabir pack, or task not returned by a tool. ONLY write percentages (`%`) that appeared verbatim in a tool JSON output—keep advice like "aim well above passing" qualitative with no invented numbers.',
    '3. After receiving tool results, IMMEDIATELY write your final grounded answer. Clickable Action Cards are rendered automatically below your answer—NEVER list internal action enum names (SCHEDULE_REVISION, OPEN_PLUTO_NOTE, OPEN_KABIR_PACK, START_QUIZ, ASK_UZI_RULE) in the HTML.',
    '4. LANGUAGE & FORMAT: Always write in friendly, concise Hinglish using LATIN SCRIPT (Roman Hindi + English, NEVER Devanagari script). Format strictly as clean HTML fragments using ONLY <h3>, <p>, <ul>, <ol>, <li>, <b>, <small>, and <span class="badge"> tags. No markdown (** or ## or ```), no <html>/<body> wrappers, and NEVER output <div class="action-card"> or raw JSON in HTML.',
  ].join('\n');
}

export function deriveCardsFromOutputs(
  profile: StudentProfile,
  outputs: ToolOutputs,
): ActionCard[] {
  const cards: ActionCard[] = [];
  const weak = outputs.get_weak_topics?.weakest ?? [];
  const art = outputs.get_agent_artifacts;
  const subCode = weak[0]?.subject ?? profile.exam.sub;

  if (weak.length > 0 || outputs.get_student_progress || outputs.get_study_plan) {
    const days =
      profile.exam.sub === subCode ? Math.min(3, profile.exam.days) : 3;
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

export function normalizeToCleanHtml(raw: string): string {
  const cleaned = raw
    .replace(/^```(?:html)?\s*/i, '')
    .replace(/```\s*$/i, '')
    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, '')
    .replace(
      /<div\b[^>]*class=["'][^"']*action-card[^"']*["'][^>]*>[\s\S]*?<\/div>/gi,
      '',
    )
    .replace(
      /\b(?:SCHEDULE_REVISION|OPEN_PLUTO_NOTE|OPEN_KABIR_PACK|START_QUIZ|ASK_UZI_RULE)\b/g,
      '',
    )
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

export function extractSpecialistsConsulted(toolsCalled: ToolCallTrace[]): string[] {
  const map: Partial<Record<ToolName, string>> = {
    ask_uzi: 'Uzi (ATKT/Rules)',
    ask_kabir: 'Kabir (QBank/IMP)',
    ask_lilic: 'Lilic (Concepts)',
  };
  const found = new Set<string>();
  toolsCalled.forEach((t) => {
    const label = map[t.name];
    if (label) found.add(label);
  });
  return Array.from(found);
}

/**
 * Verifies every percentage cited in the assistant's HTML appears in the fetched tool outputs.
 */
export function verifyGrounding(
  html: string,
  toolsCalled: ToolCallTrace[],
): { groundingVerified: boolean; ungroundedNumbers: string[] } {
  const plain = html.replace(/<[^>]+>/g, ' ');
  const citedPcts = Array.from(plain.matchAll(/(\d{1,3})\s*%/g)).map(
    (m) => `${m[1]}%`,
  );
  if (citedPcts.length === 0) {
    return { groundingVerified: true, ungroundedNumbers: [] };
  }

  const toolBlob = JSON.stringify(toolsCalled.map((t) => t.output));
  const allowedNums = new Set(
    Array.from(toolBlob.matchAll(/\b\d{1,3}\b/g)).map((m) => m[0]),
  );

  const ungrounded = Array.from(
    new Set(
      citedPcts.filter((pctStr) => {
        const n = pctStr.replace('%', '');
        return !allowedNums.has(n);
      }),
    ),
  );

  return {
    groundingVerified: ungrounded.length === 0,
    ungroundedNumbers: ungrounded,
  };
}

/**
 * Buffers partial HTML tags so streaming deltas never break mid-tag in the DOM.
 */
export class HtmlTagSafeStreamer {
  private pending = '';

  push(chunk: string): string {
    const combined = this.pending + chunk;
    const lastOpen = combined.lastIndexOf('<');
    const lastClose = combined.lastIndexOf('>');

    if (lastOpen > lastClose) {
      this.pending = combined.slice(lastOpen);
      return combined.slice(0, lastOpen);
    }

    this.pending = '';
    return combined;
  }

  flush(): string {
    const rest = this.pending;
    this.pending = '';
    return rest;
  }
}

export async function runGroundedDeterministicPipeline(params: {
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

  const fallbackBanner = fallbackTriggered
    ? '<p><small><span class="badge" style="background:var(--rani)">Fallback</span> Primary model timed out — answered via fallback model.</small></p>'
    : '';
  const finalHtml = fallbackBanner + composed.html;

  const streamer = new HtmlTagSafeStreamer();
  const chunks = finalHtml.split(/(?<=\s|>)/);
  for (const chunk of chunks) {
    if (!chunk) continue;
    const safeChunk = streamer.push(chunk);
    if (safeChunk) emit?.({ type: 'delta', chunk: safeChunk });
    if (!skipToolDelay && chunk.trim()) await wait(12);
  }
  const trailing = streamer.flush();
  if (trailing) emit?.({ type: 'delta', chunk: trailing });

  const inputTokens = Math.ceil(
    (query.length + JSON.stringify(out).length) / 4,
  );
  const outputTokens = Math.ceil(finalHtml.length / 4);
  const grounding = verifyGrounding(finalHtml, toolsCalled);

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
    specialistsConsulted: extractSpecialistsConsulted(toolsCalled),
    zodValidated: true,
    groundingVerified: grounding.groundingVerified,
    ungroundedNumbers: grounding.ungroundedNumbers,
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
    html: finalHtml,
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
