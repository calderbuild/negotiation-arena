import { getSession } from "@/lib/auth";
import { restoreSession, runNegotiation } from "@/lib/negotiation";
import { openOwnedTicket, sealState } from "@/lib/protected-state";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const login = await getSession();
  if (!login) return Response.json({ error: "请先登录 SecondMe" }, { status: 401 });
  const { id } = await params;
  const body = await req.json().catch(() => null);
  const ticket = openOwnedTicket("negotiation", body?.ticket, login.user.userId, id);
  if (!ticket) return Response.json({ error: "此谈判已失效，请重新创建" }, { status: 403 });

  const session = restoreSession(ticket.config);
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (event: string, data: unknown) => {
        if (req.signal.aborted) return;
        const payload = event === "done" ? {
          session_id: id, summary_ticket: sealState("summary", { ...ticket, messages: session.messages }),
        } : data;
        controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`));
      };
      try {
        await runNegotiation(session, login.accessToken, send);
      } finally {
        if (!req.signal.aborted) controller.close();
      }
    },
  });
  return new Response(stream, { headers: {
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "private, no-store, no-transform",
    "Content-Encoding": "none",
  } });
}
