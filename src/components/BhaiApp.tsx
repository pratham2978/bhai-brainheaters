'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AgentStage3D } from '@/components/AgentStage3D';
import { ChatPanel } from '@/components/ChatPanel';
import { Header } from '@/components/Header';
import { ModalDialog } from '@/components/ModalDialog';
import { SidePanel } from '@/components/SidePanel';
import { AGENT_ORBS, SEED, STORAGE_KEY, TOOL_LABELS } from '@/data/seed';
import {
  burst,
  confetti,
  flyTasks,
  paperPlane,
  showToast,
  slamStamp,
} from '@/lib/effects';
import {
  buildIcsContent,
  cloneDeep,
  composeAnswer,
  getExamSubject,
  getLevel,
  getWeakTopics,
  routeQuery,
  runTool,
} from '@/lib/orchestrator';
import type {
  ActionCard,
  ChatMessage,
  ModalState,
  OrbState,
  PersonaId,
  PillItem,
  StudentDatabase,
  ToolCallTrace,
  ToolOutputs,
  TraceData,
} from '@/types/bhai';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface CacheEntry {
  html: string;
  cards: ActionCard[];
  tools: ToolCallTrace[];
  at: number;
}

function makeHelloMessage(db: StudentDatabase, id: PersonaId): ChatMessage {
  const p = db[id];
  const examSub = getExamSubject(p);
  return {
    id: `hello-${id}`,
    role: 'bhai',
    ownerId: id,
    html: `<h3>Aur ${p.name}, kya haal?</h3><p>${p.exam.days} din mein ${examSub.name} hai. Neeche se koi sawaal utha ya khud pooch.</p>`,
  };
}

