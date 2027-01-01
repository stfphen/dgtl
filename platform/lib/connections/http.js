// Connected accounts — small helpers the creator routes share.

import { NextResponse } from "next/server";
import { CREATOR_COOKIE } from "./session.js";

/** A 303 to a path on this host. Relative on purpose: cookies are host-scoped. */
export const seeOther = (location) => new NextResponse(null, { status: 303, headers: { Location: location, "cache-control": "no-store" } });

export const joinPath = (slug, params = {}) => {
  const query = new URLSearchParams(Object.entries(params).filter(([, value]) => value)).toString();
  return `/join/${encodeURIComponent(slug || "")}${query ? `?${query}` : ""}`;
};

/**
 * A form post that changes something must come from this site's own pages.
 * Browsers send Sec-Fetch-Site; the session cookie is SameSite=Lax as well.
 */
export function sameSite(request) {
  const site = request.headers.get("sec-fetch-site");
  return !site || site === "same-origin" || site === "none";
}

export function clearCreatorCookie(response) {
  response.cookies.set(CREATOR_COOKIE, "", { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 0 });
  return response;
}
