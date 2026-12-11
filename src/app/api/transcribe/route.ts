import { NextResponse } from 'next/server';

export async function POST(req: Request) {
  const groqKey = process.env.GROQ_API_KEY?.trim();
  if (!groqKey) {
    return NextResponse.json(
      { error: 'Speech transcription key not configured' },
      { status: 503 },
    );
  }

  try {
    const incoming = await req.formData();
    const audio = incoming.get('file');
    if (!(audio instanceof Blob) || audio.size === 0) {
      return NextResponse.json(
        { error: 'Missing audio recording' },
        { status: 400 },
      );
    }

    const forward = new FormData();
    forward.append('file', audio, 'voice.webm');
    forward.append('model', 'whisper-large-v3-turbo');
    forward.append('response_format', 'json');

    const res = await fetch(
      'https://api.groq.com/openai/v1/audio/transcriptions',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${groqKey}`,
        },
        body: forward,
        signal: AbortSignal.timeout(15000),
      },
    );

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      return NextResponse.json(
        { error: `Transcription failed (${res.status}): ${errText}` },
        { status: 502 },
      );
    }

    const data = (await res.json()) as { text?: string };
    return NextResponse.json({ text: (data.text ?? '').trim() });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Transcription error';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
