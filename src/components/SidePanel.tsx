'use client';

import { useEffect, useState } from 'react';
import {
  dayName,
  getExamSubject,
  getLevel,
  getReadiness,
  getWeakTopics,
  pct,
} from '@/lib/orchestrator';
import type {
  ActionCard,
  PersonaId,
  StudentDatabase,
} from '@/types/bhai';

interface SidePanelProps {
  db: StudentDatabase;
  pid: PersonaId;
  freshTaskIds: number[];
  focusLeft: number;
  focusRunning: boolean;
  onToggleTask: (taskId: number, checked: boolean) => void;
  onRemoveTask: (taskId: number) => void;
  onResetPlan: () => void;
  onOpenArtifact: (card: ActionCard) => void;
  onToggleFocus: () => void;
  onOpenPanic: () => void;
  onOpenViva: () => void;
  onExportIcs: () => void;
}

export function SidePanel({
  db,
  pid,
  freshTaskIds,
  focusLeft,
  focusRunning,
  onToggleTask,
  onRemoveTask,
  onResetPlan,
  onOpenArtifact,
  onToggleFocus,
  onOpenPanic,
  onOpenViva,
  onExportIcs,
}: SidePanelProps) {
  const p = db[pid];
  const examSub = getExamSubject(p);
  const ready = getReadiness(p);
  const xp = p.xp ?? 0;
  const lvl = getLevel(xp);

  const [hrs, setHrs] = useState(3);
  const [countdownText, setCountdownText] = useState('');
  const [nowMs, setNowMs] = useState<number | null>(null);
  const [openSubjects, setOpenSubjects] = useState<Record<string, boolean>>({});

  useEffect(() => {
    const updateCountdown = () => {
      const now = Date.now();
      setNowMs(now);
      const target = new Date(now);
      target.setDate(target.getDate() + p.exam.days);
      target.setHours(10, 0, 0, 0);
      const sec = Math.max(0, ((target.getTime() - now) / 1000) | 0);
      const d = (sec / 86400) | 0;
      const h = ((sec % 86400) / 3600) | 0;
      const m = ((sec % 3600) / 60) | 0;
      const s = sec % 60;
      setCountdownText(`${d}d ${h}h ${m}m ${s}s`);
    };
    queueMicrotask(updateCountdown);
    const id = setInterval(updateCountdown, 1000);
    return () => clearInterval(id);
  }, [p.exam.days, pid]);

  const doneCount = p.plan.filter((t) => t.done).length;
  const sortedTasks = [...p.plan].sort((a, b) => a.day - b.day);
  const weakModules = getWeakTopics(db, pid).weakest.filter(
    (w) => w.score < 65,
  );
  const projectedGain = Math.min(95, Math.round(ready + hrs * p.exam.days * 2));

  const clockStr = `${String((focusLeft / 60) | 0).padStart(2, '0')}:${String(
    focusLeft % 60,
  ).padStart(2, '0')}`;

  const scrollToSection = (id: string) => {
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' });
  };

  // Radar chart geometry
  const radarModules = p.subs.flatMap((s) =>
    s.modules.map((x) => ({
      n: `${s.code} ${x.name.split(':')[0] ?? x.name}`,
      v: x.quiz,
    })),
  );
  const N = Math.max(1, radarModules.length);
  const pt = (i: number, r: number): [number, number] => {
    const a = (i / N) * Math.PI * 2 - Math.PI / 2;
    return [150 + Math.cos(a) * r, 110 + Math.sin(a) * r];
  };
  const polyPoints = (fn: (m: { n: string; v: number }) => number) =>
    radarModules.map((m, i) => pt(i, fn(m)).join(',')).join(' ');

  return (
    <aside
      className="panel"
      id="side"
      aria-label="Student snapshot and plan"
    >
      <nav>
        <button
          type="button"
          className="chunk"
          onClick={() => scrollToSection('plan')}
        >
          Plan
        </button>
        <button
          type="button"
          className="chunk"
          onClick={() => scrollToSection('prog')}
        >
          Progress
        </button>
        <button
          type="button"
          className="chunk"
          onClick={() => scrollToSection('weak')}
        >
          Weak
        </button>
        <button
          type="button"
          className="chunk"
          onClick={() => scrollToSection('vault')}
        >
          Saved work
        </button>
        <button
          type="button"
          className="chunk"
          id="panic"
          onClick={onOpenPanic}
        >
          🚨 Exam night
        </button>
        <button type="button" className="chunk" id="viva" onClick={onOpenViva}>
          🎙 Viva
        </button>
      </nav>

      <section className="box hero">
        <div
          className="ring"
          style={{ '--p': ready } as React.CSSProperties}
        >
          <b>{ready}%</b>
        </div>
        <div>
          <h3>
            {p.exam.days} din baaki: {examSub.name}
          </h3>
          <div>
            Readiness meter. Streak {p.streak} din, {p.hours[0]}/{p.hours[1]}{' '}
            hrs.
          </div>
          <div>
            Exam in{' '}
            <span className="count" id="count">
              {countdownText}
            </span>
          </div>
          <div>
            Level {lvl}, {xp % 200}/200 XP
            <div className="bar">
              <i style={{ width: `${(xp % 200) / 2}%` }} />
            </div>
          </div>
        </div>
      </section>

      <section id="plan">
        <div className="row" style={{ marginBottom: '8px' }}>
          <h2 style={{ marginBottom: 0 }}>
            My plan ({doneCount}/{sortedTasks.length})
          </h2>
          {p.plan.some((t) => Boolean(t.block)) && (
            <button
              type="button"
              className="chunk"
              style={{ fontSize: '11.5px', padding: '2px 9px' }}
              onClick={onResetPlan}
              title="Clear added revision tasks so you can re-add"
            >
              ↺ Reset plan
            </button>
          )}
        </div>
        {sortedTasks.map((t) => (
          <div
            key={t.id}
            className={`box task${t.done ? ' fin' : ''}${
              freshTaskIds.includes(t.id) ? ' new' : ''
            }`}
            style={{ justifyContent: 'space-between' }}
          >
            <label
              style={{
                display: 'flex',
                gap: '10px',
                alignItems: 'flex-start',
                flex: 1,
                cursor: 'pointer',
              }}
            >
              <input
                type="checkbox"
                checked={t.done}
                onChange={(e) => onToggleTask(t.id, e.target.checked)}
              />
              <span>
                {t.title}
                <br />
                <small className={t.day < 0 && !t.done ? 'badge' : ''}>
                  {dayName(t.day, nowMs)}
                </small>
              </span>
            </label>
            <button
              type="button"
              className="item"
              aria-label={`Remove ${t.title}`}
              title="Remove task"
              style={{
                textDecoration: 'none',
                opacity: 0.55,
                fontSize: '13px',
                padding: '0 4px',
              }}
              onClick={() => onRemoveTask(t.id)}
            >
              ✕
            </button>
          </div>
        ))}
        <button
          type="button"
          className="chunk"
          id="ics"
          onClick={onExportIcs}
        >
          📅 Add to calendar (.ics)
        </button>
      </section>

      <section id="prog">
        <h2>Subject progress</h2>
        {p.subs.map((x) => {
          const avg = Math.round(
            x.mats.reduce((acc, m) => acc + pct(m), 0) /
              Math.max(1, x.mats.length),
          );
          const subjectKey = `${pid}:${x.code}`;
          const isOpen = openSubjects[subjectKey] ?? x.code === p.exam.sub;
          return (
            <details
              key={subjectKey}
              className="box"
              open={isOpen}
              onToggle={(e) => {
                const target = e.currentTarget;
                setOpenSubjects((prev) => ({
                  ...prev,
                  [subjectKey]: target.open,
                }));
              }}
            >
              <summary>
                {x.name} {avg}%
                <div className="bar">
                  <i style={{ width: `${avg}%` }} />
                </div>
              </summary>
              {x.mats.map((m) => (
                <div key={m[0]} className="row">
                  <span>{m[0]}</span>
                  <span>
                    {pct(m)}%, {m[2] - m[1]} {m[3]} left
                  </span>
                </div>
              ))}
            </details>
          );
        })}
      </section>

      <section id="weak">
        <h2>Weak modules</h2>
        {weakModules.length > 0 ? (
          weakModules.map((w) => (
            <span
              key={`${w.subject}-${w.module}`}
              className={`weak${w.score < 50 ? ' bad' : ''}`}
            >
              {w.subject} {w.module}: {w.score}%
            </span>
          ))
        ) : (
          <span className="weak ok">Sab 65% ke upar</span>
        )}
        <div className="box">
          <svg
            className="radar"
            viewBox="0 0 300 220"
            role="img"
            aria-label={`Quiz score radar: ${radarModules
              .map((x) => `${x.n} ${x.v}%`)
              .join(', ')}`}
          >
            {[30, 60, 90].map((r) => (
              <polygon
                key={r}
                className="web"
                points={polyPoints(() => r)}
              />
            ))}
            <polygon
              className="shape"
              points={polyPoints((x) => x.v * 0.9)}
            />
            {radarModules.map((x, i) => {
              const [a, b] = pt(i, 103);
              return (
                <text
                  key={`${x.n}-${i}`}
                  x={a}
                  y={b + 3}
                  textAnchor="middle"
                >
                  {x.n} {x.v}%
                </text>
              );
            })}
          </svg>
        </div>
      </section>

      <section id="vault">
        <h2>Saved agent work</h2>
        <div className="box">
          {p.notes.length === 0 && p.packs.length === 0 ? (
            'Abhi kuch nahi. Kabir se pack banwao.'
          ) : (
            <>
              {p.notes.map((n) => (
                <button
                  key={`note-${n.title}`}
                  type="button"
                  className="item"
                  onClick={() =>
                    onOpenArtifact({
                      type: 'OPEN_PLUTO_NOTE',
                      label: n.title,
                      title: n.title,
                    })
                  }
                >
                  📝 Pluto: {n.title}
                </button>
              ))}
              {p.packs.map((k) => (
                <button
                  key={`pack-${k.title}`}
                  type="button"
                  className="item"
                  onClick={() =>
                    onOpenArtifact({
                      type: 'OPEN_KABIR_PACK',
                      label: k.title,
                      title: k.title,
                    })
                  }
                >
                  📦 Kabir: {k.title}
                </button>
              ))}
            </>
          )}
          {p.doubts.map((d, idx) => (
            <div key={`doubt-${idx}`}>❓ Lilic: {d.q}</div>
          ))}
        </div>
      </section>

      <section className="box">
        <h2>What if you study more?</h2>
        <label>
          Hours per day: <b id="hv">{hrs}</b>
          <input
            type="range"
            id="hr"
            min={0}
            max={8}
            value={hrs}
            onChange={(e) => setHrs(Number(e.target.value))}
          />
        </label>
        <div>
          Readiness could reach{' '}
          <span className="count" id="pj">
            {projectedGain}%
          </span>
        </div>
        <small style={{ color: 'var(--mute)' }}>
          Rough demo estimate, not a score prediction.
        </small>
      </section>

      <section>
        <h2>Focus timer</h2>
        <div className="box row">
          <b id="clock" style={{ font: "800 30px 'Baloo 2'" }}>
            {clockStr}
          </b>
          <button
            type="button"
            className="chunk on"
            id="tm"
            onClick={onToggleFocus}
          >
            {focusRunning ? 'Pause' : 'Start focus'}
          </button>
        </div>
      </section>
    </aside>
  );
}
