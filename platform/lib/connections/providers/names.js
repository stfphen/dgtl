// Display names for networks, on their own so a page can name a network
// without loading a provider (and its server-only code).
const NAMES = Object.freeze({ tiktok: "TikTok", instagram: "Instagram", mock: "Mock network" });
export const getProviderName = (key) => NAMES[key] || String(key || "");
