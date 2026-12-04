import { clearSession } from "@/lib/auth";
import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    await clearSession();
  } catch {
    return NextResponse.json({ error: "暂时无法注销，请重试" }, { status: 503 });
  }
  return NextResponse.redirect(`${req.nextUrl.origin}/`);
}
