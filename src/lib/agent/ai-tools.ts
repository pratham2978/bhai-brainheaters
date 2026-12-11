import { tool } from 'ai';
import { z } from 'zod';
import { StudyRangeSchema } from '@/lib/agent/schemas';
import {
  consultKabir,
  consultLilic,
  consultUzi,
} from '@/lib/agent/specialists';
import {
  get_agent_artifacts,
  get_student_progress,
  get_study_plan,
  get_weak_topics,
  mutate_study_plan_or_recommend_action,
} from '@/lib/agent/tools';
import type {
  ActionCard,
  AgentArtifactsOutput,
  KabirPack,
  PersonaId,
  ToolName,
  ToolOutputs,
  WeakTopicsOutput,
} from '@/types/bhai';

export type RecordToolFn = <T>(
  name: ToolName,
  args: Record<string, string | undefined>,
  fn: () => Promise<T>,
) => Promise<T>;

/**
 * Builds the Zod-validated AI SDK toolset bound to a single student session.
 */
export function createBhaiAgentTools(params: {
  studentId: PersonaId;
  recordTool: RecordToolFn;
  collectedOutputs: ToolOutputs;
  recommendedCards: ActionCard[];
  onDbMutated: () => void;
}) {
  const {
    studentId,
    recordTool,
    collectedOutputs,
    recommendedCards,
    onDbMutated,
  } = params;

  const optionalSubject = z
    .string()
    .nullish()
    .describe(
      'Optional subject code (e.g. OS, CN, TCS, DS, DBMS, AOA, M4). Omit or pass null for all subjects.',
    );

  return {
    get_student_progress: tool({
      description:
        'Get study material completion (% done, remaining pages/papers/questions), study hours vs target, and streak for the student.',
      inputSchema: z.object({ subject: optionalSubject }),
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
      inputSchema: z.object({ subject: optionalSubject }),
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
      inputSchema: z.object({ subject: optionalSubject }),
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
        'Persist a revision plan (mode="persist", actionType="SCHEDULE_REVISION", sub="OS") or recommend a clickable UI Action Card (mode="recommend").',
      inputSchema: z.object({
        mode: z.enum(['recommend', 'persist']).default('recommend'),
        actionType: z.enum([
          'SCHEDULE_REVISION',
          'OPEN_PLUTO_NOTE',
          'OPEN_KABIR_PACK',
          'START_QUIZ',
          'ASK_UZI_RULE',
        ]),
        label: z.string().describe('Button label for the Action Card'),
        sub: z.string().nullish().describe('Subject code (for SCHEDULE_REVISION or START_QUIZ)'),
        title: z.string().nullish().describe('Note or pack title (for OPEN_PLUTO_NOTE or OPEN_KABIR_PACK)'),
        module: z.string().nullish().describe('Module name (for START_QUIZ)'),
      }),
      execute: async ({ mode, actionType, label, sub, title, module }) => {
        const action: ActionCard =
          actionType === 'SCHEDULE_REVISION'
            ? { type: 'SCHEDULE_REVISION', label, sub: sub ?? 'OS' }
            : actionType === 'OPEN_PLUTO_NOTE'
              ? { type: 'OPEN_PLUTO_NOTE', label, title: title ?? '' }
              : actionType === 'OPEN_KABIR_PACK'
                ? { type: 'OPEN_KABIR_PACK', label, title: title ?? '' }
                : actionType === 'START_QUIZ'
                  ? {
                      type: 'START_QUIZ',
                      label,
                      sub: sub ?? 'OS',
                      module: module ?? 'M3: Deadlocks',
                    }
                  : { type: 'ASK_UZI_RULE', label };

        const res = await mutate_study_plan_or_recommend_action({
          studentId,
          mode,
          action,
        });
        if (res.persisted) onDbMutated();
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
      inputSchema: z.object({ subject: optionalSubject }),
      execute: async ({ subject }) => {
        const sub = subject ?? undefined;
        const out = await recordTool(
          'ask_kabir',
          { id: studentId, subject: sub },
          async () => {
            const k = await consultKabir(studentId, sub, true);
            if (k.persisted) onDbMutated();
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
      inputSchema: z.object({ subject: optionalSubject }),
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
}
