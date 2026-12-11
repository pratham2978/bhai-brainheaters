import {
  KabirSpecialistOutputSchema,
  LilicSpecialistOutputSchema,
  PersonaIdSchema,
  UziSpecialistOutputSchema,
} from '@/lib/agent/schemas';
import { mutateStudent, readDb } from '@/lib/agent/store';
import { askKabir, askLilic, askUzi } from '@/lib/orchestrator';
import type { PersonaId } from '@/types/bhai';
import type { z } from 'zod';

export type UziSpecialistResult = z.infer<typeof UziSpecialistOutputSchema>;
export type KabirSpecialistResult = z.infer<typeof KabirSpecialistOutputSchema>;
export type LilicSpecialistResult = z.infer<typeof LilicSpecialistOutputSchema>;

export async function consultUzi(
  studentId: PersonaId,
): Promise<UziSpecialistResult> {
  const id = PersonaIdSchema.parse(studentId);
  const db = await readDb();
  const raw = askUzi(db, id);
  return UziSpecialistOutputSchema.parse({
    specialist: 'Uzi',
    ...raw,
  });
}

export async function consultKabir(
  studentId: PersonaId,
  subject?: string,
  persistPack = true,
): Promise<KabirSpecialistResult> {
  const id = PersonaIdSchema.parse(studentId);
  const db = await readDb();
  const pack = askKabir(db, id, subject);
  let persisted = false;

  if (persistPack) {
    const alreadyExists = db[id].packs.some((p) => p.title === pack.title);
    if (!alreadyExists) {
      await mutateStudent(id, (profile) => ({
        ...profile,
        packs: [...profile.packs, pack],
      }));
      persisted = true;
    }
  }

  return KabirSpecialistOutputSchema.parse({
    specialist: 'Kabir',
    pack,
    persisted,
  });
}

export async function consultLilic(
  studentId: PersonaId,
  subject?: string,
): Promise<LilicSpecialistResult> {
  const id = PersonaIdSchema.parse(studentId);
  const db = await readDb();
  const raw = askLilic(db, id, subject);
  return LilicSpecialistOutputSchema.parse({
    specialist: 'Lilic',
    ...raw,
  });
}