export function BhaiApp() {
  const [db, setDb] = useState<StudentDatabase>(() => cloneDeep(SEED));
  const [pid, setPid] = useState<PersonaId>('rohan');
  const [ver, setVer] = useState(0);
  const [busy, setBusy] = useState(false);
  const [freshTaskIds, setFreshTaskIds] = useState<number[]>([]);
  const [failPrimary, setFailPrimary] = useState(false);
  const [fullView, setFullView] = useState(false);
  const [showIntro, setShowIntro] = useState(true);

  const [chats, setChats] = useState<Record<PersonaId, ChatMessage[]>>(() => ({
    rohan: [makeHelloMessage(SEED, 'rohan')],
    priya: [makeHelloMessage(SEED, 'priya')],
    arjun: [makeHelloMessage(SEED, 'arjun')],
  }));

  const [orbStates, setOrbStates] = useState<Record<string, OrbState>>({});
  const [activeTool, setActiveTool] = useState<string | null>(null);
  const [modal, setModal] = useState<ModalState>({ kind: 'closed' });

  // Mascot state
  const [mascotMood, setMascotMood] = useState<'' | 'think' | 'party'>('');
  const [mascotSay, setMascotSay] = useState<string | null>(null);
  const sayTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Focus timer state
  const [focusLeft, setFocusLeft] = useState(1500);
  const [focusRunning, setFocusRunning] = useState(false);

  // Refs for async orchestration
  const dbRef = useRef(db);
  const pidRef = useRef(pid);
  const verRef = useRef(ver);
  const busyRef = useRef(busy);
  const failRef = useRef(failPrimary);
  const fullViewRef = useRef(fullView);
  const touringRef = useRef(false);
  const cacheRef = useRef<Map<string, CacheEntry>>(new Map());

  useEffect(() => {
    dbRef.current = db;
    pidRef.current = pid;
    verRef.current = ver;
    busyRef.current = busy;
    failRef.current = failPrimary;
    fullViewRef.current = fullView;
  }, [db, pid, ver, busy, failPrimary, fullView]);

  // Hydrate from localStorage on mount
  useEffect(() => {
    queueMicrotask(() => {
      try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw) as {
            db?: StudentDatabase;
            pid?: PersonaId;
          };
          if (parsed.db && parsed.pid && parsed.db[parsed.pid]) {
            setDb(parsed.db);
            setPid(parsed.pid);
            setChats({
              rohan: [makeHelloMessage(parsed.db, 'rohan')],
              priya: [makeHelloMessage(parsed.db, 'priya')],
              arjun: [makeHelloMessage(parsed.db, 'arjun')],
            });
          }
        }
      } catch {
        // ignore invalid storage
      }
    });

    const introTimer = setTimeout(() => setShowIntro(false), 1900);
    return () => clearTimeout(introTimer);
  }, []);

  // Global spark burst on .chunk click
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('.chunk') && e.clientX) {
        burst(e.clientX, e.clientY);
      }
    };
    window.addEventListener('click', onClick, true);
    return () => window.removeEventListener('click', onClick, true);
  }, []);

  // Focus timer interval
  useEffect(() => {
    if (!focusRunning) return;
    const id = setInterval(() => {
      setFocusLeft((prev) => {
        if (prev <= 1) {
          setFocusRunning(false);
          confetti();
          return 1500;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(id);
  }, [focusRunning]);

  const persist = useCallback((nextDb: StudentDatabase, nextPid: PersonaId) => {
    setVer((v) => v + 1);
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ db: nextDb, pid: nextPid }),
      );
    } catch {
      // ignore quota errors
    }
  }, []);

  const triggerMascot = useCallback(
    (text: string, mood: '' | 'think' | 'party' = '') => {
      setMascotMood('');
      requestAnimationFrame(() => setMascotMood(mood));
      setMascotSay(text);
      if (sayTimerRef.current) clearTimeout(sayTimerRef.current);
      sayTimerRef.current = setTimeout(() => setMascotSay(null), 1800);
    },
    [],
  );

  const addXP = useCallback(
    (amount: number, targetId: PersonaId = pidRef.current) => {
      setDb((prev) => {
        const current = prev[targetId];
        const beforeLvl = getLevel(current.xp ?? 0);
        const nextXp = (current.xp ?? 0) + amount;
        const afterLvl = getLevel(nextXp);
        const nextDb: StudentDatabase = {
          ...prev,
          [targetId]: { ...current, xp: nextXp },
        };
        persist(nextDb, pidRef.current);
        showToast(
          afterLvl > beforeLvl
            ? `Level up! Level ${afterLvl}`
            : `+${amount} XP`,
        );
        if (afterLvl > beforeLvl) confetti();
        return nextDb;
      });
    },
    [persist],
  );

  const lightOrbs = useCallback((toolName: string, state: OrbState) => {
    setOrbStates((prev) => {
      const next = { ...prev };
      AGENT_ORBS.forEach((o) => {
        if (
          o.tool === toolName ||
          (toolName === 'get_agent_artifacts' && o.tool === 'pluto')
        ) {
          next[o.name] = state;
        }
      });
      return next;
    });
    setActiveTool(state === 'live' ? toolName : null);
  }, []);

  const darkenOrbs = useCallback(() => {
    setOrbStates({});
    setActiveTool(null);
  }, []);

  const streamHtmlIntoMessage = useCallback(
    async (targetPid: PersonaId, msgId: string, fullHtml: string) => {
      const tpl = document.createElement('template');
      tpl.innerHTML = fullHtml;
      const container = document.createElement('div');

      const updateMsg = (streaming: boolean) => {
        const snapshot = container.innerHTML;
        setChats((prev) => ({
          ...prev,
          [targetPid]: prev[targetPid].map((m) =>
            m.id === msgId ? { ...m, html: snapshot, streaming } : m,
          ),
        }));
      };

      const walk = async (from: Node, to: Node) => {
        for (const n of Array.from(from.childNodes)) {
          if (n.nodeType === Node.TEXT_NODE) {
            const textNode = document.createTextNode('');
            to.appendChild(textNode);
            const words = (n.textContent ?? '').split(/(\s+)/);
            for (const w of words) {
              textNode.textContent += w;
              if (w.trim()) {
                updateMsg(true);
                await wait(14);
              }
            }
          } else if (n.nodeType === Node.ELEMENT_NODE) {
            const cloneEl = (n as Element).cloneNode(false);
            to.appendChild(cloneEl);
            await walk(n, cloneEl);
          }
        }
      };

      await walk(tpl.content, container);
      updateMsg(false);
    },
    [],
  );

  const ask = useCallback(
    async (q: string) => {
      if (busyRef.current || !q.trim()) return;
      paperPlane();
      triggerMascot('Soch raha hoon...', 'think');
      setBusy(true);
      busyRef.current = true;
      darkenOrbs();

      const t0 = performance.now();
      const currentId = pidRef.current;
      const currentDb = dbRef.current;
      const profile = currentDb[currentId];

      const userMsgId = `me-${Date.now()}-${Math.random()}`;
      const bhaiMsgId = `bhai-${Date.now()}-${Math.random()}`;

      setChats((prev) => ({
        ...prev,
        [currentId]: [
          ...prev[currentId],
          { id: userMsgId, role: 'me', text: q, ownerId: currentId },
          {
            id: bhaiMsgId,
            role: 'bhai',
            ownerId: currentId,
            pills: [],
            html: '',
            streaming: true,
          },
        ],
      }));

      const addOrUpdatePill = (pill: PillItem) => {
        setChats((prev) => ({
          ...prev,
          [currentId]: prev[currentId].map((m) => {
            if (m.id !== bhaiMsgId) return m;
            const existing = m.pills ?? [];
            const idx = existing.findIndex((x) => x.id === pill.id);
            const nextPills =
              idx >= 0
                ? existing.map((x, i) => (i === idx ? pill : x))
                : [...existing, pill];
            return { ...m, pills: nextPills };
          }),
        }));
      };

      const route = routeQuery(q, profile);
      const cacheKey = [currentId, q.trim().toLowerCase(), verRef.current].join(
        '|',
      );
      const hit = cacheRef.current.get(cacheKey);

      const trace: TraceData = {
        toolsCalled: [],
        totalLatencyMs: 0,
        tokenUsage: { input: 0, output: 0 },
        estimatedCostUsd: 0,
        fallbackTriggered: false,
        cacheHit: false,
        model: 'primary-model (simulated)',
      };

      let finalHtml = '';
      let finalCards: ActionCard[] = [];

      if (hit && Date.now() - hit.at < 60000) {
        finalHtml = hit.html;
        finalCards = hit.cards;
        trace.cacheHit = true;
        trace.model = 'cache';
        trace.toolsCalled = cloneDeep(hit.tools);
        addOrUpdatePill({
          id: 'cache',
          text: 'Cache hit, same sawaal same data',
          status: 'done',
        });
      } else {
        const out: ToolOutputs = {};
        for (const name of route.tools) {
          const args: Record<string, string | undefined> =
            name === 'get_study_plan'
              ? { id: currentId, range: '3days' }
              : {
                  id: currentId,
                  ...(route.subject && name !== 'ask_uzi'
                    ? { subject: route.subject }
                    : {}),
                };
          const pillId = `tool-${name}`;
          addOrUpdatePill({
            id: pillId,
            text: TOOL_LABELS[name],
            status: 'run',
          });
          const sTime = performance.now();
          lightOrbs(name, 'live');
          await wait(900);

          const toolRes = runTool(name, dbRef.current, currentId, route.subject);
          (out as Record<string, unknown>)[name] = toolRes;
          lightOrbs(name, 'used');
          addOrUpdatePill({
            id: pillId,
            text: TOOL_LABELS[name],
            status: 'done',
          });

          trace.toolsCalled.push({
            name,
            args,
            latencyMs: Math.round(performance.now() - sTime),
            output: cloneDeep(toolRes),
          });
        }

        if (failRef.current) {
          const failPillId = 'fallback';
          addOrUpdatePill({
            id: failPillId,
            text: 'Primary model ko call kar raha hai',
            status: 'run',
          });
          await wait(1500);
          addOrUpdatePill({
            id: failPillId,
            text: 'Primary timeout (1.5 s), fallback model chalu',
            status: 'warn',
          });
          trace.fallbackTriggered = true;
          trace.model = 'fallback-model (simulated)';
          await wait(300);
        }

        const composed = composeAnswer(route, out, dbRef.current[currentId]);
        finalHtml = composed.html;
        finalCards = composed.cards;

        if (composed.newPack) {
          const newPack = composed.newPack;
          setDb((prev) => {
            const target = prev[currentId];
            if (target.packs.some((x) => x.title === newPack.title)) return prev;
            const nextDb: StudentDatabase = {
              ...prev,
              [currentId]: { ...target, packs: [...target.packs, newPack] },
            };
            persist(nextDb, pidRef.current);
            return nextDb;
          });
        }

        trace.tokenUsage = {
          input: Math.ceil((q.length + JSON.stringify(out).length) / 4),
          output: Math.ceil(finalHtml.length / 4),
        };
        trace.estimatedCostUsd = +(
          (trace.tokenUsage.input * 0.15 + trace.tokenUsage.output * 0.6) /
          1e6
        ).toFixed(6);
      }

      addOrUpdatePill({
        id: 'writing',
        text: 'Jawab likh raha hai',
        status: 'done',
      });

      await streamHtmlIntoMessage(currentId, bhaiMsgId, finalHtml);

      trace.totalLatencyMs = Math.round(performance.now() - t0);
      if (!trace.cacheHit) {
        cacheRef.current.set(cacheKey, {
          html: finalHtml,
          cards: finalCards,
          tools: trace.toolsCalled,
          at: Date.now(),
        });
      }

      setChats((prev) => ({
        ...prev,
        [currentId]: prev[currentId].map((m) =>
          m.id === bhaiMsgId
            ? { ...m, cards: finalCards, trace, streaming: false }
            : m,
        ),
      }));

      setBusy(false);
      busyRef.current = false;
      triggerMascot('Ye le bhai!', 'party');
    },
    [darkenOrbs, lightOrbs, persist, streamHtmlIntoMessage, triggerMascot],
  );

  const handleAction = useCallback(
    (card: ActionCard, ownerId: PersonaId, btnEl: HTMLElement | null) => {
      const targetProfile = dbRef.current[ownerId];
      if (ownerId !== pidRef.current) {
        setModal({
          kind: 'info',
          message: `Ye card ${targetProfile.name} ka hai. Pehle ${targetProfile.name} pe switch karo.`,
        });
        return;
      }

      if (card.type === 'SCHEDULE_REVISION') {
        if (
          targetProfile.plan.some((t) => t.block === card.sub && !t.done)
        ) {
          if (btnEl) btnEl.textContent = 'Plan pehle se added hai';
          return;
        }

        const weak = getWeakTopics(dbRef.current, ownerId, card.sub).weakest;
        const n =
          targetProfile.exam.sub === card.sub
            ? Math.min(3, targetProfile.exam.days)
            : 3;
        const titles = [
          `${card.sub} ${weak[0]?.module ?? 'Module 1'}: theory + 10 questions`,
          `${card.sub} ${(weak[1] ?? weak[0])?.module ?? 'Module 2'}: BH Notes`,
          `${card.sub}: timed PYQ + VIVA IMPs`,
        ].slice(0, n);

        const now = Date.now();
        const newTasks = titles.map((title, i) => ({
          id: now + i,
          title,
          day: i,
          sub: card.sub,
          done: false,
          block: card.sub,
        }));

        setFreshTaskIds(newTasks.map((t) => t.id));
        setDb((prev) => {
          const nextDb: StudentDatabase = {
            ...prev,
            [ownerId]: {
              ...prev[ownerId],
              plan: [...prev[ownerId].plan, ...newTasks],
            },
          };
          persist(nextDb, pidRef.current);
          return nextDb;
        });

        if (btnEl) btnEl.textContent = `✓ ${titles.length} tasks add ho gaye`;
        flyTasks(btnEl, titles.length);
        confetti();
        slamStamp('PLAN SET!');
        triggerMascot('Ab lag ja!', 'party');
        document
          .getElementById('plan')
          ?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      } else if (card.type === 'OPEN_PLUTO_NOTE') {
        const note = targetProfile.notes.find((x) => x.title === card.title);
        if (note) setModal({ kind: 'pluto', note });
      } else if (card.type === 'OPEN_KABIR_PACK') {
        const pack = targetProfile.packs.find((x) => x.title === card.title);
        if (pack) setModal({ kind: 'kabir', pack });
      } else if (card.type === 'ASK_UZI_RULE') {
        void ask('Am I eligible, and what are the ATKT passing rules?');
      } else if (card.type === 'START_QUIZ') {
        setModal({ kind: 'quiz', sub: card.sub, moduleName: card.module });
      }
    },
    [ask, persist, triggerMascot],
  );

  const handleSwitchPersona = useCallback(
    (nextId: PersonaId) => {
      if (busyRef.current) return;
      setPid(nextId);
      setFreshTaskIds([]);
      persist(dbRef.current, nextId);
      darkenOrbs();
    },
    [darkenOrbs, persist],
  );

  const handleReset = useCallback(() => {
    if (busyRef.current) return;
    const freshDb = cloneDeep(SEED);
    setDb(freshDb);
    setFreshTaskIds([]);
    cacheRef.current.clear();
    persist(freshDb, pidRef.current);
    darkenOrbs();
    setChats({
      rohan: [makeHelloMessage(freshDb, 'rohan')],
      priya: [makeHelloMessage(freshDb, 'priya')],
      arjun: [makeHelloMessage(freshDb, 'arjun')],
    });
  }, [darkenOrbs, persist]);

  const handleExportIcs = useCallback(() => {
    const content = buildIcsContent(dbRef.current[pidRef.current], pidRef.current);
    if (!content) {
      showToast('Koi pending task nahi');
      return;
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([content], { type: 'text/calendar' }));
    a.download = `bhai-${pidRef.current}-plan.ics`;
    a.click();
  }, []);

  const handleOpenViva = useCallback(() => {
    const currentId = pidRef.current;
    const qs = dbRef.current[currentId].packs
      .flatMap((k) => k.qs)
      .sort(() => Math.random() - 0.5)
      .slice(0, 5);
    setModal({ kind: 'viva', questions: qs, ownerId: currentId });
  }, []);

  const handleOpenWheel = useCallback(() => {
    if (busyRef.current) {
      showToast('Bhai jawab de raha hai, ek second');
      return;
    }
    setModal({ kind: 'wheel' });
  }, []);

  const handleTour = useCallback(async () => {
    if (touringRef.current || busyRef.current) return;
    touringRef.current = true;
    try {
      setModal({ kind: 'closed' });
      if (pidRef.current !== 'rohan') {
        handleSwitchPersona('rohan');
      }
      triggerMascot('Demo: Rohan ka OS ATKT');
      await wait(1200);
      setFullView(true);
      const runPromise = ask('How can I clear my ATKT in Operating Systems?');
      await wait(5600);
      if (fullViewRef.current) setFullView(false);
      await runPromise;
      triggerMascot('Ek click mein plan');
      await wait(1200);
      const cards = document.querySelectorAll('#chat .cards');
      const lastCardBtn = cards[cards.length - 1]?.querySelector('button');
      if (lastCardBtn instanceof HTMLElement) lastCardBtn.click();
      await wait(2600);
      triggerMascot('Aur har step ka trace');
      await wait(900);
      const traceBtns = document.querySelectorAll('#chat .tracebtn');
      const lastTraceBtn = traceBtns[traceBtns.length - 1];
      if (lastTraceBtn instanceof HTMLElement) lastTraceBtn.click();
    } finally {
      touringRef.current = false;
    }
  }, [ask, handleSwitchPersona, triggerMascot]);

  // Ctrl+K / Cmd+K shortcut
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setModal({ kind: 'palette' });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const profile = db[pid];
  const examSub = getExamSubject(profile);
  const starters = useMemo(() => {
    const n = examSub.name;
    const atktSub =
      profile.subs.find((x) => profile.atkt.includes(x.code)) ?? examSub;
    return [
      `Plan my next 3 days for ${n}`,
      `What should I study for ${n}?`,
      `How much should I study for ${n}?`,
      profile.atkt.includes(examSub.code)
        ? `How can I clear my ATKT in ${n}?`
        : `How can I clear my ATKT in ${atktSub.name}?`,
      'Where am I weak right now and what should I fix first?',
      `What notes or Kabir packs have I already made for ${n}?`,
    ];
  }, [examSub, profile]);

  const addedPlanBlocks = useMemo(() => {
    const blocks: string[] = [];
    (Object.keys(db) as PersonaId[]).forEach((id) => {
      db[id].plan.forEach((t) => {
        if (t.block && !t.done) blocks.push(`${id}:${t.block}`);
      });
    });
    return blocks;
  }, [db]);

  return (
    <>
      {showIntro && (
        <div
          id="intro"
          aria-hidden="true"
          onClick={() => setShowIntro(false)}
        >
          <b>Bhai!</b>
        </div>
      )}
      <div className="stripe" />
      <Header
        db={db}
        pid={pid}
        busy={busy}
        mascotMood={mascotMood}
        mascotSay={mascotSay}
        onMascotSay={triggerMascot}
        onSwitchPersona={handleSwitchPersona}
        onOpenPalette={() => setModal({ kind: 'palette' })}
        onStartTour={() => void handleTour()}
        onOpenWheel={handleOpenWheel}
      />

      <main>
        <div className="panel">
          <AgentStage3D
            orbStates={orbStates}
            activeTool={activeTool}
            busy={busy}
            fullView={fullView}
            onToggleFullView={() => setFullView((v) => !v)}
          />
          <ChatPanel
            messages={chats[pid]}
            starters={starters}
            busy={busy}
            failPrimary={failPrimary}
            addedPlanBlocks={addedPlanBlocks}
            onToggleFailPrimary={setFailPrimary}
            onAsk={(q) => void ask(q)}
            onAction={handleAction}
            onShowTrace={(trace) => setModal({ kind: 'trace', trace })}
            onReset={handleReset}
          />
        </div>

        <SidePanel
          db={db}
          pid={pid}
          freshTaskIds={freshTaskIds}
          focusLeft={focusLeft}
          focusRunning={focusRunning}
          onToggleTask={(taskId, checked) => {
            setFreshTaskIds([]);
            const target = dbRef.current[pidRef.current];
            const task = target.plan.find((t) => t.id === taskId);
            const firstReward = Boolean(task && checked && !task.xp);
            setDb((prev) => {
              const cur = prev[pidRef.current];
              const nextDb: StudentDatabase = {
                ...prev,
                [pidRef.current]: {
                  ...cur,
                  plan: cur.plan.map((t) =>
                    t.id === taskId
                      ? { ...t, done: checked, xp: t.xp || firstReward }
                      : t,
                  ),
                },
              };
              persist(nextDb, pidRef.current);
              return nextDb;
            });
            if (checked) confetti();
            if (firstReward) addXP(50);
          }}
          onOpenArtifact={(card) => handleAction(card, pid, null)}
          onToggleFocus={() => setFocusRunning((r) => !r)}
          onOpenPanic={() => setModal({ kind: 'panic' })}
          onOpenViva={handleOpenViva}
          onExportIcs={handleExportIcs}
        />
      </main>

      <ModalDialog
        modal={modal}
        db={db}
        pid={pid}
        busy={busy}
        starters={starters}
        onClose={() => setModal({ kind: 'closed' })}
        onQuizComplete={(code, moduleName, score, total) => {
          const curProfile = dbRef.current[pidRef.current];
          const subObj = curProfile.subs.find((s) => s.code === code);
          const modObj = subObj?.modules.find((m) => m.name === moduleName);
          if (!modObj) return null;
          const oldScore = modObj.quiz;
          const newScore = Math.round((score / total) * 100);
          setDb((prev) => {
            const p = prev[pidRef.current];
            const nextDb: StudentDatabase = {
              ...prev,
              [pidRef.current]: {
                ...p,
                subs: p.subs.map((s) =>
                  s.code !== code
                    ? s
                    : {
                        ...s,
                        modules: s.modules.map((m) =>
                          m.name !== moduleName ? m : { ...m, quiz: newScore },
                        ),
                      },
                ),
              },
            };
            persist(nextDb, pidRef.current);
            return nextDb;
          });
          if (score > 0) addXP(score * 20);
          if (score === total) confetti();
          return { oldScore, newScore };
        }}
        onVivaComplete={(okCount, ownerId) => {
          if (okCount > 0) addXP(okCount * 10, ownerId);
        }}
        onAsk={(q) => void ask(q)}
        onSwitchPersona={handleSwitchPersona}
        onOpenPanic={() => setModal({ kind: 'panic' })}
        onOpenViva={handleOpenViva}
        onExportIcs={handleExportIcs}
        onStartQuiz={(sub, moduleName) =>
          setModal({ kind: 'quiz', sub, moduleName })
        }
      />
    </>
  );
}
