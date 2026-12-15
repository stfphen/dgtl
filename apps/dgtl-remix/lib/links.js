// YouTube links: accept the shapes people paste and turn them into one
// canonical watch URL, built from the 11-character video id alone. Nothing
// else from the pasted text reaches yt-dlp, so a link can't smuggle in an
// option, a playlist, another site or a local file.

const HOSTS = new Set(["youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com", "youtu.be", "www.youtu.be"]);
const ID = /^[A-Za-z0-9_-]{11}$/;

/** The canonical https://www.youtube.com/watch?v=<id> for a pasted link, or null. */
export function canonicalYouTube(input) {
  const text = String(input ?? "").trim();
  if (!text || text.length > 500 || /\s/.test(text)) return null;
  let url;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  if (url.username || url.password || (url.port && url.port !== "443" && url.port !== "80")) return null;
  const host = url.hostname.toLowerCase();
  if (!HOSTS.has(host)) return null;
  let id = null;
  if (host.endsWith("youtu.be")) id = url.pathname.split("/")[1];
  else if (url.pathname === "/watch") id = url.searchParams.get("v");
  else {
    const m = /^\/(shorts|live|embed|v)\/([^/?#]+)/.exec(url.pathname);
    if (m) id = m[2];
  }
  return id && ID.test(id) ? `https://www.youtube.com/watch?v=${id}` : null;
}
