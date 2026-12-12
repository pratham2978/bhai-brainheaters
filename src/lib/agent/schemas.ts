import { z } from 'zod';

export const PersonaIdSchema = z.enum(['rohan', 'priya', 'arjun']);

export const PlanTaskSchema = z.object({
  id: z.number(),
  title: z.string(),
  day: z.number(),
  sub: z.string(),
  done: z.boolean(),
  block: z.string().optional(),
  xp: z.boolean().optional(),
});

export const PlutoNoteSchema = z.object({
  sub: z.string(),
  title: z.string(),
  ago: z.number(),
  body: z.string(),
});

export const KabirPackSchema = z.object({
  sub: z.string(),
  title: z.string(),
  type: z.string(),
  qs: z.array(z.string()),
});

export const LilicDoubtSchema = z.object({
  sub: z.string(),
  q: z.string(),
  ago: z.number(),
});

// 1. get_student_progress
export const GetStudentProgressInputSchema = z.object({
  studentId: PersonaIdSchema,
  subject: z.string().optional(),
});

export const MaterialProgressSchema = z.object({
  type: z.string(),
  pct: z.number().min(0).max(100),
  left: z.number().min(0),
  unit: z.string(),
  done: z.number().min(0),
  total: z.number().min(1),
});

export const GetStudentProgressOutputSchema = z.object({
  studyHours: z.tuple([z.number(), z.number()]),
  streak: z.number().min(0),
  subjects: z.array(
    z.object({
      subject: z.string(),
      materials: z.array(MaterialProgressSchema),
    }),
  ),
});

// 2. get_weak_topics
export const GetWeakTopicsInputSchema = z.object({
  studentId: PersonaIdSchema,
  subject: z.string().optional(),
});

export const WeakTopicItemSchema = z.object({
  subject: z.string(),
  module: z.string(),
  quiz: z.number().min(0).max(100),
  lab: z.number().min(0).max(100).nullable(),
  score: z.number().min(0).max(100),
});

export const GetWeakTopicsOutputSchema = z.object({
  weakest: z.array(WeakTopicItemSchema),
});

// 3. get_agent_artifacts
export const GetAgentArtifactsInputSchema = z.object({
  studentId: PersonaIdSchema,
  subject: z.string().optional(),
});

export const GetAgentArtifactsOutputSchema = z.object({
  pluto: z.array(PlutoNoteSchema),
  kabir: z.array(KabirPackSchema),
  lilic: z.array(LilicDoubtSchema),
});

// 4. get_study_plan
export const StudyRangeSchema = z.enum(['today', '3days', 'week']);

export const GetStudyPlanInputSchema = z.object({
  studentId: PersonaIdSchema,
  range: StudyRangeSchema,
});

export const GetStudyPlanOutputSchema = z.object({
  exam: z.object({
    sub: z.string(),
    days: z.number(),
  }),
  overdue: z.array(PlanTaskSchema),
  upcoming: z.array(PlanTaskSchema),
});

// 5. mutate_study_plan_or_recommend_action
export const ActionCardSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('SCHEDULE_REVISION'),
    label: z.string(),
    sub: z.string(),
  }),
  z.object({
    type: z.literal('OPEN_PLUTO_NOTE'),
    label: z.string(),
    title: z.string(),
  }),
  z.object({
    type: z.literal('OPEN_KABIR_PACK'),
    label: z.string(),
    title: z.string(),
  }),
  z.object({
    type: z.literal('START_QUIZ'),
    label: z.string(),
    sub: z.string(),
    module: z.string(),
  }),
  z.object({
    type: z.literal('ASK_UZI_RULE'),
    label: z.string(),
  }),
]);

export const MutateOrRecommendInputSchema = z.object({
  studentId: PersonaIdSchema,
  mode: z.enum(['persist', 'recommend']),
  action: ActionCardSchema,
});

export const MutateOrRecommendOutputSchema = z.object({
  persisted: z.boolean(),
  alreadyExists: z.boolean().optional(),
  addedTasks: z.array(PlanTaskSchema),
  card: ActionCardSchema,
});

// Specialist schemas
export const UziSpecialistOutputSchema = z.object({
  specialist: z.literal('Uzi'),
  backlogs: z.array(z.string()),
  note: z.string(),
  checklist: z.array(z.string()),
});

export const KabirSpecialistOutputSchema = z.object({
  specialist: z.literal('Kabir'),
  pack: KabirPackSchema,
  persisted: z.boolean(),
});

export const LilicSpecialistOutputSchema = z.object({
  specialist: z.literal('Lilic'),
  topic: WeakTopicItemSchema,
  steps: z.array(z.string()),
});

// API request schemas
export const ChatHistoryItemSchema = z.object({
  role: z.enum(['user', 'assistant']),
  content: z.string().max(4000),
});

export const BhaiRequestSchema = z.object({
  studentId: PersonaIdSchema,
  query: z.string().trim().min(1).max(600),
  history: z.array(ChatHistoryItemSchema).max(16).optional().default([]),
  simulateFallback: z.boolean().optional().default(false),
});

export const StudentPatchSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('TOGGLE_TASK'),
    studentId: PersonaIdSchema,
    taskId: z.number(),
    done: z.boolean(),
  }),
  z.object({
    kind: z.literal('SCHEDULE_REVISION'),
    studentId: PersonaIdSchema,
    sub: z.string().min(1),
  }),
  z.object({
    kind: z.literal('RECORD_QUIZ'),
    studentId: PersonaIdSchema,
    sub: z.string().min(1),
    moduleName: z.string().min(1),
    score: z.number().int().min(0),
    total: z.number().int().min(1),
  }),
  z.object({
    kind: z.literal('ADD_XP'),
    studentId: PersonaIdSchema,
    amount: z.number().int().min(1).max(500),
  }),
  z.object({
    kind: z.literal('REMOVE_TASK'),
    studentId: PersonaIdSchema,
    taskId: z.number(),
  }),
  z.object({
    kind: z.literal('RESET_PLAN'),
    studentId: PersonaIdSchema,
  }),
]);
