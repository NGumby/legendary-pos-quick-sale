const IDLE_LIMIT_MS = 5 * 60 * 1000;

export async function readQuickSaleSettings(storage, key, cleanSettings) {
  let entry;
  try {
    entry = await storage.get(key);
  } catch {
    return null;
  }
  if (!entry) return null;
  const settings = cleanSettings(entry);
  const now = Date.now();
  const age = now - entry.lastUsedAt;
  const fresh = Number.isFinite(entry.lastUsedAt) && age >= 0 && age < IDLE_LIMIT_MS;
  if (fresh) await writeQuickSaleSettings(storage, key, settings, now);
  return {settings, fresh};
}

export async function writeQuickSaleSettings(storage, key, settings, now = Date.now()) {
  try {
    await storage.set(key, {...settings, lastUsedAt: now});
  } catch { /* Settings remain usable if local storage is unavailable. */ }
}
