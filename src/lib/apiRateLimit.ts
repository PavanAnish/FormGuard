interface WindowState {
  count: number;
  resetsAt: number;
}

const windows = new Map<string, WindowState>();

export function checkRateLimit(key: string, options: { now?: number; limit?: number; windowMs?: number } = {}) {
  const now = options.now ?? Date.now();
  const limit = options.limit ?? 12;
  const windowMs = options.windowMs ?? 15 * 60 * 1000;
  let window = windows.get(key);
  if (!window || window.resetsAt <= now) {
    window = { count: 0, resetsAt: now + windowMs };
    windows.set(key, window);
  }
  window.count += 1;

  if (windows.size > 5000) {
    for (const [entryKey, value] of windows) if (value.resetsAt <= now) windows.delete(entryKey);
  }

  return {
    allowed: window.count <= limit,
    remaining: Math.max(0, limit - window.count),
    retryAfterSeconds: Math.max(1, Math.ceil((window.resetsAt - now) / 1000)),
  };
}
