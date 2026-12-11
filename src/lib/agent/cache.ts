import type { ActionCard, ToolCallTrace } from '@/types/bhai';

export interface CachedTurn {
  html: string;
  cards: ActionCard[];
  tools: ToolCallTrace[];
  at: number;
}

const TTL_MS = 60_000;
const responseCache = new Map<string, CachedTurn>();

export function buildCacheKey(
  studentId: string,
  query: string,
  dbVersion: number,
): string {
  return `${studentId}|${query.trim().toLowerCase()}|${dbVersion}`;
}

export function getCachedTurn(key: string): CachedTurn | null {
  const entry = responseCache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.at >= TTL_MS) {
    responseCache.delete(key);
    return null;
  }
  return entry;
}

export function setCachedTurn(key: string, entry: CachedTurn): void {
  responseCache.set(key, entry);
}

export function clearResponseCache(): void {
  responseCache.clear();
}
