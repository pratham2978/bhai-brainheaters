'use client';

import { useEffect, useRef, useState } from 'react';
import { getShuffledQuizSet } from '@/data/seed';
import { confetti, prefersReducedMotion, showToast } from '@/lib/effects';
import { getExamSubject, getWeakTopics } from '@/lib/orchestrator';
import type {
  ModalState,
  PersonaId,
  QuizQuestion,
  StudentDatabase,
  WeakTopicItem,
} from '@/types/bhai';

interface ModalDialogProps {
  modal: ModalState;
  db: StudentDatabase;
  pid: PersonaId;
  busy: boolean;
  starters: string[];
  onClose: () => void;
  onQuizComplete: (
    code: string,
    moduleName: string,
    score: number,
    total: number,
  ) => { oldScore: number; newScore: number } | null;
  onVivaComplete: (okCount: number, ownerId: PersonaId) => void;
  onAsk: (q: string) => void;
  onSwitchPersona: (id: PersonaId) => void;
  onOpenPanic: () => void;
  onOpenViva: () => void;
  onExportIcs: () => void;
  onStartQuiz: (sub: string, moduleName: string) => void;
}

type OpenModalState = Exclude<ModalState, { kind: 'closed' }>;

function pickRandomIndex(n: number): number {
  return Math.floor(Math.random() * n);
}

function getModalKey(modal: OpenModalState): string {
  switch (modal.kind) {
    case 'quiz':
      return `quiz-${modal.sub}-${modal.moduleName}`;
    case 'viva':
      return `viva-${modal.ownerId}-${modal.questions.join('|')}`;
    case 'pluto':
      return `pluto-${modal.note.title}`;
    case 'kabir':
      return `kabir-${modal.pack.title}`;
    case 'trace':
      return `trace-${modal.trace.totalLatencyMs}-${modal.trace.toolsCalled.length}`;
    default:
      return modal.kind;
  }
}

