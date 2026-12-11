import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SEED } from '@/data/seed';
import { cloneDeep } from '@/lib/orchestrator';
import type { PersonaId, StudentDatabase, StudentProfile } from '@/types/bhai';

const LOCAL_DATA_DIR = path.join(process.cwd(), '.data');
const TMP_DATA_DIR = path.join(os.tmpdir(), 'bhai-study-orchestrator');

interface StorePayload {
  version: number;
  db: StudentDatabase;
}

let resolvedDataDir: string | null = null;
let writeQueue: Promise<unknown> = Promise.resolve();

function serializeWrite<T>(fn: () => Promise<T>): Promise<T> {
  const next = writeQueue.then(fn, fn);
  writeQueue = next.catch(() => {});
  return next;
}

async function getDataDir(): Promise<string> {
  if (resolvedDataDir) return resolvedDataDir;
  try {
    await fs.mkdir(LOCAL_DATA_DIR, { recursive: true });
    const probe = path.join(LOCAL_DATA_DIR, '.write-test');
    await fs.writeFile(probe, 'ok', 'utf8');
    await fs.unlink(probe);
    resolvedDataDir = LOCAL_DATA_DIR;
  } catch {
    await fs.mkdir(TMP_DATA_DIR, { recursive: true });
    resolvedDataDir = TMP_DATA_DIR;
  }
  return resolvedDataDir;
}

async function getDbPath(): Promise<string> {
  const dir = await getDataDir();
  return path.join(dir, 'db.json');
}

async function ensureStoreFile(): Promise<StorePayload> {
  const dbPath = await getDbPath();
  try {
    const raw = await fs.readFile(dbPath, 'utf8');
    const parsed = JSON.parse(raw) as StorePayload;
    if (parsed && typeof parsed.version === 'number' && parsed.db) {
      return parsed;
    }
  } catch {
    // Initialize fresh store below
  }
  const initial: StorePayload = {
    version: 1,
    db: cloneDeep(SEED),
  };
  await fs.writeFile(dbPath, JSON.stringify(initial, null, 2), 'utf8');
  return initial;
}

export async function readStore(): Promise<StorePayload> {
  return ensureStoreFile();
}

export async function readDb(): Promise<StudentDatabase> {
  const payload = await ensureStoreFile();
  return payload.db;
}

export async function getDbVersion(): Promise<number> {
  const payload = await ensureStoreFile();
  return payload.version;
}

export async function resetDb(): Promise<StorePayload> {
  return serializeWrite(async () => {
    const dbPath = await getDbPath();
    const fresh: StorePayload = {
      version: 1,
      db: cloneDeep(SEED),
    };
    await fs.writeFile(dbPath, JSON.stringify(fresh, null, 2), 'utf8');
    return fresh;
  });
}

export async function mutateStudent(
  id: PersonaId,
  updater: (profile: StudentProfile) => StudentProfile,
): Promise<{ db: StudentDatabase; profile: StudentProfile; version: number }> {
  return serializeWrite(async () => {
    const current = await ensureStoreFile();
    const dbPath = await getDbPath();
    const updatedProfile = updater(cloneDeep(current.db[id]));
    const nextDb: StudentDatabase = {
      ...current.db,
      [id]: updatedProfile,
    };
    const nextPayload: StorePayload = {
      version: current.version + 1,
      db: nextDb,
    };
    await fs.writeFile(dbPath, JSON.stringify(nextPayload, null, 2), 'utf8');
    return {
      db: nextDb,
      profile: updatedProfile,
      version: nextPayload.version,
    };
  });
}
