'use client';

import { useEffect, useRef, useState } from 'react';
import { AGENT_ORBS } from '@/data/seed';
import { prefersReducedMotion } from '@/lib/effects';
import type { OrbConfig, OrbState } from '@/types/bhai';

interface AgentStage3DProps {
  orbStates: Record<string, OrbState>;
  activeTool: string | null;
  busy: boolean;
  fullView: boolean;
  collapsed: boolean;
  onToggleFullView: () => void;
}

interface OrbRuntime extends OrbConfig {
  i: number;
  state: OrbState;
  grow: number;
  x: number;
  y: number;
  r: number;
  z: number;
}

const HINT = 'Drag karke ghumao, agent pe click karo';
const STEP = (Math.PI * 2) / AGENT_ORBS.length;
const STARS: [number, number, number][] = Array.from({ length: 90 }, (_, i) => [
  (i * 0.618034) % 1,
  (i * 0.754877) % 1,
  0.5 + (i % 3) * 0.5,
]);

const T = (1 + Math.sqrt(5)) / 2;
const VERTS: [number, number, number][] = [
  [-1, T, 0],
  [1, T, 0],
  [-1, -T, 0],
  [1, -T, 0],
  [0, -1, T],
  [0, 1, T],
  [0, -1, -T],
  [0, 1, -T],
  [T, 0, -1],
  [T, 0, 1],
  [-T, 0, -1],
  [-T, 0, 1],
].map(([x, y, z]) => [x / 1.902, y / 1.902, z / 1.902]);

const EDGES: [number, number][] = VERTS.flatMap((a, i) =>
  VERTS.map((_, j) => [i, j] as [number, number]).filter(
    ([idx1, idx2]) =>
      idx1 < idx2 &&
      Math.hypot(
        a[0] - VERTS[idx2]![0],
        a[1] - VERTS[idx2]![1],
        a[2] - VERTS[idx2]![2],
      ) < 1.1,
  ),
);

