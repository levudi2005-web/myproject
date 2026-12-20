// Cross-studio handoff via localStorage. One pending handoff at a time,
// consumed only by its target studio and expired after 15 minutes.

const KEY = "usad_studio_handoff_v1";
const MAX_AGE_MS = 15 * 60 * 1000;
const MAX_BYTES = 4 * 1024 * 1024;

export function createHandoff({ target, kind, name, payload }) {
  const record = {
    target,
    kind,
    name: String(name || "USaD import").slice(0, 120),
    payload,
    createdAt: Date.now()
  };
  const text = JSON.stringify(record);
  if (text.length > MAX_BYTES) throw new Error("handoff_too_large");
  localStorage.setItem(KEY, text);
  return record;
}

export function peekHandoff() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || !parsed.target) return null;
    if (Date.now() - (parsed.createdAt || 0) > MAX_AGE_MS) {
      localStorage.removeItem(KEY);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function consumeHandoff(target) {
  const record = peekHandoff();
  if (!record) return null;
  if (record.target !== target) return null;
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
  return record;
}

export function clearHandoff() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}
