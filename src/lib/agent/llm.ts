import { composeAnswer } from '@/lib/orchestrator';
import type {
  ActionCard,
  RouteResult,
  StudentProfile,
  ToolOutputs,
} from '@/types/bhai';

interface ProviderTarget {
  name: string;
  url: string;
  apiKey: string;
  model: string;
  kind: 'openai-compat' | 'gemini';
}

export interface LlmSynthesisResult {
  html: string;
  cards: ActionCard[];
  model: string;
  fallbackTriggered: boolean;
  fallbackNotice?: string;
  tokenUsage: {
    input: number;
    output: number;
  };
  estimatedCostUsd: number;
  newPackPersisted?: boolean;
}

function getConfiguredProviders(): ProviderTarget[] {
  const providers: ProviderTarget[] = [];
  const primaryModel = process.env.PRIMARY_MODEL || 'openai/gpt-4o-mini';
  const fallbackModel =
    process.env.FALLBACK_MODEL || 'llama-3.3-70b-versatile';

  if (process.env.OPENROUTER_API_KEY) {
    providers.push({
      name: 'openrouter',
      url: 'https://openrouter.ai/api/v1/chat/completions',
      apiKey: process.env.OPENROUTER_API_KEY,
      model: primaryModel,
      kind: 'openai-compat',
    });
  }
  if (process.env.OPENAI_API_KEY) {
    providers.push({
      name: 'openai',
      url: 'https://api.openai.com/v1/chat/completions',
      apiKey: process.env.OPENAI_API_KEY,
      model: 'gpt-4o-mini',
      kind: 'openai-compat',
    });
  }
  if (process.env.GROQ_API_KEY) {
    providers.push({
      name: 'groq',
      url: 'https://api.groq.com/openai/v1/chat/completions',
      apiKey: process.env.GROQ_API_KEY,
      model: fallbackModel,
      kind: 'openai-compat',
    });
  }
  if (process.env.GEMINI_API_KEY) {
    providers.push({
      name: 'gemini',
      url: `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(process.env.GEMINI_API_KEY)}`,
      apiKey: process.env.GEMINI_API_KEY,
      model: 'gemini-2.0-flash',
      kind: 'gemini',
    });
  }
  return providers;
}

