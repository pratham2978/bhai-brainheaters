import assert from 'node:assert/strict';
import { clearResponseCache } from '@/lib/agent/cache';
import { runBhaiOrchestration } from '@/lib/agent/orchestrator';
import {
  consultKabir,
  consultLilic,
  consultUzi,
} from '@/lib/agent/specialists';
import { readDb, resetDb } from '@/lib/agent/store';
import {
  get_agent_artifacts,
  get_student_progress,
  get_study_plan,
  get_weak_topics,
  mutate_study_plan_or_recommend_action,
} from '@/lib/agent/tools';
import type { PersonaId } from '@/types/bhai';

interface EvalCase {
  name: string;
  studentId: PersonaId;
  query: string;
  expectedTools: string[];
  mustInclude: string[];
  mustNotInclude: string[];
  simulateFallback?: boolean;
}

const EVAL_CASES: EvalCase[] = [
  {
    name: '1. Rohan OS ATKT recovery + Uzi handoff',
    studentId: 'rohan',
    query: 'How can I clear my ATKT in Operating Systems?',
    expectedTools: [
      'get_student_progress',
      'get_weak_topics',
      'get_agent_artifacts',
      'get_study_plan',
      'ask_uzi',
    ],
    mustInclude: [
      '42%',
      '18 pages left',
      '30%',
      "Banker's Algorithm",
      'Deadlocks QBank',
    ],
    mustNotInclude: ['AVL Rotations', 'Dynamic Programming'],
  },
  {
    name: '2. Rohan cross-subject weakness ranking',
    studentId: 'rohan',
    query: 'Where am I weak right now and what should I fix first?',
    expectedTools: ['get_weak_topics', 'get_student_progress', 'get_study_plan'],
    mustInclude: ['M3: Deadlocks', '30%', 'M4: Memory Management'],
    mustNotInclude: ['Graphs PYQ Pack', 'Maths IV Formula List'],
  },
  {
    name: '3. Rohan existing Pluto/Kabir/Lilic artifacts lookup',
    studentId: 'rohan',
    query: 'What notes or Kabir packs have I already made for Operating Systems?',
    expectedTools: ['get_agent_artifacts'],
    mustInclude: ["Banker's Algorithm", 'Deadlocks QBank', 'circular wait'],
    mustNotInclude: ['AVL Rotations'],
  },
  {
    name: '4. Priya 3-day exam week plan for Data Structures',
    studentId: 'priya',
    query: 'Plan my next 3 days for Data Structures',
    expectedTools: [
      'get_student_progress',
      'get_weak_topics',
      'get_agent_artifacts',
      'get_study_plan',
    ],
    mustInclude: ['M4: Graphs', 'AVL Rotations', 'Graphs PYQ Pack'],
    mustNotInclude: ["Banker's Algorithm", 'Deadlocks QBank'],
  },
  {
    name: '5. Priya how much study time remaining for DBMS',
    studentId: 'priya',
    query: 'How much should I study for DBMS?',
    expectedTools: ['get_student_progress', 'get_study_plan'],
    mustInclude: ['55%', '25 pages left', '17 of 20'],
    mustNotInclude: ['Rohan', 'Arjun'],
  },
  {
    name: '6. Arjun university/ATKT eligibility rules via Uzi',
    studentId: 'arjun',
    query: 'Am I eligible if I have 2 ATKTs, what are the passing rules?',
    expectedTools: ['get_student_progress', 'ask_uzi'],
    mustInclude: ['Uzi', '2', 'AOA, M4', 'Internal and external'],
    mustNotInclude: ["Banker's Algorithm"],
  },
  {
    name: '7. Arjun Kabir QBank generation specialist handoff',
    studentId: 'arjun',
    query: 'Generate a new QBank for Analysis of Algorithms',
    expectedTools: ['get_weak_topics', 'get_agent_artifacts', 'ask_kabir'],
    mustInclude: ['Kabir', 'Dynamic Programming IMP pack'],
    mustNotInclude: ['AVL Rotations'],
  },
  {
    name: '8. Rohan Lilic concept doubt breakdown + simulated fallback',
    studentId: 'rohan',
    query: 'Explain Deadlocks concept in Operating Systems',
    expectedTools: ['get_weak_topics', 'get_agent_artifacts', 'ask_lilic'],
    mustInclude: ['Lilic', 'M3: Deadlocks', '30%'],
    mustNotInclude: ['AVL Rotations'],
    simulateFallback: true,
  },
];

