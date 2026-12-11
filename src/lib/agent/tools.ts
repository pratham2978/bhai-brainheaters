import {
  GetAgentArtifactsInputSchema,
  GetAgentArtifactsOutputSchema,
  GetStudentProgressInputSchema,
  GetStudentProgressOutputSchema,
  GetStudyPlanInputSchema,
  GetStudyPlanOutputSchema,
  GetWeakTopicsInputSchema,
  GetWeakTopicsOutputSchema,
  MutateOrRecommendInputSchema,
  MutateOrRecommendOutputSchema,
} from '@/lib/agent/schemas';
import { mutateStudent, readDb } from '@/lib/agent/store';
import {
  getAgentArtifacts,
  getStudentProgress,
  getStudyPlan,
  getWeakTopics,
} from '@/lib/orchestrator';
import type { z } from 'zod';

export type GetStudentProgressInput = z.infer<
  typeof GetStudentProgressInputSchema
>;
export type GetStudentProgressOutput = z.infer<
  typeof GetStudentProgressOutputSchema
>;

export type GetWeakTopicsInput = z.infer<typeof GetWeakTopicsInputSchema>;
export type GetWeakTopicsOutput = z.infer<typeof GetWeakTopicsOutputSchema>;

export type GetAgentArtifactsInput = z.infer<
  typeof GetAgentArtifactsInputSchema
>;
export type GetAgentArtifactsOutput = z.infer<
  typeof GetAgentArtifactsOutputSchema
>;

export type GetStudyPlanInput = z.infer<typeof GetStudyPlanInputSchema>;
export type GetStudyPlanOutput = z.infer<typeof GetStudyPlanOutputSchema>;

export type MutateOrRecommendInput = z.infer<
  typeof MutateOrRecommendInputSchema
>;
export type MutateOrRecommendOutput = z.infer<
  typeof MutateOrRecommendOutputSchema
>;

export async function get_student_progress(
  rawInput: GetStudentProgressInput,
): Promise<GetStudentProgressOutput> {
  const input = GetStudentProgressInputSchema.parse(rawInput);
  const db = await readDb();
  const rawOutput = getStudentProgress(db, input.studentId, input.subject);
  return GetStudentProgressOutputSchema.parse(rawOutput);
}

export async function get_weak_topics(
  rawInput: GetWeakTopicsInput,
): Promise<GetWeakTopicsOutput> {
  const input = GetWeakTopicsInputSchema.parse(rawInput);
  const db = await readDb();
  const rawOutput = getWeakTopics(db, input.studentId, input.subject);
  return GetWeakTopicsOutputSchema.parse(rawOutput);
}

export async function get_agent_artifacts(
  rawInput: GetAgentArtifactsInput,
): Promise<GetAgentArtifactsOutput> {
  const input = GetAgentArtifactsInputSchema.parse(rawInput);
  const db = await readDb();
  const rawOutput = getAgentArtifacts(db, input.studentId, input.subject);
  return GetAgentArtifactsOutputSchema.parse(rawOutput);
}

export async function get_study_plan(
  rawInput: GetStudyPlanInput,
): Promise<GetStudyPlanOutput> {
  const input = GetStudyPlanInputSchema.parse(rawInput);
  const db = await readDb();
  const rawOutput = getStudyPlan(db, input.studentId, input.range);
  return GetStudyPlanOutputSchema.parse(rawOutput);
}

export async function mutate_study_plan_or_recommend_action(
  rawInput: MutateOrRecommendInput,
): Promise<MutateOrRecommendOutput> {
  const input = MutateOrRecommendInputSchema.parse(rawInput);

  if (
    input.mode === 'persist' &&
    input.action.type === 'SCHEDULE_REVISION'
  ) {
    const subCode = input.action.sub;
    const db = await readDb();
    const profile = db[input.studentId];

    if (profile.plan.some((t) => t.block === subCode && !t.done)) {
      return MutateOrRecommendOutputSchema.parse({
        persisted: false,
        alreadyExists: true,
        addedTasks: [],
        card: input.action,
      });
    }

    const weak = getWeakTopics(db, input.studentId, subCode).weakest;
    const daysCount =
      profile.exam.sub === subCode ? Math.min(3, profile.exam.days) : 3;
    const titles = [
      `${subCode} ${weak[0]?.module ?? 'Module 1'}: theory + 10 questions`,
      `${subCode} ${(weak[1] ?? weak[0])?.module ?? 'Module 2'}: BH Notes`,
      `${subCode}: timed PYQ + VIVA IMPs`,
    ].slice(0, daysCount);

    const baseId = Date.now();
    const newTasks = titles.map((title, i) => ({
      id: baseId + i,
      title,
      day: i,
      sub: subCode,
      done: false,
      block: subCode,
    }));

    await mutateStudent(input.studentId, (p) => ({
      ...p,
      plan: [...p.plan, ...newTasks],
    }));

    return MutateOrRecommendOutputSchema.parse({
      persisted: true,
      alreadyExists: false,
      addedTasks: newTasks,
      card: input.action,
    });
  }

  return MutateOrRecommendOutputSchema.parse({
    persisted: false,
    addedTasks: [],
    card: input.action,
  });
}
