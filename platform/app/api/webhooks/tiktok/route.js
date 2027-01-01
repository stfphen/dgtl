import { NextResponse } from "next/server";
import { tiktokConfig, verifyTiktokWebhook } from "../../../../lib/connections/providers/tiktok";
import { connectionsDatabaseAvailable, revokeByProviderAccount } from "../../../../lib/connections/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// TikTok's notices. Authenticated by TikTok's signature over the raw body
// (verifyTiktokWebhook), never by a session. The one event acted on is
// "authorization.removed": the creator took access away inside TikTok, so
// their token, profile, posts and numbers are deleted here too. TikTok retries
// for 72 hours and may repeat itself, so a sign-in newer than the notice stays.
export async function POST(request) {
  const raw = await request.text();
  const config = tiktokConfig();
  const valid = config.enabled && await verifyTiktokWebhook({ header: request.headers.get("tiktok-signature"), rawBody: raw, clientSecret: config.clientSecret });
  if (!valid) return NextResponse.json({ error: "Bad signature." }, { status: 401 });

  let event = null;
  try {
    event = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "Bad body." }, { status: 400 });
  }
  if (event?.client_key !== config.clientKey) return NextResponse.json({ error: "Wrong app." }, { status: 400 });
  if (event.event === "authorization.removed" && event.user_openid && connectionsDatabaseAvailable()) {
    // create_time is in seconds. Without one, nothing says the notice is newer than the sign-in, so "now" is used.
    const removedAt = Number(event.create_time) > 0 ? new Date(Number(event.create_time) * 1000) : new Date();
    await revokeByProviderAccount({ provider: "tiktok", providerAccountId: String(event.user_openid), before: removedAt, reason: "provider" });
  }
  return NextResponse.json({ ok: true });
}
