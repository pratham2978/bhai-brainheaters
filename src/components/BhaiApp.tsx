'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AgentStage3D } from '@/components/AgentStage3D';
import { ChatPanel } from '@/components/ChatPanel';
import { Header } from '@/components/Header';
import { ModalDialog } from '@/components/ModalDialog';
import { SidePanel } from '@/components/SidePanel';
import { AGENT_ORBS, SEED } from '@/data/seed';
import type { BhaiStreamEvent } from '@/lib/agent/orchestrator';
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
  getExamSubject,
  getLevel,
} from '@/lib/orchestrator';
import type {
  ActionCard,
  ChatMessage,
  ModalState,
  OrbState,
  PersonaId,
  PillItem,
  PlanTask,
  StudentDatabase,
} from '@/types/bhai';

const PERSONA_STORAGE_KEY = 'bhai-active-persona';
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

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
  const [busy, setBusy] = useState(false);
  const [freshTaskIds, setFreshTaskIds] = useState<number[]>([]);
  const [failPrimary, setFailPrimary] = useState(false);
  const [fullView, setFullView] = useState(false);
  const [stageOpen, setStageOpen] = useState(true);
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
  const busyRef = useRef(busy);
  const failRef = useRef(failPrimary);
  const fullViewRef = useRef(fullView);
  const chatsRef = useRef(chats);
  const touringRef = useRef(false);
  const collapseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    dbRef.current = db;
    pidRef.current = pid;
    busyRef.current = busy;
    failRef.current = failPrimary;
    fullViewRef.current = fullView;
    chatsRef.current = chats;
  }, [db, pid, busy, failPrimary, fullView, chats]);

  const syncServerDb = useCallback(async (updateGreetings = false) => {
    try {
      const res = await fetch('/api/student', { cache: 'no-store' });
      if (!res.ok) return;
      const data = (await res.json()) as { db?: StudentDatabase };
      if (!data.db) return;
      setDb(data.db);
      if (updateGreetings) {
        const loadedDb = data.db;
        setChats((prev) => ({
          rohan:
            prev.rohan.length <= 1
              ? [makeHelloMessage(loadedDb, 'rohan')]
              : prev.rohan,
          priya:
            prev.priya.length <= 1
              ? [makeHelloMessage(loadedDb, 'priya')]
              : prev.priya,
          arjun:
            prev.arjun.length <= 1
              ? [makeHelloMessage(loadedDb, 'arjun')]
              : prev.arjun,
        }));
      }
    } catch {
      // Keep local seed fallback if offline
    }
  }, []);

  // Hydrate persisted DB from backend & persona preference on mount
  useEffect(() => {
    queueMicrotask(() => {
      try {
        const savedPid = localStorage.getItem(
          PERSONA_STORAGE_KEY,
        ) as PersonaId | null;
        if (savedPid && (savedPid === 'rohan' || savedPid === 'priya' || savedPid === 'arjun')) {
          setPid(savedPid);
        }
      } catch {
        // ignore storage errors
      }
      void syncServerDb(true);
    });

    const introTimer = setTimeout(() => setShowIntro(false), 1900);
    return () => clearTimeout(introTimer);
  }, [syncServerDb]);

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

  const notifyXp = useCallback((awarded: number, leveledUp: boolean, newLevel: number) => {
    if (awarded <= 0) return;
    showToast(leveledUp ? `Level up! Level ${newLevel}` : `+${awarded} XP`);
    if (leveledUp) confetti();
  }, []);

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

  const ask = useCallback(
    async (q: string) => {
      if (busyRef.current || !q.trim()) return;
      paperPlane();
      triggerMascot('Soch raha hoon...', 'think');
      if (collapseTimerRef.current) {
        clearTimeout(collapseTimerRef.current);
        collapseTimerRef.current = null;
      }
      setStageOpen(true);
      setBusy(true);
      busyRef.current = true;
      darkenOrbs();

      const currentId = pidRef.current;
      const history = chatsRef.current[currentId]
        .slice(1)
        .slice(-8)
        .map((m) => ({
          role: m.role === 'me' ? ('user' as const) : ('assistant' as const),
          content:
            m.role === 'me'
              ? (m.text ?? '')
              : (m.html ?? '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(),
        }))
        .filter((m) => m.content.length > 0);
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

      const shouldSimulateFallback =
        failRef.current ||
        /\b(simulate\s+fallback|fallback\s+test|fail\s+primary)\b/i.test(q);

      try {
        const res = await fetch('/api/bhai', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            studentId: currentId,
            query: q,
            history,
            simulateFallback: shouldSimulateFallback,
          }),
        });

        if (!res.ok || !res.body) {
          throw new Error(`API error (${res.status})`);
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        let collapsedForReply = false;
        const scheduleCollapse = () => {
          if (collapsedForReply) return;
          collapsedForReply = true;
          collapseTimerRef.current = setTimeout(() => {
            setStageOpen(false);
            collapseTimerRef.current = null;
          }, 500);
        };

        const processLine = (ev: BhaiStreamEvent) => {
          if (ev.type === 'pill') {
            addOrUpdatePill({
              id: ev.id,
              text: ev.text,
              status: ev.status,
            });
          } else if (ev.type === 'orb') {
            lightOrbs(ev.tool, ev.state);
          } else if (ev.type === 'db_dirty') {
            void syncServerDb(false);
          } else if (ev.type === 'delta') {
            scheduleCollapse();
            setChats((prev) => ({
              ...prev,
              [currentId]: prev[currentId].map((m) =>
                m.id === bhaiMsgId
                  ? { ...m, html: (m.html ?? '') + ev.chunk, streaming: true }
                  : m,
              ),
            }));
          } else if (ev.type === 'cards') {
            setChats((prev) => ({
              ...prev,
              [currentId]: prev[currentId].map((m) =>
                m.id === bhaiMsgId ? { ...m, cards: ev.cards } : m,
              ),
            }));
          } else if (ev.type === 'trace') {
            setChats((prev) => ({
              ...prev,
              [currentId]: prev[currentId].map((m) =>
                m.id === bhaiMsgId
                  ? { ...m, trace: ev.trace, streaming: false }
                  : m,
              ),
            }));
          } else if (ev.type === 'done') {
            scheduleCollapse();
            setChats((prev) => ({
              ...prev,
              [currentId]: prev[currentId].map((m) =>
                m.id === bhaiMsgId ? { ...m, streaming: false } : m,
              ),
            }));
          }
        };

        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const frames = buffer.split('\n\n');
          buffer = frames.pop() ?? '';
          for (const frame of frames) {
            const line = frame
              .split('\n')
              .find((l) => l.startsWith('data: '));
            if (!line) continue;
            const payload = JSON.parse(line.slice(6)) as BhaiStreamEvent;
            processLine(payload);
          }
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Request failed';
        addOrUpdatePill({
          id: 'api-err',
          text: `Server error: ${msg}`,
          status: 'warn',
        });
        setChats((prev) => ({
          ...prev,
          [currentId]: prev[currentId].map((m) =>
            m.id === bhaiMsgId
              ? {
                  ...m,
                  html: '<p>Backend se connection toot gaya. Phir try kar.</p>',
                  streaming: false,
                }
              : m,
          ),
        }));
      } finally {
        setBusy(false);
        busyRef.current = false;
        triggerMascot('Ye le bhai!', 'party');
      }
    },
    [darkenOrbs, lightOrbs, syncServerDb, triggerMascot],
  );

  const handleAction = useCallback(
    async (card: ActionCard, ownerId: PersonaId, btnEl: HTMLElement | null) => {
      const targetProfile = dbRef.current[ownerId];
      if (ownerId !== pidRef.current) {
        setModal({
          kind: 'info',
          message: `Ye card ${targetProfile.name} ka hai. Pehle ${targetProfile.name} pe switch karo.`,
        });
        return;
      }

      if (card.type === 'SCHEDULE_REVISION') {
        if (targetProfile.plan.some((t) => t.block === card.sub && !t.done)) {
          if (btnEl) btnEl.textContent = 'Plan pehle se added hai';
          showToast('Plan pehle se added hai — "↺ Reset plan" dabake phir add kar');
          document
            .getElementById('plan')
            ?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
          return;
        }

        try {
          const res = await fetch('/api/student', {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              kind: 'SCHEDULE_REVISION',
              studentId: ownerId,
              sub: card.sub,
            }),
          });
          if (!res.ok) throw new Error('Failed to save plan');
          const data = (await res.json()) as {
            db: StudentDatabase;
            mutation?: {
              persisted: boolean;
              alreadyExists?: boolean;
              addedTasks: PlanTask[];
            };
          };
          setDb(data.db);

          if (data.mutation?.alreadyExists) {
            if (btnEl) btnEl.textContent = 'Plan pehle se added hai';
            return;
          }

          const added = data.mutation?.addedTasks ?? [];
          setFreshTaskIds(added.map((t) => t.id));
          if (btnEl) btnEl.textContent = `✓ ${added.length} tasks add ho gaye`;
          flyTasks(btnEl, added.length);
          confetti();
          slamStamp('PLAN SET!');
          triggerMascot('Ab lag ja!', 'party');
          document
            .getElementById('plan')
            ?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        } catch {
          showToast('Plan save nahi ho paya');
        }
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
    [ask, triggerMascot],
  );

  const handleSwitchPersona = useCallback(
    (nextId: PersonaId) => {
      if (busyRef.current) return;
      if (collapseTimerRef.current) {
        clearTimeout(collapseTimerRef.current);
        collapseTimerRef.current = null;
      }
      setPid(nextId);
      setFreshTaskIds([]);
      setStageOpen(chatsRef.current[nextId].length <= 1);
      darkenOrbs();
      try {
        localStorage.setItem(PERSONA_STORAGE_KEY, nextId);
      } catch {
        // ignore storage errors
      }
    },
    [darkenOrbs],
  );

  const handleReset = useCallback(async () => {
    if (busyRef.current) return;
    if (collapseTimerRef.current) {
      clearTimeout(collapseTimerRef.current);
      collapseTimerRef.current = null;
    }
    try {
      const res = await fetch('/api/student', { method: 'POST' });
      const data = res.ok
        ? ((await res.json()) as { db: StudentDatabase })
        : { db: cloneDeep(SEED) };
      setDb(data.db);
      setFreshTaskIds([]);
      setStageOpen(true);
      darkenOrbs();
      setChats({
        rohan: [makeHelloMessage(data.db, 'rohan')],
        priya: [makeHelloMessage(data.db, 'priya')],
        arjun: [makeHelloMessage(data.db, 'arjun')],
      });
      showToast('Demo data reset!');
    } catch {
      showToast('Reset failed');
    }
  }, [darkenOrbs]);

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
      await wait(4500);
      if (fullViewRef.current) setFullView(false);
      await runPromise;
      triggerMascot('Ek click mein plan');
      await wait(1200);
      const cards = document.querySelectorAll('#chat .cards');
      const lastCardBtn = cards[cards.length - 1]?.querySelector('button');
      if (lastCardBtn instanceof HTMLElement) lastCardBtn.click();
      await wait(2400);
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
        stageVisible={stageOpen || fullView}
        mascotMood={mascotMood}
        mascotSay={mascotSay}
        onMascotSay={triggerMascot}
        onSwitchPersona={handleSwitchPersona}
        onOpenPalette={() => setModal({ kind: 'palette' })}
        onStartTour={() => void handleTour()}
        onOpenWheel={handleOpenWheel}
        onToggleStage={() => setStageOpen((s) => !s)}
      />

      <main>
        <div className="panel">
          <AgentStage3D
            orbStates={orbStates}
            activeTool={activeTool}
            busy={busy}
            fullView={fullView}
            collapsed={!stageOpen}
            onToggleFullView={() => setFullView((v) => !v)}
          />
          <ChatPanel
            messages={chats[pid]}
            starters={starters}
            busy={busy}
            failPrimary={failPrimary}
            addedPlanBlocks={addedPlanBlocks}
            onToggleFailPrimary={(v) => {
              failRef.current = v;
              setFailPrimary(v);
            }}
            onAsk={(q) => void ask(q)}
            onAction={(c, ownerId, btnEl) => void handleAction(c, ownerId, btnEl)}
            onShowTrace={(trace) => setModal({ kind: 'trace', trace })}
            onReset={() => void handleReset()}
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
            const currentId = pidRef.current;
            const target = dbRef.current[currentId];
            const task = target.plan.find((t) => t.id === taskId);
            const firstReward = Boolean(task && checked && !task.xp);

            // Optimistic update
            setDb((prev) => {
              const cur = prev[currentId];
              const beforeLvl = getLevel(cur.xp ?? 0);
              const nextXp = (cur.xp ?? 0) + (firstReward ? 50 : 0);
              const afterLvl = getLevel(nextXp);
              if (firstReward) {
                notifyXp(50, afterLvl > beforeLvl, afterLvl);
              }
              return {
                ...prev,
                [currentId]: {
                  ...cur,
                  xp: nextXp,
                  plan: cur.plan.map((t) =>
                    t.id === taskId
                      ? { ...t, done: checked, xp: t.xp || firstReward }
                      : t,
                  ),
                },
              };
            });
            if (checked) confetti();

            void fetch('/api/student', {
              method: 'PATCH',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                kind: 'TOGGLE_TASK',
                studentId: currentId,
                taskId,
                done: checked,
              }),
            })
              .then((r) => (r.ok ? r.json() : null))
              .then((data: { db?: StudentDatabase } | null) => {
                if (data?.db) setDb(data.db);
              })
              .catch(() => {});
          }}
          onRemoveTask={(taskId) => {
            const currentId = pidRef.current;
            setDb((prev) => ({
              ...prev,
              [currentId]: {
                ...prev[currentId],
                plan: prev[currentId].plan.filter((t) => t.id !== taskId),
              },
            }));
            void fetch('/api/student', {
              method: 'PATCH',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                kind: 'REMOVE_TASK',
                studentId: currentId,
                taskId,
              }),
            })
              .then((r) => (r.ok ? r.json() : null))
              .then((data: { db?: StudentDatabase } | null) => {
                if (data?.db) setDb(data.db);
              })
              .catch(() => {});
          }}
          onResetPlan={() => {
            const currentId = pidRef.current;
            setFreshTaskIds([]);
            setDb((prev) => ({
              ...prev,
              [currentId]: {
                ...prev[currentId],
                plan: cloneDeep(SEED[currentId].plan),
              },
            }));
            showToast('Plan reset — ab phir se add kar sakte ho!');
            void fetch('/api/student', {
              method: 'PATCH',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                kind: 'RESET_PLAN',
                studentId: currentId,
              }),
            })
              .then((r) => (r.ok ? r.json() : null))
              .then((data: { db?: StudentDatabase } | null) => {
                if (data?.db) setDb(data.db);
              })
              .catch(() => {});
          }}
          onOpenArtifact={(card) => void handleAction(card, pid, null)}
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
          const currentId = pidRef.current;
          const curProfile = dbRef.current[currentId];
          const subObj = curProfile.subs.find((s) => s.code === code);
          const modObj = subObj?.modules.find((m) => m.name === moduleName);
          if (!modObj) return null;
          const oldScore = modObj.quiz;
          const newScore = Math.round((score / total) * 100);
          const xpGain = score > 0 ? score * 20 : 0;

          setDb((prev) => {
            const p = prev[currentId];
            const beforeLvl = getLevel(p.xp ?? 0);
            const nextXp = (p.xp ?? 0) + xpGain;
            const afterLvl = getLevel(nextXp);
            if (xpGain > 0) notifyXp(xpGain, afterLvl > beforeLvl, afterLvl);
            return {
              ...prev,
              [currentId]: {
                ...p,
                xp: nextXp,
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
          });
          if (score === total) confetti();

          void fetch('/api/student', {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              kind: 'RECORD_QUIZ',
              studentId: currentId,
              sub: code,
              moduleName,
              score,
              total,
            }),
          })
            .then((r) => (r.ok ? r.json() : null))
            .then((data: { db?: StudentDatabase } | null) => {
              if (data?.db) setDb(data.db);
            })
            .catch(() => {});

          return { oldScore, newScore };
        }}
        onVivaComplete={(okCount, ownerId) => {
          if (okCount <= 0) return;
          const xpGain = okCount * 10;
          setDb((prev) => {
            const p = prev[ownerId];
            const beforeLvl = getLevel(p.xp ?? 0);
            const nextXp = (p.xp ?? 0) + xpGain;
            const afterLvl = getLevel(nextXp);
            notifyXp(xpGain, afterLvl > beforeLvl, afterLvl);
            return {
              ...prev,
              [ownerId]: { ...p, xp: nextXp },
            };
          });
          void fetch('/api/student', {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              kind: 'ADD_XP',
              studentId: ownerId,
              amount: xpGain,
            }),
          })
            .then((r) => (r.ok ? r.json() : null))
            .then((data: { db?: StudentDatabase } | null) => {
              if (data?.db) setDb(data.db);
            })
            .catch(() => {});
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
