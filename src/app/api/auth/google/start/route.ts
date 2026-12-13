import { isSecure, redirect, setCookie } from "@/lib/http";
import { randomBytes } from "node:crypto";

import { safeReturnTo, OAUTH_STATE_COOKIE, isGoogleAuthConfigured, googleOAuthCallbackUrl, googleOAuthOrigin } from "@/lib/google-auth";


const STATE_MAX_AGE_SECONDS = 10 * 60;

export async function GET(request: Request) {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  if (!isGoogleAuthConfigured()) {
    const url = new URL("/dang-nhap", googleOAuthOrigin(new URL(request.url).origin));
    url.searchParams.set("error", "not_configured");
    url.searchParams.set("returnTo",safeReturnTo(new URL(request.url).searchParams.get("returnTo")));
    return redirect(url);
  }

  const state = randomBytes(24).toString("base64url");
  const returnTo = safeReturnTo(new URL(request.url).searchParams.get("returnTo"));
  const redirectUri = googleOAuthCallbackUrl(new URL(request.url).origin);

  const authorizeUrl = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  authorizeUrl.searchParams.set("client_id", clientId!);
  authorizeUrl.searchParams.set("redirect_uri", redirectUri);
  authorizeUrl.searchParams.set("response_type", "code");
  authorizeUrl.searchParams.set("scope", "openid email profile");
  authorizeUrl.searchParams.set("state", state);
  authorizeUrl.searchParams.set("prompt", "select_account");

  const response = redirect(authorizeUrl);
  setCookie(response,
    OAUTH_STATE_COOKIE,
    Buffer.from(JSON.stringify({ state, returnTo })).toString("base64url"),
    {
      httpOnly: true,
      sameSite: "lax",
      secure: isSecure(request),
      path: "/",
      maxAge: STATE_MAX_AGE_SECONDS,
    },
  );
  return response;
}
