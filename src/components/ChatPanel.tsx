'use client';

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { ActionCard, ChatMessage, PersonaId, TraceData } from '@/types/bhai';

interface ChatPanelProps {
  messages: ChatMessage[];
  starters: string[];
  busy: boolean;
  failPrimary: boolean;
  addedPlanBlocks: string[];
  onToggleFailPrimary: (v: boolean) => void;
  onAsk: (q: string) => void;
  onAction: (card: ActionCard, ownerId: PersonaId, btnEl: HTMLElement | null) => void;
  onShowTrace: (trace: TraceData) => void;
  onReset: () => void;
}

interface SpeechRecognitionInstance {
  lang: string;
  onresult: ((ev: { results: { [index: number]: { [index: number]: { transcript: string } } } }) => void) | null;
  onerror: (() => void) | null;
  start: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionInstance;

export function ChatPanel({
  messages,
  starters,
  busy,
  failPrimary,
  addedPlanBlocks,
  onToggleFailPrimary,
  onAsk,
  onAction,
  onShowTrace,
  onReset,
}: ChatPanelProps) {
  const [query, setQuery] = useState('');
  const [placeholder, setPlaceholder] = useState('Bol bhai, kya scene hai?');
  const chatRef = useRef<HTMLDivElement | null>(null);

  const micSupported = useSyncExternalStore(
    () => () => {},
    () => {
      const win = window as unknown as {
        SpeechRecognition?: SpeechRecognitionCtor;
        webkitSpeechRecognition?: SpeechRecognitionCtor;
      };
      return Boolean(win.SpeechRecognition || win.webkitSpeechRecognition);
    },
    () => false,
  );

  useEffect(() => {
    if (chatRef.current) {
      chatRef.current.scrollTop = chatRef.current.scrollHeight;
    }
  }, [messages]);

  const handleMic = () => {
    const win = window as unknown as {
      SpeechRecognition?: SpeechRecognitionCtor;
      webkitSpeechRecognition?: SpeechRecognitionCtor;
    };
    const SR = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SR) return;
    const r = new SR();
    r.lang = 'en-IN';
    r.onresult = (e) => {
      const transcript = e.results[0]?.[0]?.transcript;
      if (transcript) setQuery(transcript);
    };
    r.onerror = () => setPlaceholder('Mic nahi chala, type karo');
    r.start();
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || !query.trim()) return;
    const q = query;
    setQuery('');
    onAsk(q);
  };

  return (
    <>
      <div id="chat" ref={chatRef} aria-live="polite">
        {messages.map((m) =>
          m.role === 'me' ? (
            <div key={m.id} className="msg me">
              {m.text}
            </div>
          ) : (
            <div key={m.id} className="msg bhai">
              {m.pills && m.pills.length > 0 && (
                <div className="pills">
                  {m.pills.map((p) => (
                    <span key={p.id} className={`pill ${p.status}`}>
                      {p.text}
                    </span>
                  ))}
                </div>
              )}
              {m.html !== undefined && (
                <div
                  className={`body${m.streaming ? ' cursor' : ''}`}
                  dangerouslySetInnerHTML={{ __html: m.html }}
                />
              )}
              {m.cards && m.cards.length > 0 && (
                <div className="cards">
                  {m.cards.map((c, idx) => {
                    const isAlreadyAdded =
                      c.type === 'SCHEDULE_REVISION' &&
                      addedPlanBlocks.includes(`${m.ownerId}:${c.sub}`);
                    return (
                      <button
                        key={`${m.id}-card-${idx}`}
                        type="button"
                        className="chunk"
                        onClick={(e) =>
                          onAction(c, m.ownerId, e.currentTarget)
                        }
                      >
                        {isAlreadyAdded ? '✓ Plan added' : c.label}
                      </button>
                    );
                  })}
                </div>
              )}
              {m.trace && (
                <button
                  type="button"
                  className="tracebtn"
                  onClick={() => onShowTrace(m.trace!)}
                >
                  Trace: {m.trace.toolsCalled.length} tools,{' '}
                  {m.trace.totalLatencyMs} ms
                  {m.trace.fallbackTriggered ? ', fallback' : ''}
                  {m.trace.cacheHit ? ', cacheHit: true' : ''}
                </button>
              )}
            </div>
          ),
        )}
      </div>

      <div className="starters" id="starters">
        {starters.map((q) => (
          <button
            key={q}
            type="button"
            className="chunk"
            disabled={busy}
            onClick={() => onAsk(q)}
          >
            {q}
          </button>
        ))}
      </div>

      <form id="form" onSubmit={handleSubmit}>
        {micSupported && (
          <button
            type="button"
            className="chunk"
            id="mic"
            title="Bol ke poochho"
            onClick={handleMic}
          >
            🎤
          </button>
        )}
        <input
          id="q"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={placeholder}
          autoComplete="off"
          aria-label="Ask Bhai"
        />
        <button type="submit" className="chunk on" id="send" disabled={busy}>
          Bhej
        </button>
      </form>

      <div className="opts">
        <label>
          <input
            type="checkbox"
            id="fail"
            checked={failPrimary}
            onChange={(e) => onToggleFailPrimary(e.target.checked)}
          />{' '}
          Primary model fail karo (fallback test)
        </label>
        <span>Seeded student dataset • Live AI tool-calling</span>
        <button
          type="button"
          className="item"
          id="reset"
          disabled={busy}
          onClick={onReset}
        >
          Demo data reset
        </button>
      </div>
    </>
  );
}
