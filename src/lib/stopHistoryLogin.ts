import { LOGIN_POLICY_PREFIX, sessionStorageKey } from './storageScope';
import { requiresFreshSignIn } from './googleAuth';
import { getSessionOwner, getSupabaseAuthSessionId } from './supabaseClient';
import { CURRENT_TERMS_VERSION, CURRENT_PRIVACY_VERSION } from './legal';

// A receipt belongs to one installed login. No tokens, tab-local readiness,
// or old unversioned app receipt can authorize a protected reader.
// No literal colon: even an older workspace cannot mistake this for a :owner data edit.
export const loginPolicyKey = (login: string) => LOGIN_POLICY_PREFIX + encodeURIComponent(login);
const version = JSON.stringify([CURRENT_TERMS_VERSION, CURRENT_PRIVACY_VERSION]);
export function currentPolicyAcceptance(p: {accepted?: unknown; termsVersion?: unknown; privacyVersion?: unknown}) {
  return p.accepted === true && p.termsVersion === CURRENT_TERMS_VERSION && p.privacyVersion === CURRENT_PRIVACY_VERSION;
}
export function hasCurrentLoginPolicy(login: string, store?: Storage) {
  return !!login && (store ?? localStorage).getItem(loginPolicyKey(login)) === version;
}
export function loginPolicyRequired(login: string, store?: Storage) {
  return !!login && (store ?? localStorage).getItem(loginPolicyKey(login)) === 'denied';
}
export function requireLoginPolicy(login: string, store?: Storage) {
  if (login) (store ?? localStorage).setItem(loginPolicyKey(login), 'denied');
}
export function acceptLoginPolicy(login: string, store?: Storage) {
  if (login) (store ?? localStorage).setItem(loginPolicyKey(login), version);
}

// Browser storage checks only; no SDK construction or network I/O. Direct navigation must establish both the tab
// latch and the accepted provider receipt before mounting an auth consumer.
export function stopHistoryLogin() {
  try {
    if (requiresFreshSignIn() || window.location.hash !== '#stop-history') return '';
    const owner = getSessionOwner();
    const session = owner.peek();
    const receipt = JSON.parse(localStorage.getItem(sessionStorageKey('cova-auth-session-v1')) || 'null');
    if (!session || receipt?.source !== 'supabase' || receipt.userId !== session.user.id || receipt.providerSessionId !== getSupabaseAuthSessionId(session.access_token)) return '';
    const login = owner.loginOf(session);
    return hasCurrentLoginPolicy(login) ? login : '';
  } catch {return '';}
}
