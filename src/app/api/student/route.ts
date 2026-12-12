import { NextResponse } from 'next/server';
import { SEED } from '@/data/seed';
import { clearResponseCache } from '@/lib/agent/cache';
import { StudentPatchSchema } from '@/lib/agent/schemas';
import { mutateStudent, readStore, resetDb } from '@/lib/agent/store';
import { mutate_study_plan_or_recommend_action } from '@/lib/agent/tools';
import { cloneDeep, getLevel } from '@/lib/orchestrator';

export async function GET() {
  const store = await readStore();
  return NextResponse.json(store);
}

export async function POST() {
  clearResponseCache();
  const store = await resetDb();
  return NextResponse.json(store);
}

export async function PATCH(req: Request) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  const parsed = StudentPatchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Validation failed', issues: parsed.error.flatten() },
      { status: 400 },
    );
  }

  const action = parsed.data;
  clearResponseCache();

  if (action.kind === 'SCHEDULE_REVISION') {
    const result = await mutate_study_plan_or_recommend_action({
      studentId: action.studentId,
      mode: 'persist',
      action: {
        type: 'SCHEDULE_REVISION',
        label: `Add ${action.sub} Revision Plan`,
        sub: action.sub,
      },
    });
    const store = await readStore();
    return NextResponse.json({ ...store, mutation: result });
  }

  if (action.kind === 'TOGGLE_TASK') {
    let awardedXp = 0;
    let leveledUp = false;
    let newLevel = 1;

    const updated = await mutateStudent(action.studentId, (p) => {
      const target = p.plan.find((t) => t.id === action.taskId);
      const firstReward = Boolean(target && action.done && !target.xp);
      let nextXp = p.xp ?? 0;
      if (firstReward) {
        const beforeLvl = getLevel(nextXp);
        nextXp += 50;
        const afterLvl = getLevel(nextXp);
        awardedXp = 50;
        leveledUp = afterLvl > beforeLvl;
        newLevel = afterLvl;
      }
      return {
        ...p,
        xp: nextXp,
        plan: p.plan.map((t) =>
          t.id === action.taskId
            ? { ...t, done: action.done, xp: t.xp || firstReward }
            : t,
        ),
      };
    });

    return NextResponse.json({
      db: updated.db,
      version: updated.version,
      awardedXp,
      leveledUp,
      newLevel,
    });
  }

  if (action.kind === 'RECORD_QUIZ') {
    let oldScore = 0;
    let newScore = 0;
    let awardedXp = 0;
    let leveledUp = false;
    let newLevel = 1;

    const updated = await mutateStudent(action.studentId, (p) => {
      const nextXpGain = action.score > 0 ? action.score * 20 : 0;
      let nextXp = p.xp ?? 0;
      if (nextXpGain > 0) {
        const beforeLvl = getLevel(nextXp);
        nextXp += nextXpGain;
        const afterLvl = getLevel(nextXp);
        awardedXp = nextXpGain;
        leveledUp = afterLvl > beforeLvl;
        newLevel = afterLvl;
      }

      return {
        ...p,
        xp: nextXp,
        subs: p.subs.map((s) =>
          s.code !== action.sub
            ? s
            : {
                ...s,
                modules: s.modules.map((m) => {
                  if (m.name !== action.moduleName) return m;
                  oldScore = m.quiz;
                  newScore = Math.round((action.score / action.total) * 100);
                  return { ...m, quiz: newScore };
                }),
              },
        ),
      };
    });

    return NextResponse.json({
      db: updated.db,
      version: updated.version,
      oldScore,
      newScore,
      awardedXp,
      leveledUp,
      newLevel,
    });
  }

  if (action.kind === 'REMOVE_TASK') {
    const updated = await mutateStudent(action.studentId, (p) => ({
      ...p,
      plan: p.plan.filter((t) => t.id !== action.taskId),
    }));
    return NextResponse.json({
      db: updated.db,
      version: updated.version,
    });
  }

  if (action.kind === 'RESET_PLAN') {
    const updated = await mutateStudent(action.studentId, (p) => ({
      ...p,
      plan: cloneDeep(SEED[action.studentId].plan),
    }));
    return NextResponse.json({
      db: updated.db,
      version: updated.version,
    });
  }

  // ADD_XP
  let leveledUp = false;
  let newLevel = 1;
  const updated = await mutateStudent(action.studentId, (p) => {
    const beforeLvl = getLevel(p.xp ?? 0);
    const nextXp = (p.xp ?? 0) + action.amount;
    const afterLvl = getLevel(nextXp);
    leveledUp = afterLvl > beforeLvl;
    newLevel = afterLvl;
    return { ...p, xp: nextXp };
  });

  return NextResponse.json({
    db: updated.db,
    version: updated.version,
    awardedXp: action.amount,
    leveledUp,
    newLevel,
  });
}