export function AgentStage3D({
  orbStates,
  activeTool,
  busy,
  fullView,
  collapsed,
  onToggleFullView,
}: AgentStage3DProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [caption, setCaption] = useState(HINT);

  const orbsRef = useRef<OrbRuntime[]>(
    AGENT_ORBS.map((o, i) => ({
      ...o,
      i,
      state: '',
      grow: 0,
      x: 0,
      y: 0,
      r: 0,
      z: 0,
    })),
  );
  const busyRef = useRef(busy);
  const focusRef = useRef<OrbRuntime | null>(null);
  const noteRef = useRef<OrbRuntime | null>(null);
  const noteTimeRef = useRef(0);

  useEffect(() => {
    busyRef.current = busy;
  }, [busy]);

  useEffect(() => {
    orbsRef.current.forEach((o) => {
      o.state = orbStates[o.name] ?? '';
    });
    if (activeTool) {
      const hit = orbsRef.current.find(
        (o) =>
          o.tool === activeTool ||
          (activeTool === 'get_agent_artifacts' && o.tool === 'pluto'),
      );
      if (hit) {
        focusRef.current = hit;
        noteRef.current = null;
        setCaption(`${hit.icon} ${hit.name} ${hit.job}`);
      }
    } else if (Object.values(orbStates).every((s) => s === '')) {
      focusRef.current = null;
      setCaption(HINT);
    }
  }, [orbStates, activeTool]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && fullView) {
        onToggleFullView();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [fullView, onToggleFullView]);

  useEffect(() => {
    const cv = canvasRef.current;
    if (!cv) return;
    const cx = cv.getContext('2d');
    if (!cx) return;

    const calm = prefersReducedMotion();
    let rot = STEP / 2;
    let vel = 0;
    let drag: { x: number; start: number } | null = null;
    let last = 0;
    let time = 0;
    let rafId = 0;

    const onPointerDown = (e: PointerEvent) => {
      drag = { x: e.clientX, start: e.clientX };
      vel = 0;
      cv.setPointerCapture(e.pointerId);
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!drag) return;
      const d = (e.clientX - drag.x) * 0.008;
      rot += d;
      vel = d * 18;
      drag.x = e.clientX;
    };

    const onPointerUp = (e: PointerEvent) => {
      if (drag && Math.abs(e.clientX - drag.start) < 5) {
        const b = cv.getBoundingClientRect();
        const x = e.clientX - b.left;
        const y = e.clientY - b.top;
        const hit = [...orbsRef.current]
          .sort((a, bOrb) => bOrb.y - a.y)
          .find((o) => Math.hypot(o.x - x, o.y - y) < o.r + 8);
        if (hit) {
          noteRef.current = hit;
          noteTimeRef.current = 3.5;
          vel = 0;
          setCaption(`${hit.icon} ${hit.name} ${hit.job}`);
        }
      }
      drag = null;
    };

    const onPointerCancel = () => {
      drag = null;
    };

    cv.addEventListener('pointerdown', onPointerDown);
    cv.addEventListener('pointermove', onPointerMove);
    cv.addEventListener('pointerup', onPointerUp);
    cv.addEventListener('pointercancel', onPointerCancel);

    const disc = (
      x: number,
      y: number,
      r: number,
      fill: string | CanvasGradient,
    ) => {
      cx.fillStyle = fill;
      cx.beginPath();
      cx.arc(x, y, r, 0, Math.PI * 2);
      cx.fill();
    };

    const tag3d = (
      text: string,
      x: number,
      y: number,
      size: number,
      col: string,
    ) => {
      cx.font = `700 ${size}px "Plus Jakarta Sans", sans-serif`;
      const w = cx.measureText(text).width + 12;
      cx.fillStyle = '#0f1730e6';
      cx.strokeStyle = col;
      cx.lineWidth = 1.5;
      cx.beginPath();
      cx.roundRect(x - w / 2, y, w, size + 8, 99);
      cx.fill();
      cx.stroke();
      cx.fillStyle = '#fff';
      cx.textAlign = 'center';
      cx.textBaseline = 'middle';
      cx.fillText(text, x, y + size / 2 + 4.5);
    };

    const frame = (now: number) => {
      rafId = requestAnimationFrame(frame);
      const dt = Math.min(0.05, (now - last) / 1000 || 0);
      last = now;
      time += calm ? 0 : dt;

      const w = cv.clientWidth;
      const h = cv.clientHeight;
      const d = Math.min(window.devicePixelRatio || 1, 2);
      if (!w || !h) return;
      if (cv.width !== Math.round(w * d) || cv.height !== Math.round(h * d)) {
        cv.width = Math.round(w * d);
        cv.height = Math.round(h * d);
      }
      cx.setTransform(d, 0, 0, d, 0, 0);

      const focus = focusRef.current;
      if (focus) {
        const diff = -focus.i * STEP - rot;
        rot += Math.atan2(Math.sin(diff), Math.cos(diff)) * Math.min(1, dt * 3.5);
      } else if (!drag) {
        rot += vel * dt;
        vel *= Math.pow(0.15, dt);
        if (noteTimeRef.current > 0) {
          noteTimeRef.current -= dt;
        } else {
          if (noteRef.current) {
            noteRef.current = null;
            setCaption(HINT);
          }
          if (!calm) rot += dt * 0.12;
        }
      }

      const mx = w / 2;
      const my = h * 0.47;
      const rx = Math.min(w * 0.4, h * 1.7);
      const ry = h * 0.25;
      const base = Math.min(h * 0.1, w * 0.042);

      cx.fillStyle = '#0f1730';
      cx.fillRect(0, 0, w, h);

      STARS.forEach(([sx, sy, sr], i) => {
        cx.globalAlpha = 0.25 + 0.35 * Math.abs(Math.sin(time * 0.6 + i));
        disc(sx * w, sy * h, sr, '#fff');
      });
      cx.globalAlpha = 1;

      const hz = h * 0.56;
      cx.strokeStyle = '#4d8dff30';
      cx.lineWidth = 1;
      cx.beginPath();
      for (let i = -9; i <= 9; i++) {
        cx.moveTo(mx + i * w * 0.025, hz);
        cx.lineTo(mx + i * w * 0.17, h);
      }
      for (let i = 0; i < 7; i++) {
        const t = ((i + time * 0.25) % 7) / 7;
        const gy = hz + (h - hz) * t * t;
        cx.moveTo(0, gy);
        cx.lineTo(w, gy);
      }
      cx.stroke();

      const ellipses: [number, string, number[]][] = [
        [1, '#ffffff30', []],
        [1.12, '#4d8dff55', [2, 9]],
      ];
      ellipses.forEach(([k, col, dash]) => {
        cx.strokeStyle = col;
        cx.lineWidth = 1.5;
        cx.setLineDash(dash);
        cx.lineDashOffset = -time * 14;
        cx.beginPath();
        cx.ellipse(mx, my, rx * k, ry * k, 0, 0, Math.PI * 2);
        cx.stroke();
      });
      cx.setLineDash([]);

      orbsRef.current.forEach((o) => {
        const a = o.i * STEP + rot;
        const z = Math.cos(a);
        o.z = z;
        o.grow += ((o.state === 'live' ? 1 : 0) - o.grow) * Math.min(1, dt * 6);
        o.x = mx + Math.sin(a) * rx;
        o.y = my + z * ry + Math.sin(time * 1.4 + o.i) * 2;
        o.r = base * (0.8 + 0.22 * z) * (1 + o.grow * 0.45);
      });

      const drawCore = () => {
        const R = Math.min(h * 0.23, w * 0.14);
        const a = time * 0.35;
        const b = time * 0.22;
        const projected = VERTS.map(([vx, vy, vz]): [number, number, number] => {
          const X = vx * Math.cos(a) + vz * Math.sin(a);
          const Z = vz * Math.cos(a) - vx * Math.sin(a);
          const Y = vy * Math.cos(b) - Z * Math.sin(b);
          const Q = Z * Math.cos(b) + vy * Math.sin(b);
          const k = 3 / (3 - Q);
          return [mx + X * R * k, my + Y * R * k, Q];
        });

        const glow = cx.createRadialGradient(mx, my, 0, mx, my, R * 1.5);
        glow.addColorStop(
          0,
          focus && busyRef.current ? `${focus.col}88` : '#4d8dff77',
        );
        glow.addColorStop(1, '#0f173000');
        disc(mx, my, R * 1.5, glow);

        EDGES.forEach(([i, j]) => {
          const p1 = projected[i]!;
          const p2 = projected[j]!;
          cx.strokeStyle = `rgba(255,255,255,${0.18 + (p1[2] + p2[2] + 2) * 0.13})`;
          cx.lineWidth = 1.3;
          cx.beginPath();
          cx.moveTo(p1[0], p1[1]);
          cx.lineTo(p2[0], p2[1]);
          cx.stroke();
        });

        projected.forEach((p) => disc(p[0], p[1], 1.5 + (p[2] + 1), '#fff'));

        const f = R * 0.55;
        disc(mx, my, f, '#ffd23f');
        cx.strokeStyle = '#0f1730';
        cx.lineWidth = Math.max(2, f * 0.09);
        cx.stroke();

        const target = focus ?? noteRef.current ?? { x: mx, y: my + 1 };
        const u = Math.atan2(target.y - my, target.x - mx);
        [-1, 1].forEach((side) => {
          disc(mx + side * f * 0.36, my - f * 0.18, f * 0.24, '#fff');
          disc(
            mx + side * f * 0.36 + Math.cos(u) * f * 0.1,
            my - f * 0.18 + Math.sin(u) * f * 0.1,
            f * 0.11,
            '#0f1730',
          );
        });

        cx.beginPath();
        cx.arc(mx, my + f * 0.12, f * 0.45, 0.2 * Math.PI, 0.8 * Math.PI);
        cx.stroke();
      };

      const drawNode = (o: OrbRuntime) => {
        const live = o.state === 'live';
        const used = o.state === 'used';
        if (live || used) {
          cx.strokeStyle = o.col + (live ? '' : '77');
          cx.lineWidth = live ? 3 : 1.5;
          cx.shadowColor = o.col;
          cx.shadowBlur = live ? 14 : 0;
          cx.beginPath();
          cx.moveTo(mx, my);
          cx.quadraticCurveTo(
            (mx + o.x) / 2,
            Math.min(my, o.y) - h * 0.1,
            o.x,
            o.y,
          );
          cx.stroke();
          cx.shadowBlur = 0;
        }
        if (live) {
          for (let i = 0; i < 4; i++) {
            const t = (time * 0.55 + i / 4) % 1;
            const qx = (mx + o.x) / 2;
            const qy = Math.min(my, o.y) - h * 0.1;
            const m = 1 - t;
            disc(
              m * m * mx + 2 * m * t * qx + t * t * o.x,
              m * m * my + 2 * m * t * qy + t * t * o.y,
              3.5,
              '#fff',
            );
          }
          for (let i = 0; i < 2; i++) {
            const t = (time * 0.7 + i / 2) % 1;
            cx.strokeStyle = o.col;
            cx.globalAlpha = 1 - t;
            cx.lineWidth = 2;
            cx.beginPath();
            cx.arc(o.x, o.y, o.r + t * o.r * 1.3, 0, Math.PI * 2);
            cx.stroke();
          }
          cx.globalAlpha = 1;
        }

        cx.globalAlpha = live ? 1 : 0.6 + 0.2 * (o.z + 1);
        cx.fillStyle = '#0006';
        cx.beginPath();
        cx.ellipse(
          o.x,
          o.y + o.r * 1.9,
          o.r * 0.9,
          o.r * 0.2,
          0,
          0,
          Math.PI * 2,
        );
        cx.fill();

        const g = cx.createRadialGradient(
          o.x - o.r * 0.35,
          o.y - o.r * 0.4,
          o.r * 0.1,
          o.x,
          o.y,
          o.r,
        );
        g.addColorStop(0, '#fff');
        g.addColorStop(0.4, o.col);
        g.addColorStop(1, `${o.col}99`);
        disc(o.x, o.y, o.r, g);
        cx.strokeStyle = '#fff';
        cx.lineWidth = live ? 2.5 : 1;
        cx.stroke();

        cx.font = `${o.r}px sans-serif`;
        cx.textAlign = 'center';
        cx.textBaseline = 'middle';
        cx.fillStyle = '#000';
        cx.fillText(o.icon, o.x, o.y + 1);

        tag3d(
          o.name + (used ? ' ✓' : ''),
          o.x,
          o.y + o.r + 3,
          Math.max(9, Math.min(15, base * 0.6 * (1 + 0.2 * o.z))),
          o.col,
        );
        cx.globalAlpha = 1;
      };

      const renderList = [
        ...orbsRef.current.map((o) => ({ z: o.z, f: () => drawNode(o) })),
        { z: 0, f: drawCore },
      ].sort((a, b) => a.z - b.z);

      renderList.forEach((item) => item.f());
    };

    rafId = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(rafId);
      cv.removeEventListener('pointerdown', onPointerDown);
      cv.removeEventListener('pointermove', onPointerMove);
      cv.removeEventListener('pointerup', onPointerUp);
      cv.removeEventListener('pointercancel', onPointerCancel);
    };
  }, []);

  return (
    <div
      className={`board${fullView ? ' full' : ''}${collapsed && !fullView ? ' collapsed' : ''}`}
      id="board"
    >
      <canvas
        ref={canvasRef}
        role="img"
        aria-label="3D view of Bhai and its agents. Drag to rotate, click an agent to know its job."
      />
      <button
        type="button"
        className="chunk"
        id="full"
        onClick={onToggleFullView}
      >
        {fullView ? '✕ Close' : '⛶ Full view'}
      </button>
      <div className="cap" id="cap" aria-live="polite">
        {caption}
      </div>
    </div>
  );
}
