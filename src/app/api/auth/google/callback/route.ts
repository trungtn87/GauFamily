import { getCookie, isSecure, redirect, setCookie } from "@/lib/http";
import { timingSafeEqual } from "node:crypto";

import { query } from "@/lib/db";
import { createUserSession, safeReturnTo, userCookie } from "@/lib/user-auth";
import { OAUTH_STATE_COOKIE, googleOAuthCallbackUrl, googleOAuthOrigin, isValidGoogleIdentity, type GoogleTokenInfo } from "@/lib/google-auth";


function equalState(a?: string, b?: string) {
  if (!a || !b) return false;
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

function loginRedirect(request: Request, error: string) {
  const url = new URL("/dang-nhap", googleOAuthOrigin(new URL(request.url).origin));
  url.searchParams.set("error", error);
  try {
    const cookie=getCookie(request,OAUTH_STATE_COOKIE);
    const target=cookie && JSON.parse(Buffer.from(cookie,"base64url").toString("utf8")).returnTo;
    if(typeof target==="string")url.searchParams.set("returnTo",safeReturnTo(target));
  } catch { /* Invalid state has no trusted destination. */ }
  const response = redirect(url);
  setCookie(response, OAUTH_STATE_COOKIE, "", { path: "/", maxAge: 0 });
  return response;
}

export async function GET(request: Request) {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  if (!clientId || !clientSecret) return loginRedirect(request, "not_configured");

  const code = new URL(request.url).searchParams.get("code");
  const state = new URL(request.url).searchParams.get("state");
  const providerError = new URL(request.url).searchParams.get("error");
  if (providerError) return loginRedirect(request, "cancelled");
  if (!code || !state) return loginRedirect(request, "invalid_callback");

  let savedState = "";
  let returnTo = "/tai-khoan";
  try {
    const cookie = getCookie(request, OAUTH_STATE_COOKIE);
    const parsed = cookie ? JSON.parse(Buffer.from(cookie, "base64url").toString("utf8")) : null;
    savedState = typeof parsed?.state === "string" ? parsed.state : "";
    returnTo = safeReturnTo(typeof parsed?.returnTo === "string" ? parsed.returnTo : null);
  } catch {
    return loginRedirect(request, "invalid_state");
  }
  if (!equalState(state, savedState)) return loginRedirect(request, "invalid_state");

  const redirectUri = googleOAuthCallbackUrl(new URL(request.url).origin);

  try {
    const tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        code,
        grant_type: "authorization_code",
        redirect_uri: redirectUri,
      }),
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
    if (!tokenResponse.ok) return loginRedirect(request, "token_exchange_failed");

    const tokenBody = await tokenResponse.json() as { id_token?: string };
    if (!tokenBody.id_token) return loginRedirect(request, "missing_identity");

    const tokenInfoResponse = await fetch(
      `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(tokenBody.id_token)}`,
      { cache: "no-store", signal: AbortSignal.timeout(10_000) },
    );
    if (!tokenInfoResponse.ok) return loginRedirect(request, "invalid_identity");

    const profile = await tokenInfoResponse.json() as GoogleTokenInfo;
    if (!isValidGoogleIdentity(profile, clientId)) return loginRedirect(request, "invalid_identity");

    const rows = await query(
      `INSERT INTO users (google_sub, email, display_name, avatar_url)
       VALUES (?1, ?2, ?3, ?4)
       ON CONFLICT (google_sub) DO UPDATE
       SET email = excluded.email,
           display_name = excluded.display_name,
           avatar_url = excluded.avatar_url,
           updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'),
           last_login_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
       RETURNING id, email, display_name, avatar_url, family_access_status`,
      [profile.sub, profile.email, profile.name || profile.email.split("@")[0], profile.picture || null],
    );
    const row = rows[0];
    if (!row) return loginRedirect(request, "account_failed");

    const status=String(row.family_access_status);
    if (status !== "approved") {
      const response=loginRedirect(request,status === "blocked"?"blocked":status === "rejected"?"rejected":"pending");
      setCookie(response, userCookie.name,"",{path:"/",maxAge:0,httpOnly:true,sameSite:"lax"});
      return response;
    }
    const response = redirect(new URL(returnTo, googleOAuthOrigin(new URL(request.url).origin)));
    setCookie(response,
      userCookie.name,
      createUserSession({
        id: String(row.id),
        email: String(row.email),
        name: String(row.display_name),
        avatarUrl: row.avatar_url ? String(row.avatar_url) : null,
      }),
      {
        httpOnly: true,
        sameSite: "lax",
        secure: isSecure(request),
        path: "/",
        maxAge: userCookie.maxAge,
      },
    );
    setCookie(response, OAUTH_STATE_COOKIE, "", { path: "/", maxAge: 0 });
    return response;
  } catch (error) {
    console.error("Google OAuth callback failed", error instanceof Error ? error.name : "UnknownError");
    return loginRedirect(request, "auth_failed");
  }
}
