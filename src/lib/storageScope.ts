// The accepted Google publication is the switch. Never duplicate a legacy email
// refresh credential. A signed-out customer slot contains "null" (not absence).
export const LEGACY_SESSION_KEY = "cova-supabase-auth-v1";
export const CUSTOMER_SESSION_KEY = LEGACY_SESSION_KEY + "-customer";
export function sessionStorageKey(legacy: string, isolate = false, store = localStorage) {
  return isolate || store.getItem(CUSTOMER_SESSION_KEY) !== null ? legacy + "-customer" : legacy;
}
export function isSessionSlot(key: string | null) {
  return key === LEGACY_SESSION_KEY || key === CUSTOMER_SESSION_KEY;
}

const ACTIVE_STORAGE_IDENTITY_KEY = "cova-active-storage-identity-v1";

function normalizeIdentity(identity: string) {
  return encodeURIComponent(identity.trim().toLowerCase());
}

export function setActiveStorageIdentity(identity: string) {
  const normalized = normalizeIdentity(identity);
  if (normalized) {
    localStorage.setItem(sessionStorageKey(ACTIVE_STORAGE_IDENTITY_KEY), normalized);
  }
}

export function getActiveStorageIdentity() {
  return localStorage.getItem(sessionStorageKey(ACTIVE_STORAGE_IDENTITY_KEY)) || "";
}

export function clearActiveStorageIdentity() {
  localStorage.removeItem(sessionStorageKey(ACTIVE_STORAGE_IDENTITY_KEY));
}

export function scopedStorageKey(baseKey: string) {
  const identity = getActiveStorageIdentity();
  return identity ? `${baseKey}:${identity}` : `${baseKey}:signed-out`;
}

// Capture the destination with the snapshot. The shared pointer can revoke
// access, but can never redirect data to a different member's key.
export function captureOwnedStorageKey(base: string, owner: string, current: () => boolean, store = localStorage) {
  const identity = normalizeIdentity(owner);
  const key = `${base}:${identity}`;
  return () => {
    try {
      return identity && current() && store.getItem(sessionStorageKey(ACTIVE_STORAGE_IDENTITY_KEY, false, store)) === identity ? key : null;
    } catch { return null; }
  };
}

export function removeScopedStorage(baseKey: string) {
  localStorage.removeItem(scopedStorageKey(baseKey));
}

export function removeCurrentIdentityStorage() {
  removeNamespace(getActiveStorageIdentity() || 'signed-out');
}
export function removeDeletedOwnerStorage(owner: string) {
  if (!owner.trim()) throw new Error('Deleted owner missing.');
  removeNamespace(normalizeIdentity(owner));
}
function removeNamespace(identity: string) {
  const suffix = `:${identity}`;
  for (const storage of [localStorage, sessionStorage]) {
    const keys = Array.from({ length: storage.length }, (_value, index) => storage.key(index))
      .filter((key): key is string => Boolean(key?.startsWith("cova-") && key.endsWith(suffix)));
    keys.forEach((key) => storage.removeItem(key));
  }
}
