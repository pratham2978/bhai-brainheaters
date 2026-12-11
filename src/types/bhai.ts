export type PersonaId = 'rohan' | 'priya' | 'arjun';

export type MaterialTuple = [
  type: string,
  done: number,
  total: number,
  unit: string,
];

export interface ModuleScore {
  name: string;
  quiz: number;
  lab: number | null;
}

export interface Subject {
  code: string;
  name: string;
  mats: MaterialTuple[];
  modules: ModuleScore[];
}

export interface PlutoNote {
  sub: string;
  title: string;
  ago: number;
  body: string;
}

export interface KabirPack {
  sub: string;
  title: string;
  type: string;
  qs: string[];
}

export interface LilicDoubt {
  sub: string;
  q: string;
  ago: number;
}

export interface PlanTask {
  id: number;
  title: string;
  day: number;
  sub: string;
  done: boolean;
  block?: string;
  xp?: boolean;
}

export interface StudentProfile {
  name: string;
  tag: string;
  exam: {
    sub: string;
    days: number;
  };
  hours: [number, number];
  streak: number;
  atkt: string[];
  subs: Subject[];
  notes: PlutoNote[];
  packs: KabirPack[];
  doubts: LilicDoubt[];
  plan: PlanTask[];
  xp?: number;
}

export type StudentDatabase = Record<PersonaId, StudentProfile>;

export type ToolName =
  | 'get_student_progress'
  | 'get_weak_topics'
  | 'get_agent_artifacts'
  | 'get_study_plan'
  | 'ask_uzi'
  | 'ask_kabir'
  | 'ask_lilic';

export type IntentType =
  | 'rules'
  | 'kabir'
  | 'lilic'
  | 'artifacts'
  | 'weak'
  | 'howmuch'
  | 'atkt'
  | 'plan'
  | 'what'
  | 'help';

export interface RouteResult {
  intent: IntentType;
  subject: string | undefined;
  tools: ToolName[];
}

export interface MaterialProgress {
  type: string;
  pct: number;
  left: number;
  unit: string;
  done: number;
  total: number;
}

export interface StudentProgressOutput {
  studyHours: [number, number];
  streak: number;
  subjects: {
    subject: string;
    materials: MaterialProgress[];
  }[];
}

export interface WeakTopicItem {
  subject: string;
  module: string;
  quiz: number;
  lab: number | null;
  score: number;
}

export interface WeakTopicsOutput {
  weakest: WeakTopicItem[];
}

export interface AgentArtifactsOutput {
  pluto: PlutoNote[];
  kabir: KabirPack[];
  lilic: LilicDoubt[];
}

export interface StudyPlanOutput {
  exam: { sub: string; days: number };
  overdue: PlanTask[];
  upcoming: PlanTask[];
}

export interface UziOutput {
  backlogs: string[];
  note: string;
  checklist: string[];
}

export interface LilicOutput {
  topic: WeakTopicItem;
  steps: string[];
}

export interface ToolOutputs {
  get_student_progress?: StudentProgressOutput;
  get_weak_topics?: WeakTopicsOutput;
  get_agent_artifacts?: AgentArtifactsOutput;
  get_study_plan?: StudyPlanOutput;
  ask_uzi?: UziOutput;
  ask_kabir?: KabirPack;
  ask_lilic?: LilicOutput;
}

export type ActionCard =
  | { type: 'SCHEDULE_REVISION'; label: string; sub: string }
  | { type: 'OPEN_PLUTO_NOTE'; label: string; title: string }
  | { type: 'OPEN_KABIR_PACK'; label: string; title: string }
  | { type: 'ASK_UZI_RULE'; label: string }
  | { type: 'START_QUIZ'; label: string; sub: string; module: string };

export interface ToolCallTrace {
  name: ToolName;
  args: Record<string, string | undefined>;
  latencyMs: number;
  output: unknown;
}

export interface TraceData {
  toolsCalled: ToolCallTrace[];
  totalLatencyMs: number;
  tokenUsage: {
    input: number;
    output: number;
  };
  estimatedCostUsd: number;
  fallbackTriggered: boolean;
  cacheHit: boolean;
  model: string;
  specialistsConsulted?: string[];
  zodValidated?: boolean;
  groundingVerified?: boolean;
  ungroundedNumbers?: string[];
}

export interface PillItem {
  id: string;
  text: string;
  status: 'run' | 'done' | 'warn';
}

export interface ChatMessage {
  id: string;
  role: 'me' | 'bhai';
  text?: string;
  html?: string;
  pills?: PillItem[];
  cards?: ActionCard[];
  trace?: TraceData;
  streaming?: boolean;
  ownerId: PersonaId;
}

export type QuizQuestion = [
  question: string,
  options: [string, string, string],
  correctIndex: number,
];

export type OrbState = '' | 'live' | 'used';

export interface OrbConfig {
  name: string;
  tool: ToolName | 'pluto';
  icon: string;
  col: string;
  job: string;
}

export type ModalState =
  | { kind: 'closed' }
  | { kind: 'info'; title?: string; message: string }
  | { kind: 'pluto'; note: PlutoNote }
  | { kind: 'kabir'; pack: KabirPack }
  | { kind: 'quiz'; sub: string; moduleName: string }
  | { kind: 'trace'; trace: TraceData }
  | { kind: 'viva'; questions: string[]; ownerId: PersonaId }
  | { kind: 'panic' }
  | { kind: 'wheel' }
  | { kind: 'palette' };