async function callProviderWithTimeout(
  target: ProviderTarget,
  systemPrompt: string,
  userPrompt: string,
  timeoutMs: number,
): Promise<{ text: string; inputTokens: number; outputTokens: number }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    if (target.kind === 'gemini') {
      const res = await fetch(target.url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
          generationConfig: { temperature: 0.2, maxOutputTokens: 700 },
        }),
      });
      if (!res.ok) {
        throw new Error(`Gemini HTTP ${res.status}`);
      }
      const data = (await res.json()) as {
        candidates?: { content?: { parts?: { text?: string }[] } }[];
        usageMetadata?: {
          promptTokenCount?: number;
          candidatesTokenCount?: number;
        };
      };
      const text =
        data.candidates?.[0]?.content?.parts?.[0]?.text?.trim() ?? '';
      if (!text) throw new Error('Empty Gemini response');
      return {
        text,
        inputTokens: data.usageMetadata?.promptTokenCount ?? 0,
        outputTokens: data.usageMetadata?.candidatesTokenCount ?? 0,
      };
    }

    const res = await fetch(target.url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${target.apiKey}`,
      },
      signal: controller.signal,
      body: JSON.stringify({
        model: target.model,
        temperature: 0.2,
        max_tokens: 700,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
      }),
    });

    if (!res.ok) {
      throw new Error(`${target.name} HTTP ${res.status}`);
    }

    const data = (await res.json()) as {
      choices?: { message?: { content?: string } }[];
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    };
    const text = data.choices?.[0]?.message?.content?.trim() ?? '';
    if (!text) throw new Error(`Empty response from ${target.name}`);
    return {
      text,
      inputTokens: data.usage?.prompt_tokens ?? 0,
      outputTokens: data.usage?.completion_tokens ?? 0,
    };
  } finally {
    clearTimeout(timer);
  }
}

function sanitizeLlmHtml(raw: string): string {
  // Strip markdown code fences if model wrapped HTML in ```html ... ```
  return raw
    .replace(/^```(?:html)?\s*/i, '')
    .replace(/```\s*$/i, '')
    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, '')
    .trim();
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function synthesizeWithFallback(params: {
  query: string;
  route: RouteResult;
  toolOutputs: ToolOutputs;
  profile: StudentProfile;
  simulateFallback: boolean;
  onFallbackTriggered?: (notice: string) => void;
}): Promise<LlmSynthesisResult> {
  const {
    query,
    route,
    toolOutputs,
    profile,
    simulateFallback,
    onFallbackTriggered,
  } = params;

  const grounded = composeAnswer(route, toolOutputs, profile);
  const timeoutMs = Number(process.env.LLM_TIMEOUT_MS || 8000);
  const providers = getConfiguredProviders();

  let fallbackTriggered = false;
  let fallbackNotice: string | undefined;
  let modelLabel = 'primary-model (grounded-local)';
  let html = grounded.html;
  let inputTokens = Math.ceil(
    (query.length + JSON.stringify(toolOutputs).length) / 4,
  );
  let outputTokens = Math.ceil(html.length / 4);

  if (simulateFallback) {
    // Explicit fallback test path (1.5s primary timeout -> automatic fallback)
    await wait(1500);
    fallbackTriggered = true;
    fallbackNotice = 'Primary timeout (1.5 s), fallback model chalu';
    onFallbackTriggered?.(fallbackNotice);

    if (providers.length >= 2) {
      const secondary = providers[1]!;
      try {
        const res = await callProviderWithTimeout(
          secondary,
          buildSystemPrompt(),
          buildUserPrompt(query, profile, toolOutputs),
          timeoutMs,
        );
        html = sanitizeLlmHtml(res.text);
        modelLabel = `${secondary.name}:${secondary.model} (fallback)`;
        if (res.inputTokens > 0) inputTokens = res.inputTokens;
        if (res.outputTokens > 0) outputTokens = res.outputTokens;
      } catch {
        modelLabel = 'fallback-model (grounded-local)';
      }
    } else {
      modelLabel = 'fallback-model (grounded-local)';
    }
    await wait(300);
  } else if (providers.length > 0) {
    const primary = providers[0]!;
    try {
      const res = await callProviderWithTimeout(
        primary,
        buildSystemPrompt(),
        buildUserPrompt(query, profile, toolOutputs),
        timeoutMs,
      );
      html = sanitizeLlmHtml(res.text);
      modelLabel = `${primary.name}:${primary.model}`;
      if (res.inputTokens > 0) inputTokens = res.inputTokens;
      if (res.outputTokens > 0) outputTokens = res.outputTokens;
    } catch (err) {
      fallbackTriggered = true;
      const reason = err instanceof Error ? err.message : 'timeout';
      fallbackNotice = `Primary failed (${reason}), fallback model chalu`;
      onFallbackTriggered?.(fallbackNotice);

      if (providers.length >= 2) {
        const secondary = providers[1]!;
        try {
          const res = await callProviderWithTimeout(
            secondary,
            buildSystemPrompt(),
            buildUserPrompt(query, profile, toolOutputs),
            timeoutMs,
          );
          html = sanitizeLlmHtml(res.text);
          modelLabel = `${secondary.name}:${secondary.model} (fallback)`;
          if (res.inputTokens > 0) inputTokens = res.inputTokens;
          if (res.outputTokens > 0) outputTokens = res.outputTokens;
        } catch {
          modelLabel = 'fallback-model (grounded-local)';
        }
      } else {
        modelLabel = 'fallback-model (grounded-local)';
      }
    }
  }

  const estimatedCostUsd = +(
    (inputTokens * 0.15 + outputTokens * 0.6) /
    1e6
  ).toFixed(6);

  return {
    html,
    cards: grounded.cards,
    model: modelLabel,
    fallbackTriggered,
    fallbackNotice,
    tokenUsage: {
      input: inputTokens,
      output: outputTokens,
    },
    estimatedCostUsd,
  };
}

function buildSystemPrompt(): string {
  return [
    'You are Bhai, a friendly Hinglish study orchestrator for BrainHeaters.',
    'STRICT GROUNDING RULE: Cite ONLY numbers, scores, page counts, Pluto notes, Kabir packs, Lilic doubts, and tasks present in the JSON tool outputs below. Never invent or guess any scores, notes, or syllabus stats.',
    'Format your answer as clean HTML fragments using only <h3>, <p>, <ul>, <ol>, <li>, <b>, <small>, and <span class="badge"> tags. Do not include <html>, <body>, or markdown.',
  ].join(' ');
}

function buildUserPrompt(
  query: string,
  profile: StudentProfile,
  toolOutputs: ToolOutputs,
): string {
  return JSON.stringify({
    student: {
      name: profile.name,
      tag: profile.tag,
      exam: profile.exam,
      atkt: profile.atkt,
    },
    query,
    toolOutputs,
  });
}
