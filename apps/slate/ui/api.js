// The page's calls to the local server. Every one throws an Error whose message
// can be shown as written.

async function request(path, { method = "GET", body, headers } = {}) {
  const response = await fetch(path, {
    method,
    headers: { Accept: "application/json", ...(body !== undefined && !(body instanceof Blob) ? { "Content-Type": "application/json" } : {}), ...headers },
    body: body === undefined ? undefined : body instanceof Blob ? body : JSON.stringify(body)
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(data.error || `Request failed (${response.status}).`), { code: data.code, status: response.status });
  return data;
}

const p = (projectId, rest = "") => `/api/projects/${encodeURIComponent(projectId)}${rest}`;
const qs = (params) => {
  const query = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== false && v !== "")).toString();
  return query ? `?${query}` : "";
};

export const api = {
  state: () => request("/api/state"),
  createProject: (body) => request("/api/projects", { method: "POST", body }),
  project: (id) => request(p(id)),
  patchProject: (id, body) => request(p(id), { method: "PATCH", body }),
  deleteProject: (id) => request(p(id), { method: "DELETE" }),

  addNode: (id, body) => request(p(id, "/nodes"), { method: "POST", body }),
  patchNode: (id, nodeId, body) => request(p(id, `/nodes/${nodeId}`), { method: "PATCH", body }),
  deleteNode: (id, nodeId) => request(p(id, `/nodes/${nodeId}`), { method: "DELETE" }),
  addEdge: (id, body) => request(p(id, "/edges"), { method: "POST", body }),
  deleteEdge: (id, edgeId) => request(p(id, `/edges/${edgeId}`), { method: "DELETE" }),
  arrange: (id, sets) => request(p(id, "/arrange"), { method: "POST", body: { sets } }),
  tidy: (id) => request(p(id, "/tidy"), { method: "POST", body: {} }),

  /** Send an image's bytes. With a node it lands in that slot; with `recipe` it is stamped as the pack's picture. */
  upload: (id, file, { nodeId, shotId, recipe } = {}) =>
    request(p(id, `/assets${qs({ node: nodeId, shot: shotId, recipe: recipe ? 1 : "" })}`), {
      method: "POST",
      body: file,
      headers: { "Content-Type": "application/octet-stream", "X-Filename": encodeURIComponent(file.name || "image") }
    }),
  /** ClipVault, the owner's footage library, through Slate's own server: its state, a page of photos, one photo copied in. */
  clipvault: () => request("/api/clipvault"),
  clipvaultSearch: (q, page) => request(`/api/clipvault/search${qs({ q, page })}`),
  fromClipvault: (id, photoId) => request(p(id, "/assets/clipvault"), { method: "POST", body: { photoId } }),
  patchAsset: (id, assetId, body) => request(p(id, `/assets/${assetId}`), { method: "PATCH", body }),
  deleteAsset: (id, assetId) => request(p(id, `/assets/${assetId}`), { method: "DELETE" }),
  revealAsset: (id, assetId) => request(p(id, `/assets/${assetId}/reveal`), { method: "POST", body: {} }),
  attach: (id, body) => request(p(id, "/attach"), { method: "POST", body }),
  detach: (id, body) => request(p(id, "/detach"), { method: "POST", body }),

  exportNode: (id, nodeId) => request(p(id, "/export"), { method: "POST", body: nodeId ? { nodeId } : {} }),
  /** DGTL Studio, through Slate's own server. */
  universe: (path = "", method = "GET", body) => request(`/api/universe${path ? `/${path}` : ""}`, { method, body }),
  openExports: () => request("/api/exports", { method: "POST", body: {} }),
  undo: (id, undoId) => request(p(id, "/undo"), { method: "POST", body: { undoId } }),

  chatStatus: (refresh) => request(`/api/chat/status${refresh ? "?refresh=1" : ""}`),
  chatStop: () => request("/api/chat/stop", { method: "POST", body: {} }),
  threads: (id) => request(p(id, "/chat/threads")),
  thread: (id, threadId) => request(p(id, `/chat/threads/${threadId}`)),
  deleteThread: (id, threadId) => request(p(id, `/chat/threads/${threadId}`), { method: "DELETE" }),
  /** Start a turn. Returns the streaming Response: NDJSON, one event per line. */
  chatSend: (id, body) =>
    fetch(p(id, "/chat/messages"), { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/x-ndjson" }, body: JSON.stringify(body) })
};

/** The small preview ClipVault made of one of its photos. */
export const clipvaultThumb = (photoId) => `/api/clipvault/thumb/${encodeURIComponent(photoId)}`;

export const assetUrl = (projectId, assetId) => p(projectId, `/assets/${assetId}/file`);

/** Copy text. The clipboard API needs a secure context, which a WebView on 127.0.0.1 may not be, so fall back to a selection. */
export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.className = "sl-offscreen";
    document.body.appendChild(area);
    area.select();
    let ok = false;
    try {
      ok = document.execCommand("copy");
    } catch {
      ok = false;
    }
    area.remove();
    return ok;
  }
}

export const imageFiles = (list) => [...(list || [])].filter((file) => /^image\//.test(file.type) || /\.(png|jpe?g|webp|gif|avif)$/i.test(file.name || ""));

/** An episode's mix, or its plain read. The version changes with the file, so a new mix is never played from memory. */
export const podcastSound = (slug, which, version) => `/api/universe/podcast/${encodeURIComponent(slug)}/${which}.mp3?v=${encodeURIComponent(version)}`;

/** A picture or reel the studio made. */
export const studioFile = (file) => `/api/universe/out/${file.split("/").map(encodeURIComponent).join("/")}`;
