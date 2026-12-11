import { createGoogleGenerativeAI } from '@ai-sdk/google';
import { createGroq } from '@ai-sdk/groq';
import { createOpenAI } from '@ai-sdk/openai';
import { gateway, type LanguageModel } from 'ai';

export interface LlmTarget {
  label: string;
  model: LanguageModel;
  inputCostPerMillion: number;
  outputCostPerMillion: number;
}

export function getLlmTargets(): LlmTarget[] {
  const targets: LlmTarget[] = [];

  const groqKey = process.env.GROQ_API_KEY?.trim();
  if (groqKey) {
    const groq = createGroq({ apiKey: groqKey });
    const primary = process.env.PRIMARY_MODEL?.trim() || 'openai/gpt-oss-120b';
    const fallback = process.env.FALLBACK_MODEL?.trim() || 'openai/gpt-oss-20b';
    targets.push({
      label: `groq:${primary}`,
      model: groq(primary),
      inputCostPerMillion: 0.59,
      outputCostPerMillion: 0.79,
    });
    targets.push({
      label: `groq:${fallback} (fallback)`,
      model: groq(fallback),
      inputCostPerMillion: 0.05,
      outputCostPerMillion: 0.08,
    });
    targets.push({
      label: 'groq:qwen/qwen3.8-27b (fallback)',
      model: groq('qwen/qwen3.8-27b'),
      inputCostPerMillion: 0.1,
      outputCostPerMillion: 0.3,
    });
  }

  const geminiKey =
    process.env.GEMINI_API_KEY?.trim() ||
    process.env.GOOGLE_GENERATIVE_AI_API_KEY?.trim();
  if (geminiKey) {
    const google = createGoogleGenerativeAI({ apiKey: geminiKey });
    targets.push({
      label: 'google:gemini-2.5-flash',
      model: google('gemini-2.5-flash'),
      inputCostPerMillion: 0.3,
      outputCostPerMillion: 2.5,
    });
    targets.push({
      label: 'google:gemini-2.5-flash-lite (fallback)',
      model: google('gemini-2.5-flash-lite'),
      inputCostPerMillion: 0.1,
      outputCostPerMillion: 0.4,
    });
  }

  const openrouterKey = process.env.OPENROUTER_API_KEY?.trim();
  if (openrouterKey) {
    const openrouter = createOpenAI({
      apiKey: openrouterKey,
      baseURL: 'https://openrouter.ai/api/v1',
    });
    const orPrimary =
      process.env.PRIMARY_MODEL?.trim() || 'openai/gpt-4o-mini';
    const orFallback =
      process.env.FALLBACK_MODEL?.trim() || 'google/gemini-2.0-flash-001';
    targets.push({
      label: `openrouter:${orPrimary}`,
      model: openrouter.chat(orPrimary),
      inputCostPerMillion: 0.15,
      outputCostPerMillion: 0.6,
    });
    targets.push({
      label: `openrouter:${orFallback} (fallback)`,
      model: openrouter.chat(orFallback),
      inputCostPerMillion: 0.1,
      outputCostPerMillion: 0.4,
    });
  }

  const openaiKey = process.env.OPENAI_API_KEY?.trim();
  if (openaiKey) {
    const openai = createOpenAI({ apiKey: openaiKey });
    targets.push({
      label: 'openai:gpt-4o-mini',
      model: openai('gpt-4o-mini'),
      inputCostPerMillion: 0.15,
      outputCostPerMillion: 0.6,
    });
    targets.push({
      label: 'openai:gpt-4.1-mini (fallback)',
      model: openai('gpt-4.1-mini'),
      inputCostPerMillion: 0.4,
      outputCostPerMillion: 1.6,
    });
  }

  const gatewayKey =
    process.env.AI_GATEWAY_API_KEY?.trim() ||
    process.env.VERCEL_OIDC_TOKEN?.trim();
  if (gatewayKey) {
    targets.push({
      label: 'vercel-ai-gateway:google/gemini-2.5-flash-lite',
      model: gateway('google/gemini-2.5-flash-lite'),
      inputCostPerMillion: 0.1,
      outputCostPerMillion: 0.4,
    });
    targets.push({
      label: 'vercel-ai-gateway:openai/gpt-4o-mini (fallback)',
      model: gateway('openai/gpt-4o-mini'),
      inputCostPerMillion: 0.15,
      outputCostPerMillion: 0.6,
    });
  }

  return targets;
}

export function estimateCostUsd(
  inputTokens: number,
  outputTokens: number,
  inputCostPerMillion = 0.15,
  outputCostPerMillion = 0.6,
): number {
  return +(
    (inputTokens * inputCostPerMillion + outputTokens * outputCostPerMillion) /
    1e6
  ).toFixed(6);
}
