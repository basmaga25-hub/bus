const SNAPSHOT_SYNC_STORAGE_KEY = 'obus.snapshot.sync.v1';
const SNAPSHOT_SYNC_EVENT = 'obus:snapshot-sync';

function safeParse(value) {
  try {
    return JSON.parse(value);
  } catch (_error) {
    return null;
  }
}

export function publishSnapshotSync(payload = {}) {
  if (typeof window === 'undefined') {
    return;
  }

  const body = {
    generatedAt: String(payload.generatedAt || '').trim(),
    source: String(payload.source || '').trim() || 'backend-snapshot',
    emittedAt: new Date().toISOString()
  };

  try {
    window.localStorage.setItem(SNAPSHOT_SYNC_STORAGE_KEY, JSON.stringify(body));
  } catch (_error) {
    // Ignore storage write failures (private mode / quota).
  }

  window.dispatchEvent(new CustomEvent(SNAPSHOT_SYNC_EVENT, { detail: body }));
}

export function readSnapshotSyncFromStorage() {
  if (typeof window === 'undefined') {
    return null;
  }

  const raw = window.localStorage.getItem(SNAPSHOT_SYNC_STORAGE_KEY);
  if (!raw) {
    return null;
  }

  const parsed = safeParse(raw);
  if (!parsed || typeof parsed !== 'object') {
    return null;
  }

  return parsed;
}

export { SNAPSHOT_SYNC_EVENT, SNAPSHOT_SYNC_STORAGE_KEY };
