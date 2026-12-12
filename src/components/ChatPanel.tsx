'use client';

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { showToast } from '@/lib/effects';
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
  interimResults: boolean;
  onresult: ((ev: { results: { [index: number]: { [index: number]: { transcript: string } } } }) => void) | null;
  onerror: ((ev: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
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
  const [micState, setMicState] = useState<'idle' | 'listening' | 'transcribing'>('idle');
  const chatRef = useRef<HTMLDivElement | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  const micSupported = useSyncExternalStore(
    () => () => {},
    () => {
      const win = window as unknown as {
        SpeechRecognition?: SpeechRecognitionCtor;
        webkitSpeechRecognition?: SpeechRecognitionCtor;
      };
      const hasMediaRecorder =
        typeof MediaRecorder !== 'undefined' &&
        Boolean(navigator.mediaDevices?.getUserMedia);
      const hasSpeechApi = Boolean(
        win.SpeechRecognition || win.webkitSpeechRecognition,
      );
      return hasMediaRecorder || hasSpeechApi;
    },
    () => false,
  );

  useEffect(() => {
    if (chatRef.current) {
      chatRef.current.scrollTop = chatRef.current.scrollHeight;
    }
  }, [messages]);

  useEffect(() => {
    return () => {
      recorderRef.current?.stop();
      streamRef.current?.getTracks().forEach((t) => t.stop());
      recognitionRef.current?.stop();
    };
  }, []);

  const startWebSpeechFallback = () => {
    const win = window as unknown as {
      SpeechRecognition?: SpeechRecognitionCtor;
      webkitSpeechRecognition?: SpeechRecognitionCtor;
    };
    const SR = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SR) {
      setMicState('idle');
      setPlaceholder('Mic nahi chala, type karo');
      showToast('Browser mic support nahi hai, type karo');
      return;
    }

    const r = new SR();
    recognitionRef.current = r;
    r.lang = 'en-IN';
    r.interimResults = true;
    setMicState('listening');
    setPlaceholder('Sun raha hoon... bol bhai');

    r.onresult = (e) => {
      const result = e.results[0];
      const transcript = result?.[0]?.transcript;
      if (transcript) setQuery(transcript);
    };
    r.onerror = (ev) => {
      setMicState('idle');
      setPlaceholder('Mic nahi chala, type karo');
      showToast(`Mic error (${ev.error ?? 'blocked'}). Type karke bhej!`);
    };
    r.onend = () => {
      recognitionRef.current = null;
      setMicState('idle');
      setPlaceholder('Bol bhai, kya scene hai?');
    };
    r.start();
  };

  const handleMic = async () => {
    if (micState === 'transcribing') return;

    // Stop active recording / listening on second click
    if (micState === 'listening') {
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        recorderRef.current.stop();
      }
      if (recognitionRef.current) {
        recognitionRef.current.stop();
      }
      return;
    }

    const hasMedia =
      typeof MediaRecorder !== 'undefined' &&
      Boolean(navigator.mediaDevices?.getUserMedia);

    if (!hasMedia) {
      startWebSpeechFallback();
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      chunksRef.current = [];

      const mimeType = MediaRecorder.isTypeSupported('audio/webm')
        ? 'audio/webm'
        : undefined;
      const recorder = new MediaRecorder(
        stream,
        mimeType ? { mimeType } : undefined,
      );
      recorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };

      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
        recorderRef.current = null;

        const blob = new Blob(chunksRef.current, {
          type: mimeType || 'audio/webm',
        });
        chunksRef.current = [];

        if (blob.size < 400) {
          setMicState('idle');
          setPlaceholder('Bol bhai, kya scene hai?');
          showToast('Awaz record nahi hui, phir bol');
          return;
        }

        setMicState('transcribing');
        setPlaceholder('Awaz samajh raha hoon...');

        try {
          const form = new FormData();
          form.append('file', blob, 'voice.webm');
          const res = await fetch('/api/transcribe', {
            method: 'POST',
            body: form,
          });
          if (res.status === 503) {
            // No server Whisper key configured — fall back to browser speech API
            setPlaceholder('Bol bhai, kya scene hai?');
            startWebSpeechFallback();
            return;
          }
          if (!res.ok) {
            throw new Error(`HTTP ${res.status}`);
          }
          const data = (await res.json()) as { text?: string };
          if (data.text) {
            setQuery((prev) => (prev ? `${prev} ${data.text}` : data.text!));
            showToast('Voice captured!');
          } else {
            showToast('Kuch sunai nahi diya, phir try kar');
          }
        } catch {
          showToast('Voice transcribe fail hua, type karo');
        } finally {
          setMicState('idle');
          setPlaceholder('Bol bhai, kya scene hai?');
        }
      };

      recorder.start();
      setMicState('listening');
      setPlaceholder('Sun raha hoon... (click ⏹ to stop)');
    } catch {
      // Permission denied or mic unavailable -> try Web Speech or notify user
      showToast('Mic permission allow karo browser mein');
      setPlaceholder('Mic permission blocked, type karo');
      setMicState('idle');
    }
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
            className={`chunk${micState === 'listening' ? ' listening' : ''}`}
            id="mic"
            title={
              micState === 'listening'
                ? 'Stop recording'
                : 'Bol ke poochho (Groq Whisper)'
            }
            disabled={busy || micState === 'transcribing'}
            onClick={() => void handleMic()}
          >
            {micState === 'listening'
              ? '⏹'
              : micState === 'transcribing'
                ? '⏳'
                : '🎤'}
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
        <label
          style={{
            cursor: 'pointer',
            fontWeight: failPrimary ? 700 : 500,
            color: failPrimary ? 'var(--rani)' : undefined,
          }}
        >
          <input
            type="checkbox"
            id="fail"
            checked={failPrimary}
            onChange={(e) => onToggleFailPrimary(e.target.checked)}
          />{' '}
          Primary model fail karo (fallback test){failPrimary ? ' — ON' : ''}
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
