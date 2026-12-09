// A fresh accepted provider login is the switch. Never duplicate a legacy email
// refresh credential. A signed-out customer slot contains "null" (not absence).
export const LEGACY_SESSION_KEY = "cova-supabase-auth-v1";
export const CUSTOMER_SESSION_KEY = LEGACY_SESSION_KEY + "-customer";
export type SessionSlot = 'legacy' | 'customer';
export function slotStorageKey(legacy: string, slot: SessionSlot) {
  return slot === 'customer' ? legacy + "-customer" : legacy;
}
export function sessionStorageKey(legacy: string, isolate = false, store = localStorage) {
  return slotStorageKey(legacy, isolate || store.getItem(CUSTOMER_SESSION_KEY) !== null ? 'customer' : 'legacy');
}
export function isSessionSlot(key: string | null) {
  return key === LEGACY_SESSION_KEY || key === CUSTOMER_SESSION_KEY;
}

const ACTIVE_STORAGE_IDENTITY_KEY = "cova-active-storage-identity-v1";

function normalizeIdentity(identity: string) {
  return encodeURIComponent(identity.trim().toLowerCase());
}

export function setActiveStorageIdentity(identity: string, isolate = false) {
  const normalized = normalizeIdentity(identity);
  if (normalized) {
    localStorage.setItem(sessionStorageKey(ACTIVE_STORAGE_IDENTITY_KEY, isolate), normalized);
  }
}

function activeIdentityKey(slot?: SessionSlot) {
  return slot ? slotStorageKey(ACTIVE_STORAGE_IDENTITY_KEY, slot) : sessionStorageKey(ACTIVE_STORAGE_IDENTITY_KEY);
}
export function getActiveStorageIdentity(slot?: SessionSlot) {
  return localStorage.getItem(activeIdentityKey(slot)) || "";
}

export function clearActiveStorageIdentity(slot?: SessionSlot) {
  localStorage.removeItem(activeIdentityKey(slot));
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
export const LOGIN_POLICY_PREFIX = 'cova.policy.v1/';
function removeNamespace(identity: string) {
  const suffix = `:${identity}`;
  const policySuffix = encodeURIComponent(suffix); // loginOf ends in ':' + normalized owner.
  for (const storage of [localStorage, sessionStorage]) {
    const keys = Array.from({ length: storage.length }, (_value, index) => storage.key(index))
      .filter((key): key is string => key !== null && (
        (key.startsWith("cova-") && key.endsWith(suffix)) ||
        (key.startsWith(LOGIN_POLICY_PREFIX) && key.endsWith(policySuffix))
      ));
    keys.forEach((key) => storage.removeItem(key));
  }
}
