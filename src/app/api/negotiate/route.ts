import { getSession } from "@/lib/auth";
import { createNegotiationConfig } from "@/lib/negotiation";
import { sealState } from "@/lib/protected-state";
import type { CreateNegotiationRequest } from "@/lib/types";

export async function POST(req: Request) {
  const login = await getSession();
  if (!login) return Response.json({ error: "请先登录 SecondMe" }, { status: 401 });

  const body: CreateNegotiationRequest | null = await req.json().catch(() => null);
  const idPattern = /^[a-zA-Z0-9_-]{1,128}$/;
  if (!body || ![body.topic, body.position_a, body.position_b].every(
    value => typeof value === "string" && value.trim().length > 0,
  ) || ![body.instance_a_id, body.instance_b_id].every(
    value => typeof value === "string" && idPattern.test(value),
  ) || ![body.instance_a_name, body.instance_b_name, body.red_line_a, body.red_line_b].every(
    value => value == null || typeof value === "string",
  )) {
    return Response.json({ error: "谈判参数无效" }, { status: 400 });
  }
  const config = createNegotiationConfig(body);
  const ticket = sealState("negotiation", { config, owner: login.user.userId, expiresAt: login.expiresAt });
  return Response.json({ session_id: config.id, session_config: ticket }, {
    headers: { "Cache-Control": "private, no-store" },
  });
}
