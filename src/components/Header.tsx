'use client';

import { useEffect, useRef, useState } from 'react';
import { MASCOT_LINES } from '@/data/seed';
import type { PersonaId, StudentDatabase } from '@/types/bhai';

interface HeaderProps {
  db: StudentDatabase;
  pid: PersonaId;
  busy: boolean;
  stageVisible: boolean;
  mascotMood: '' | 'think' | 'party';
  mascotSay: string | null;
  onMascotSay: (text: string, mood?: '' | 'think' | 'party') => void;
  onSwitchPersona: (id: PersonaId) => void;
  onOpenPalette: () => void;
  onStartTour: () => void;
  onOpenWheel: () => void;
  onToggleStage: () => void;
}

export function Header({
  db,
  pid,
  busy,
  stageVisible,
  mascotMood,
  mascotSay,
  onMascotSay,
  onSwitchPersona,
  onOpenPalette,
  onStartTour,
  onOpenWheel,
  onToggleStage,
}: HeaderProps) {
  const buddyRef = useRef<SVGSVGElement | null>(null);
  const [eyeOffset, setEyeOffset] = useState<{ x: number; y: number }>({
    x: 0,
    y: 0,
  });
  const [bubblePos, setBubblePos] = useState<{ left: number; top: number }>({
    left: 140,
    top: 64,
  });

  useEffect(() => {
    const onPointerMove = (e: PointerEvent) => {
      const el = buddyRef.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      const angle = Math.atan2(
        e.clientY - r.top - r.height / 2,
        e.clientX - r.left - r.width / 2,
      );
      setEyeOffset({
        x: Math.cos(angle) * 3,
        y: Math.sin(angle) * 3,
      });
    };
    window.addEventListener('pointermove', onPointerMove);
    return () => window.removeEventListener('pointermove', onPointerMove);
  }, []);

  useEffect(() => {
    if (!mascotSay || !buddyRef.current) return;
    const r = buddyRef.current.getBoundingClientRect();
    setBubblePos({ left: r.right - 8, top: r.bottom - 4 });
  }, [mascotSay]);

  const handleMascotClick = () => {
    const line =
      MASCOT_LINES[Math.floor(Math.random() * MASCOT_LINES.length)] ??
      'Tu kar lega';
    onMascotSay(line, 'party');
  };

  return (
    <header>
      <div className="logo">Bhai!</div>
      <svg
        ref={buddyRef}
        id="buddy"
        className={mascotMood}
        viewBox="0 0 60 60"
        role="button"
        tabIndex={0}
        aria-label="Bhai mascot"
        onClick={handleMascotClick}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            handleMascotClick();
          }
        }}
      >
        <circle
          cx="30"
          cy="30"
          r="27"
          fill="#ffe45c"
          stroke="#191b20"
          strokeWidth="3"
        />
        <circle
          cx="21"
          cy="25"
          r="7"
          fill="#fff"
          stroke="#191b20"
          strokeWidth="2"
        />
        <circle
          cx="39"
          cy="25"
          r="7"
          fill="#fff"
          stroke="#191b20"
          strokeWidth="2"
        />
        <circle
          className="eye"
          cx="21"
          cy="25"
          r="3"
          style={{ translate: `${eyeOffset.x}px ${eyeOffset.y}px` }}
        />
        <circle
          className="eye"
          cx="39"
          cy="25"
          r="3"
          style={{ translate: `${eyeOffset.x}px ${eyeOffset.y}px` }}
        />
        <path
          id="mouth"
          d="M19 40q11 9 22 0"
          fill="none"
          stroke="#191b20"
          strokeWidth="3"
          strokeLinecap="round"
        />
      </svg>
      {mascotSay && (
        <div
          id="say"
          style={{ left: `${bubblePos.left}px`, top: `${bubblePos.top}px` }}
        >
          {mascotSay}
        </div>
      )}
      <div className="tagline">Tera study scene, Bhai sambhalega</div>
      <button type="button" className="chunk" id="cmd" onClick={onOpenPalette}>
        ⌘ Quick actions <small>Ctrl+K</small>
      </button>
      <button type="button" className="chunk" id="tour" onClick={onStartTour}>
        ▶ Demo tour
      </button>
      <button type="button" className="chunk" id="spin" onClick={onOpenWheel}>
        🎡 Spin
      </button>
      <button
        type="button"
        className={`chunk${stageVisible ? ' on' : ''}`}
        id="stage-toggle"
        aria-pressed={stageVisible}
        onClick={onToggleStage}
      >
        🪐 3D
      </button>
      <div className="personas" id="personas">
        {(Object.keys(db) as PersonaId[]).map((k) => {
          const v = db[k];
          return (
            <button
              key={k}
              type="button"
              className={`chunk${k === pid ? ' on' : ''}`}
              aria-pressed={k === pid}
              disabled={busy}
              onClick={() => onSwitchPersona(k)}
            >
              {v.name}
              <small> {v.tag}</small>
            </button>
          );
        })}
      </div>
    </header>
  );
}
