import { getSession } from "@/lib/auth";
import { generateSummary } from "@/lib/negotiation";
import { openOwnedTicket } from "@/lib/protected-state";

export const maxDuration = 60;

export async function POST(req: Request) {
  const login = await getSession();
  if (!login) return Response.json({ error: "请先登录 SecondMe" }, { status: 401 });
  const body = await req.json().catch(() => null);
  const ticket = openOwnedTicket("summary", body?.ticket, login.user.userId, body?.id);
  if (!ticket) return Response.json({ error: "此谈判报告已失效，请重新创建谈判" }, { status: 403 });
  const { config, messages } = ticket;
  const summary = await generateSummary(
    config.topic, config.position_a, config.position_b, messages,
    login.accessToken, config.red_line_a, config.red_line_b,
  );
  return Response.json(summary, { headers: { "Cache-Control": "private, no-store" } });
}