async function verifyZodContracts(): Promise<void> {
  await assert.rejects(
    () =>
      get_student_progress({
        studentId: 'unknown' as PersonaId,
      }),
    'Invalid studentId must be rejected by Zod',
  );

  await assert.rejects(
    () =>
      get_study_plan({
        studentId: 'rohan',
        range: 'month' as 'today',
      }),
    'Invalid study plan range must be rejected by Zod',
  );

  const prog = await get_student_progress({ studentId: 'rohan', subject: 'OS' });
  assert.equal(prog.subjects[0]?.materials[0]?.pct, 42);

  const weak = await get_weak_topics({ studentId: 'rohan', subject: 'OS' });
  assert.equal(weak.weakest[0]?.module, 'M3: Deadlocks');

  const art = await get_agent_artifacts({ studentId: 'rohan', subject: 'OS' });
  assert.equal(art.pluto[0]?.title, "Banker's Algorithm");

  const plan = await get_study_plan({ studentId: 'rohan', range: '3days' });
  assert.equal(plan.overdue.length, 1);

  const mutation = await mutate_study_plan_or_recommend_action({
    studentId: 'rohan',
    mode: 'persist',
    action: {
      type: 'SCHEDULE_REVISION',
      label: 'Add 3-Day OS ATKT Recovery Plan',
      sub: 'OS',
    },
  });
  assert.equal(mutation.persisted, true);
  assert.equal(mutation.addedTasks.length, 3);

  const reloaded = await readDb();
  assert.ok(
    reloaded.rohan.plan.length === 5,
    'Persisted plan mutation must survive re-read from store',
  );

  const uzi = await consultUzi('arjun');
  assert.equal(uzi.specialist, 'Uzi');
  const kabir = await consultKabir('arjun', 'AOA', false);
  assert.equal(kabir.specialist, 'Kabir');
  const lilic = await consultLilic('rohan', 'OS');
  assert.equal(lilic.specialist, 'Lilic');

  console.log('PASS  Zod I/O contracts, store persistence, and specialist schemas verified');
}

async function main() {
  const runLive = process.argv.includes('--live');
  await resetDb();
  await verifyZodContracts();
  await resetDb();

  let passed = 0;
  for (const tc of EVAL_CASES) {
    const result = await runBhaiOrchestration({
      studentId: tc.studentId,
      query: tc.query,
      simulateFallback: tc.simulateFallback ?? false,
      skipToolDelay: true,
      skipExternalLlm: true,
    });

    const calledNames = result.trace.toolsCalled.map((t) => t.name);
    for (const expected of tc.expectedTools) {
      assert.ok(
        calledNames.includes(expected as never),
        `[${tc.name}] Expected tool "${expected}" not called. Called: ${calledNames.join(', ')}`,
      );
    }

    const normalizedHtml = result.html.replace(/&#39;/g, "'");
    for (const phrase of tc.mustInclude) {
      assert.ok(
        normalizedHtml.includes(phrase),
        `[${tc.name}] Output missing grounded fact "${phrase}"`,
      );
    }

    for (const forbidden of tc.mustNotInclude) {
      assert.ok(
        !normalizedHtml.includes(forbidden),
        `[${tc.name}] Hallucinated / leaked cross-persona text "${forbidden}"`,
      );
    }

    assert.equal(
      result.trace.groundingVerified,
      true,
      `[${tc.name}] Expected groundingVerified=true`,
    );

    if (tc.simulateFallback) {
      assert.equal(
        result.trace.fallbackTriggered,
        true,
        `[${tc.name}] Expected fallbackTriggered=true`,
      );
    }

    passed++;
    console.log(
      `PASS  ${tc.name} | tools=[${calledNames.join(', ')}] | fallback=${result.trace.fallbackTriggered}`,
    );
  }

  // Test short-TTL cache hit on repeat telemetry query
  await runBhaiOrchestration({
    studentId: 'rohan',
    query: 'Where am I weak right now and what should I fix first?',
    skipToolDelay: true,
    skipExternalLlm: true,
  });
  const cachedRepeat = await runBhaiOrchestration({
    studentId: 'rohan',
    query: 'Where am I weak right now and what should I fix first?',
    skipToolDelay: true,
    skipExternalLlm: true,
  });
  assert.equal(
    cachedRepeat.trace.cacheHit,
    true,
    'Expected cacheHit=true on repeat query',
  );
  console.log('PASS  Short-TTL cache hit verified (cacheHit=true)');

  if (runLive) {
    await resetDb();
    clearResponseCache();
    const liveRes = await runBhaiOrchestration({
      studentId: 'rohan',
      query: 'How can I clear my ATKT in Operating Systems?',
      skipToolDelay: true,
    });
    assert.equal(
      liveRes.trace.cacheHit,
      false,
      'Live LLM eval must bypass cache',
    );
    assert.ok(
      liveRes.trace.toolsCalled.length >= 2,
      `Live LLM should invoke multiple tools, got ${liveRes.trace.toolsCalled.length}`,
    );
    assert.ok(
      liveRes.trace.groundingVerified,
      `Live LLM output cited ungrounded numbers: ${liveRes.trace.ungroundedNumbers?.join(', ')}`,
    );
    console.log(
      `PASS  Live LLM eval (${liveRes.trace.model}) | tools=[${liveRes.trace.toolsCalled.map((t) => t.name).join(', ')}] | latency=${liveRes.trace.totalLatencyMs}ms`,
    );
  }

  await resetDb();
  console.log(
    `\nAll ${passed}/${EVAL_CASES.length} prompt evals + Zod contracts + cache assertion passed!`,
  );
}

main().catch((err) => {
  console.error('EVAL FAILED:', err);
  process.exit(1);
});
