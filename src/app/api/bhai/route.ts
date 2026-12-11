import { NextResponse } from 'next/server';
import {
  type BhaiStreamEvent,
  runBhaiOrchestration,
} from '@/lib/agent/orchestrator';
import { BhaiRequestSchema } from '@/lib/agent/schemas';

export async function POST(req: Request) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  const parsed = BhaiRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Validation failed', issues: parsed.error.flatten() },
      { status: 400 },
    );
  }

  const { studentId, query, history, simulateFallback } = parsed.data;
  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      const send = (ev: BhaiStreamEvent) => {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(ev)}\n\n`));
      };

      try {
        await runBhaiOrchestration({
          studentId,
          query,
          history,
          simulateFallback,
          emit: send,
        });
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Orchestrator error';
        send({
          type: 'pill',
          id: 'err',
          text: `Error: ${message}`,
          status: 'warn',
        });
        send({ type: 'done' });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
    },
  });
}