function ModalContent({
  modal,
  db,
  pid,
  busy,
  starters,
  onClose,
  onQuizComplete,
  onVivaComplete,
  onAsk,
  onSwitchPersona,
  onOpenPanic,
  onOpenViva,
  onExportIcs,
  onStartQuiz,
}: Omit<ModalDialogProps, 'modal'> & { modal: OpenModalState }) {
  // Quiz state
  const [quizSet] = useState<QuizQuestion[] | null>(() =>
    modal.kind === 'quiz' ? getShuffledQuizSet(modal.moduleName) : null,
  );
  const [quizIdx, setQuizIdx] = useState(0);
  const [quizScore, setQuizScore] = useState(0);
  const [quizResult, setQuizResult] = useState<{
    score: number;
    total: number;
    oldScore: number;
    newScore: number;
  } | null>(null);

  // Viva state
  const [vivaIdx, setVivaIdx] = useState(0);
  const [vivaOk, setVivaOk] = useState(0);
  const [vivaSec, setVivaSec] = useState(20);
  const [vivaDone, setVivaDone] = useState(false);

  // Wheel state
  const wheelRef = useRef<HTMLDivElement | null>(null);
  const [wheelSpinning, setWheelSpinning] = useState(false);
  const [wheelWon, setWheelWon] = useState<{
    index: number;
    item: WeakTopicItem;
  } | null>(null);
  const [wheelSpunOnce, setWheelSpunOnce] = useState(false);

  // Palette state
  const [paletteQuery, setPaletteQuery] = useState('');
  const paletteInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (modal.kind === 'palette') {
      paletteInputRef.current?.focus();
    }
  }, [modal.kind]);

  // Viva countdown timer
  useEffect(() => {
    if (modal.kind !== 'viva' || vivaDone || modal.questions.length === 0)
      return;
    const id = setInterval(() => {
      setVivaSec((prev) => {
        if (prev <= 1) {
          const nextIdx = vivaIdx + 1;
          if (nextIdx >= modal.questions.length) {
            setVivaDone(true);
            onVivaComplete(vivaOk, modal.ownerId);
          } else {
            setVivaIdx(nextIdx);
          }
          return 20;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(id);
  }, [modal, vivaDone, vivaIdx, vivaOk, onVivaComplete]);

  const p = db[pid];

  if (modal.kind === 'info') {
    return (
      <>
        {modal.title && <h2>{modal.title}</h2>}
        <p>{modal.message}</p>
      </>
    );
  }

  if (modal.kind === 'pluto') {
    return (
      <>
        <h2>{modal.note.title}</h2>
        <p>{modal.note.body}</p>
      </>
    );
  }

  if (modal.kind === 'kabir') {
    return (
      <>
        <h2>{modal.pack.title}</h2>
        <ol style={{ paddingLeft: '20px' }}>
          {modal.pack.qs.map((q, i) => (
            <li key={i}>{q}</li>
          ))}
        </ol>
      </>
    );
  }

  if (modal.kind === 'quiz') {
    if (!quizSet) {
      return (
        <>
          <h2>{modal.moduleName}</h2>
          <p>Is demo mein quiz sirf seeded modules ke liye available hai.</p>
        </>
      );
    }
    if (quizResult) {
      return (
        <>
          <h2>
            {quizResult.score}/{quizResult.total}
          </h2>
          <p>
            Quiz score {quizResult.oldScore}% se {quizResult.newScore}% ho
            gaya. Weak badges update ho gaye.
          </p>
        </>
      );
    }
    const current = quizSet[quizIdx]!;
    const [qText, opts, correctIdx] = current;
    return (
      <>
        <h2>{modal.moduleName}</h2>
        <p>
          Q{quizIdx + 1}. {qText}
        </p>
        {opts.map((opt, j) => (
          <button
            key={j}
            type="button"
            className="chunk"
            onClick={() => {
              const nextScore = j === correctIdx ? quizScore + 1 : quizScore;
              const nextIdx = quizIdx + 1;
              if (nextIdx === quizSet.length) {
                const res = onQuizComplete(
                  modal.sub,
                  modal.moduleName,
                  nextScore,
                  quizSet.length,
                );
                if (res) {
                  setQuizResult({
                    score: nextScore,
                    total: quizSet.length,
                    oldScore: res.oldScore,
                    newScore: res.newScore,
                  });
                }
              } else {
                setQuizScore(nextScore);
                setQuizIdx(nextIdx);
              }
            }}
          >
            {opt}
          </button>
        ))}
      </>
    );
  }

  if (modal.kind === 'trace') {
    const t = modal.trace;
    return (
      <>
        <h2>Agent trace</h2>
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            gap: '6px',
            marginBottom: '10px',
          }}
        >
          {t.zodValidated !== false && (
            <span className="weak ok">Zod I/O ✓</span>
          )}
          {t.groundingVerified !== false ? (
            <span className="weak ok">Grounded ✓</span>
          ) : (
            <span className="weak bad">
              Ungrounded: {t.ungroundedNumbers?.join(', ')}
            </span>
          )}
          {t.cacheHit && <span className="weak ok">cacheHit: true</span>}
          {t.fallbackTriggered && (
            <span className="weak bad">fallbackTriggered: true</span>
          )}
          {t.specialistsConsulted && t.specialistsConsulted.length > 0 && (
            <span className="weak">
              Specialists: {t.specialistsConsulted.join(', ')}
            </span>
          )}
        </div>
        <p>
          Model: {t.model}
          <br />
          Latency: {t.totalLatencyMs} ms
          <br />
          Tokens (estimated): {t.tokenUsage.input} in, {t.tokenUsage.output} out
          <br />
          Cost (estimated): ${t.estimatedCostUsd}
          <br />
          fallbackTriggered: {String(t.fallbackTriggered)}
          <br />
          cacheHit: {String(t.cacheHit)}
        </p>
        {t.toolsCalled.map((c, idx) => (
          <details key={`${c.name}-${idx}`}>
            <summary>
              {c.name} ({c.latencyMs} ms)
            </summary>
            <pre>
              {JSON.stringify({ args: c.args, output: c.output }, null, 2)}
            </pre>
          </details>
        ))}
      </>
    );
  }

  if (modal.kind === 'viva') {
    if (modal.questions.length === 0) {
      return (
        <>
          <h2>Viva rapid fire</h2>
          <p>
            Koi Kabir pack nahi hai. Pehle Bhai se bolo: generate new QBank.
          </p>
        </>
      );
    }
    if (vivaDone) {
      return (
        <>
          <h2>
            {vivaOk}/{modal.questions.length} aate hain
          </h2>
          <p>{modal.questions.length - vivaOk} question revise karne hain.</p>
        </>
      );
    }
    const advanceViva = (gotIt: boolean) => {
      const nextOk = gotIt ? vivaOk + 1 : vivaOk;
      const nextIdx = vivaIdx + 1;
      setVivaOk(nextOk);
      if (nextIdx >= modal.questions.length) {
        setVivaDone(true);
        onVivaComplete(nextOk, modal.ownerId);
      } else {
        setVivaIdx(nextIdx);
        setVivaSec(20);
      }
    };
    return (
      <>
        <h2>
          Viva {vivaIdx + 1}/{modal.questions.length}:{' '}
          <span className="count" id="vt">
            {vivaSec}s
          </span>
        </h2>
        <p>{modal.questions[vivaIdx]}</p>
        <button
          type="button"
          className="chunk on"
          id="yes"
          onClick={() => advanceViva(true)}
        >
          Aata hai
        </button>
        <button
          type="button"
          className="chunk"
          id="no"
          onClick={() => advanceViva(false)}
        >
          Revise karna hai
        </button>
      </>
    );
  }

  if (modal.kind === 'panic') {
    const s = getExamSubject(p);
    const w = getWeakTopics(db, pid, s.code).weakest.slice(0, 3);
    return (
      <>
        <h2>Exam night mode: {s.name}</h2>
        <p>
          {p.exam.days} din bache hain. Sirf ye {w.length} cheezein, isi order
          mein:
        </p>
        <ol style={{ paddingLeft: '20px' }}>
          {w.map((x) => (
            <li key={x.module}>
              {x.module}, abhi {x.score}%{' '}
              <button
                type="button"
                className="chunk"
                onClick={() => onStartQuiz(s.code, x.module)}
              >
                Quiz
              </button>
            </li>
          ))}
        </ol>
        <button
          type="button"
          className="chunk on"
          id="pv"
          onClick={onOpenViva}
        >
          Viva rapid fire
        </button>
      </>
    );
  }

  if (modal.kind === 'wheel') {
    const items = getWeakTopics(db, pid).weakest.slice(0, 5);
    const n = items.length;
    const a = 360 / n;
    const col = ['#1d3fa8', '#c92a2a', '#14724a', '#7a3db8', '#e8710a'];

    const handleSpin = () => {
      const el = wheelRef.current;
      if (!el || wheelSpinning) return;
      const k = pickRandomIndex(n);
      const end = 360 * 6 - (k + 0.5) * a;
      setWheelSpinning(true);
      setWheelWon(null);
      const anim = el.animate(
        [{ transform: 'rotate(0deg)' }, { transform: `rotate(${end}deg)` }],
        {
          duration: prefersReducedMotion() ? 1 : 3500,
          easing: 'cubic-bezier(.12,.8,.2,1)',
          fill: 'forwards',
        },
      );
      anim.onfinish = () => {
        if (!el.isConnected) return;
        setWheelSpinning(false);
        setWheelSpunOnce(true);
        setWheelWon({ index: k, item: items[k]! });
        confetti();
      };
    };

    return (
      <>
        <h2>Aaj kya padhu?</h2>
        <p>Tere sabse weak modules wheel pe hain.</p>
        <div className="wheelbox">
          <div className="pin" />
          <div
            ref={wheelRef}
            id="wheel"
            style={{
              background: `conic-gradient(${items
                .map((_, i) => `${col[i]} ${i * a}deg ${(i + 1) * a}deg`)
                .join(',')})`,
            }}
          >
            {items.map((_, i) => (
              <b
                key={i}
                style={{
                  transform: `translate(-50%,-50%) rotate(${
                    (i + 0.5) * a
                  }deg) translateY(-72px)`,
                }}
              >
                {i + 1}
              </b>
            ))}
          </div>
        </div>
        <ol style={{ paddingLeft: '20px' }}>
          {items.map((x) => (
            <li key={`${x.subject}-${x.module}`}>
              {x.subject} {x.module}
            </li>
          ))}
        </ol>
        <div id="won" aria-live="polite">
          {wheelWon && (
            <>
              <h2>
                {wheelWon.index + 1}. {wheelWon.item.subject}{' '}
                {wheelWon.item.module}
              </h2>
              <button
                type="button"
                className="chunk on"
                id="wq"
                onClick={() =>
                  onStartQuiz(wheelWon.item.subject, wheelWon.item.module)
                }
              >
                Is pe quiz shuru karo
              </button>
            </>
          )}
        </div>
        <button
          type="button"
          className="chunk on"
          id="go"
          disabled={wheelSpinning}
          onClick={handleSpin}
        >
          {wheelSpunOnce ? 'Phir ghumao' : 'Ghumao'}
        </button>
      </>
    );
  }

  // Palette
  const items: [string, () => void][] = [
    ...starters.map((q): [string, () => void] => [q, () => onAsk(q)]),
    ...(Object.keys(db) as PersonaId[]).map((k): [string, () => void] => [
      `Switch to ${db[k].name}`,
      () => onSwitchPersona(k),
    ]),
    ['Exam night mode', onOpenPanic],
    ['Viva rapid fire', onOpenViva],
    ['Download plan for calendar', onExportIcs],
  ];

  const filtered = items.filter(([label]) =>
    label.toLowerCase().includes(paletteQuery.toLowerCase()),
  );

  const triggerAction = (fn: () => void) => {
    if (busy) {
      showToast('Bhai jawab de raha hai, ek second');
      return;
    }
    onClose();
    fn();
  };

  return (
    <>
      <h2>Quick actions</h2>
      <input
        ref={paletteInputRef}
        id="find"
        placeholder="Type to search"
        aria-label="Search actions"
        value={paletteQuery}
        onChange={(e) => setPaletteQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && filtered[0]) {
            e.preventDefault();
            triggerAction(filtered[0][1]);
          }
        }}
        style={{
          width: '100%',
          padding: '8px 12px',
          borderRadius: '7px',
          border: '1px solid var(--line)',
          background: '#fff',
        }}
      />
      <div id="list">
        {filtered.map(([label, fn]) => (
          <button
            key={label}
            type="button"
            className="chunk"
            style={{ display: 'block', width: '100%', textAlign: 'left' }}
            onClick={() => triggerAction(fn)}
          >
            {label}
          </button>
        ))}
      </div>
    </>
  );
}

export function ModalDialog(props: ModalDialogProps) {
  const { modal, onClose } = props;
  const dlgRef = useRef<HTMLDialogElement | null>(null);

  useEffect(() => {
    const dlg = dlgRef.current;
    if (!dlg) return;
    if (modal.kind === 'closed') {
      if (dlg.open) dlg.close();
    } else if (!dlg.open) {
      dlg.showModal();
    }
  }, [modal]);

  if (modal.kind === 'closed') {
    return (
      <dialog
        ref={dlgRef}
        id="dlg"
        onCancel={(e) => {
          e.preventDefault();
          onClose();
        }}
      />
    );
  }

  return (
    <dialog
      ref={dlgRef}
      id="dlg"
      className={modal.kind === 'trace' ? 'drawer' : ''}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === dlgRef.current) {
          onClose();
        }
      }}
    >
      <ModalContent
        key={getModalKey(modal)}
        {...props}
        modal={modal}
      />
      <p>
        <button type="button" className="chunk" id="x" onClick={onClose}>
          Close
        </button>
      </p>
    </dialog>
  );
}
