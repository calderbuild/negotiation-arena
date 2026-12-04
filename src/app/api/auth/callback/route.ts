import {
  consumeStateCookie,
  exchangeCode,
  fetchUserInfo,
  setSession,
} from "@/lib/auth";
import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const origin = req.nextUrl.origin;
  const code = req.nextUrl.searchParams.get("code");
  const state = req.nextUrl.searchParams.get("state");

  if (!code || !state) {
    return NextResponse.redirect(`${origin}/?error=missing_params`);
  }

  const savedState = await consumeStateCookie();
  if (savedState !== state) {
    return NextResponse.redirect(`${origin}/?error=auth_failed`);
  }

  try {
    const redirectUri = `${origin}/api/auth/callback`;
    const tokens = await exchangeCode(code, redirectUri);
    const user = await fetchUserInfo(tokens.accessToken);

    await setSession({
      accessToken: tokens.accessToken,
      user,
      expiresAt: Date.now() + Math.min(tokens.expiresIn, 7200) * 1000,
    });

    return NextResponse.redirect(`${origin}/negotiate/new`);
  } catch {
    return NextResponse.redirect(`${origin}/?error=auth_failed`);
  }
}
