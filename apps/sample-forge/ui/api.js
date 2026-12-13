// The page's one way to call the local API (same origin; the session cookie
// rides along). JSON in, JSON out; a failure throws with the server's message.

async function parse(response) {
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data.error || `Request failed (${response.status}).`);
    error.code = data.code;
    error.status = response.status;
    throw error;
  }
  return data;
}

export async function api(path, { method = "GET", body } = {}) {
  const response = await fetch(path, {
    method,
    headers: { Accept: "application/json", ...(body !== undefined ? { "Content-Type": "application/json" } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined
  });
  return parse(response);
}

/** Send raw bytes (an audio file or a WAV export). */
export async function upload(path, data, headers = {}) {
  const response = await fetch(path, {
    method: "POST",
    headers: { Accept: "application/json", "Content-Type": "application/octet-stream", ...headers },
    body: data
  });
  return parse(response);
}
