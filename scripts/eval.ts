import assert from 'node:assert/strict';
import { runBhaiOrchestration } from '@/lib/agent/orchestrator';
import { resetDb } from '@/lib/agent/store';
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
    mustInclude: ['42%', '18 pages left', '30%', "Banker's Algorithm", 'Deadlocks QBank'],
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

async function main() {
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

  // Test short-TTL cache hit on repeat query at the current DB version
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
  assert.equal(cachedRepeat.trace.cacheHit, true, 'Expected cacheHit=true on repeat query');
  console.log('PASS  Short-TTL cache hit verified (cacheHit=true)');

  // Reset DB back to clean seed after eval
  await resetDb();
  console.log(`\nAll ${passed}/${EVAL_CASES.length} prompt evals + cache assertion passed!`);
}

main().catch((err) => {
  console.error('EVAL FAILED:', err);
  process.exit(1);
});
