'use client';

const INKS = ['#1d3fa8', '#c92a2a', '#e0b800', '#14724a', '#7a3db8'];
const CONFETTI_COLORS = ['#1d3fa8', '#c92a2a', '#ffe45c', '#14724a'];

export const prefersReducedMotion = (): boolean =>
  typeof window !== 'undefined' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export function showToast(text: string): void {
  if (typeof document === 'undefined') return;
  const d = document.createElement('div');
  d.className = 'toast';
  d.textContent = text;
  document.body.append(d);
  setTimeout(() => d.remove(), 2400);
}

export function confetti(): void {
  if (typeof document === 'undefined' || prefersReducedMotion()) return;
  for (let i = 0; i < 90; i++) {
    const c = document.createElement('i');
    c.className = 'conf';
    c.style.left = `${Math.random() * 100}vw`;
    c.style.background = CONFETTI_COLORS[i % CONFETTI_COLORS.length]!;
    document.body.append(c);
    c.animate(
      [
        { transform: 'translateY(0) rotate(0)' },
        {
          transform: `translateY(105vh) rotate(${Math.random() * 900}deg)`,
        },
      ],
      {
        duration: 1200 + Math.random() * 1400,
        delay: Math.random() * 300,
      },
    ).onfinish = () => c.remove();
  }
}

export function burst(x: number, y: number): void {
  if (typeof document === 'undefined' || prefersReducedMotion()) return;
  for (let i = 0; i < 16; i++) {
    const s = document.createElement('i');
    s.className = 'spark';
    s.style.cssText = `left:${x}px;top:${y}px;background:${INKS[i % INKS.length]}`;
    document.body.append(s);
    const a = (i / 16) * Math.PI * 2;
    const r = 35 + Math.random() * 45;
    s.animate(
      [
        { transform: 'none' },
        {
          transform: `translate(${Math.cos(a) * r}px,${Math.sin(a) * r}px) rotate(220deg) scale(0)`,
        },
      ],
      { duration: 600, easing: 'cubic-bezier(.2,.8,.3,1)' },
    ).onfinish = () => s.remove();
  }
}

export function flyTasks(fromEl: HTMLElement | null, count: number): void {
  if (typeof document === 'undefined' || prefersReducedMotion() || !fromEl)
    return;
  const planEl = document.getElementById('plan');
  if (!planEl) return;
  const a = fromEl.getBoundingClientRect();
  const b = planEl.getBoundingClientRect();
  for (let i = 0; i < count; i++) {
    const g = document.createElement('div');
    g.className = 'ghost';
    g.textContent = '+ task';
    g.style.cssText = `left:${a.left}px;top:${a.top}px`;
    document.body.append(g);
    g.animate(
      [
        { transform: 'none' },
        {
          transform: `translate(${(b.left - a.left) / 2}px,${(b.top - a.top) / 2 - 110}px) scale(1.3) rotate(8deg)`,
        },
        {
          transform: `translate(${b.left - a.left + 30}px,${b.top - a.top + 30}px) scale(.4)`,
          opacity: 0.2,
        },
      ],
      {
        duration: 850,
        delay: i * 130,
        easing: 'ease-in-out',
        fill: 'backwards',
      },
    ).onfinish = () => g.remove();
  }
}

export function paperPlane(): void {
  if (typeof document === 'undefined' || prefersReducedMotion()) return;
  const sendEl = document.getElementById('send');
  const chatEl = document.getElementById('chat');
  if (!sendEl || !chatEl) return;
  const a = sendEl.getBoundingClientRect();
  const b = chatEl.getBoundingClientRect();
  const p = document.createElement('div');
  p.className = 'plane';
  p.textContent = '➤';
  p.style.cssText = `left:${a.left}px;top:${a.top}px`;
  document.body.append(p);
  p.animate(
    [
      { transform: 'rotate(-40deg)' },
      { transform: 'translate(-220px,-120px) rotate(-190deg) scale(1.7)' },
      {
        transform: `translate(${b.right - a.left - 80}px,${b.top - a.top + 70}px) rotate(-390deg) scale(.4)`,
        opacity: 0,
      },
    ],
    { duration: 900, easing: 'ease-in-out' },
  ).onfinish = () => p.remove();
}

export function slamStamp(text: string): void {
  if (typeof document === 'undefined') return;
  const sideEl = document.getElementById('side');
  if (!sideEl) return;
  const r = sideEl.getBoundingClientRect();
  const d = document.createElement('div');
  d.className = 'stamp';
  d.textContent = text;
  d.style.cssText = `left:${r.left + r.width / 2}px;top:${Math.min(window.innerHeight * 0.55, r.top + 240)}px`;
  document.body.append(d);
  setTimeout(() => d.remove(), 1700);
  if (!prefersReducedMotion()) {
    setTimeout(() => {
      document.body.classList.add('quake');
      setTimeout(() => document.body.classList.remove('quake'), 420);
    }, 280);
  }
}
