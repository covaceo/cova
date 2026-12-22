import './styles/askCovaWorkspace.css';
import { createAccountCoveeColors } from './lib/coveeAccountColors';
import { useReviewRange } from './lib/useReviewRange';
import { accountDisplayName } from './lib/accountNames';
import { useAccountNames } from './lib/useAccountNames';
import { TradovateStopHistoryPage } from './components/TradovateStopHistoryPage';
import { flushSync } from 'react-dom';
import { useAskCovaAccess } from './lib/useAskCovaAccess';
import { saveManualAccountName } from './lib/accountNames';
import { newManualAccountKey } from './lib/manualAccountKeys';
import { ManualAccountManager } from './components/ManualAccountManager';
import { prepareAccountRemoval, commitAccountRemoval, recoverAccountRemoval, type AccountRemovalPreview } from './lib/accountRemoval';
import { isManualAccountKey } from './lib/manualAccountKeys';
import { useWorkspaceSync, WorkspaceSyncPanel } from './components/WorkspaceSync';
import { persistTradingLedger, recordRecapIngestion } from './lib/recapVerification';
import { AnimatePresence, motion } from "motion/react";
import { TradeAccountSelect } from "./components/TradeAccountSelect";
import {
  ArrowUpRight,
  BadgeCheck,
  Check,
  Download,
  FileUp,
  Fingerprint,
  Gauge,
  LockKeyhole,
  Mail,
  Upload,
} from "lucide-react";
import { lazy, Suspense, type FormEvent, type ReactNode, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Session as SupabaseSession } from "@supabase/supabase-js";
import {
  analyze,
  defaultRules,
  formatMoney,
  formatPercent,
  mergeTradeLedger,
  parseCsv,
  RiskRule,
  sampleTrades,
  Trade,
} from "./lib/risk";
import {
  readRecoverySession, readTypedEmailSession, hasTypedEmailCallback, getSessionOwner, announceAcceptedResume,
  sessionIdentity,
  getSupabaseAuthSessionId,
  getSupabaseClient,
  getSupabaseUserPlan,

  hasSupabasePasswordRecoveryCallbackMarker,
  isSupabaseAuthCallback,

  signOutSupabase,
  storedSupabaseIdentity,
  withSessionStore,
  updateSupabasePassword,
  verifySupabaseRecoveryIdentity,
} from "./lib/supabaseClient";

import { Hero } from "./components/MarketingHero";
import { HomeLanding } from "./components/landing/HomeLanding";
import { CsvExplainer } from "./components/CsvExplainer";
import { GlassButton } from "./components/GlassButton";
import { CtaFooter, PlanStrip, SiteFooter } from "./components/PlanSections";
import { RiskDisclosureFooter, RiskDisclosuresPage } from "./components/RiskDisclosureFooter";
import { ProviderResources } from "./components/ProviderResources";
import "./styles/vendorCompliance.css";
import { RouteFrame } from "./components/LayoutShell";
import { AuthGate, AuthSheet } from "./components/AuthPanels";
import { AccountDeleteConfirmation } from './components/AccountDeleteConfirmation';
import { CommunityPage, FeaturesPage, PricingPage, ResourcesPage } from "./components/MarketingPages";
import { PrivacyPage, SecurityPage, TermsPage } from "./components/LegalPages";
import { Dashboard } from "./components/DashboardView";
import { Navbar } from "./components/Navbar";
import { OAuthConnectPage } from "./components/OAuthConnectPage";
import { Toast } from "./components/Toast";
import { CompactStatus, WorkspaceShell, WorkspaceMenuButton } from "./components/WorkspaceShell";
import type { WorkspaceSearchHandle } from "./components/WorkspaceSearch";
import { BillingProvider, openBilling } from "./components/Billing";
import { UserProfileProvider } from "./components/UserProfile";
import { HomeScreenInstall } from "./components/HomeScreenInstall";
import { getHostedLogoutUrl, isDemoPreviewEnabled } from "./lib/authEnvironment";
import { allowAcceptedSignIn, cancelGoogleSignIn, captureGoogleReturn, requireFreshSignIn, requiresFreshSignIn, type GoogleReturn } from "./lib/googleAuth";
import { CURRENT_PRIVACY_VERSION, CURRENT_TERMS_VERSION } from "./lib/legal";
import { isImportPrincipalCurrent, toImportPrincipalIdentity, type ImportPrincipal } from "./lib/importGuard";
import { saveDashboardTradeNote } from "./lib/dashboardTradeNotes";
import { persistManualNetConfirmation } from "./lib/manualNetConfirmation";
import { appendManualTrade, confirmManualNet, removeManualTrade, type ManualTradeDraft } from "./lib/manualTrades";
import { ManualTradeAuth } from "./lib/manualTradeAuth";
import { readDailyJournal, readDailyJournalEntry, saveDailyJournal, canSaveJournalTrade, replacementJournalChange } from "./lib/dailyJournal";
import { WORKSPACE_LOCAL_EVENT } from './lib/workspaceAux';
import { createTradeReviewAccess, deleteLocalTradeReviews, reviewTradeAccount, type TradeReviewAccess } from './lib/tradeReviewStore';
import {pendingCleanup,cleanupKey,earlierLogin,changedDeviceData,adoptCleanup,stageAccount,stageReplacement,advanceCleanup,forgetCleanup,finishCleanup,recoverCleanup,cleanupFailed} from './lib/removalLifecycle';
import { deleteLocalTradeSetups } from './lib/tradeSetupLibrary';
import { assignTradeSetup } from './lib/tradeSetupAssignment';
import { readWorkspaceCache } from './lib/workspaceClient';
import { listDailyJournalEntries } from "./lib/journalNavigation";
import { BROKER_STATUS_KEY, brokerMessageForStatus, clearBrokerStatus, readBrokerStatus, writeBrokerStatus, type BrokerStatus } from "./lib/brokerStatus";

import { buildFirmConnectUrl, canRedirectToFirmProvider, csvExportGuides, getFirmProviderHost, getPropFirm, type PropFirmId } from "./lib/propFirms";
import { isProtectedSection, sections, useHashSection, type Section } from "./lib/appRoutes";
import { acceptLoginPolicy, currentPolicyAcceptance, hasCurrentLoginPolicy, loginPolicyKey, loginPolicyRequired, requireLoginPolicy, stopHistoryLogin } from "./lib/stopHistoryLogin";
import { isSessionSlot, sessionStorageKey, slotStorageKey, getActiveStorageIdentity, removeDeletedOwnerStorage, clearActiveStorageIdentity, removeCurrentIdentityStorage, captureOwnedStorageKey, setActiveStorageIdentity } from "./lib/storageScope";
import { getAccountSourceLabel } from "./lib/tradeSourceLabel";
import { filterTradeAccount, HistorySelectionEpoch, tradeAccountKey } from "./lib/tradovateHistory";

const RulesEngine = lazy(() => import("./components/LimitsEditor").then(module => ({default: module.LimitsEditor})));
const Coach = lazy(() => import("./components/InsightsView").then(module => ({default: module.InsightsView})));
const ImportDesk = lazy(() => import("./components/ImportDesk").then(module => ({default: module.ImportDesk})));
const JournalPage = lazy(() => import("./components/JournalPage").then(module => ({default: module.JournalPage})));
const AskCova = lazy(() => import("./components/AskCova").then(module => ({default: module.AskCova})));

// Only visiting the full page can wake Covee. Losing access, switching accounts
// or leaving the signed-in workspace disposes this visit and its entire chat.
function CoveeVisit({ full, children }: { full: boolean; children: ReactNode }) {
  const [opened, setOpened] = useState(false);
  useLayoutEffect(() => { if (full) setOpened(true); }, [full]);
  if (!opened && !full) return null;
  return <Suspense fallback={null}>{children}</Suspense>;
}

function coveeRoute(hash: string) {
  return ['#ask-cova', '#dashboard', '#journal', '#coach', '#rules', '#import', '#stop-history'].includes(hash);
}

// Libraries are shared by trades in the same account. Remove them only when
// clearing a whole owner or account, never when removing an individual trade.
async function deleteDeviceJournalData(owner: string, account?: string) {
  await Promise.all([deleteLocalTradeReviews(owner, account), deleteLocalTradeSetups(owner, account)]);
}

async function withCleanupLock<T>(owner:string, work:()=>Promise<T>) {
  if(!navigator.locks)throw Error('This browser cannot safely coordinate cleanup.');
  return navigator.locks.request('cova-workspace:'+owner,{mode:'exclusive',ifAvailable:true},lock=>{
    if(!lock) throw Error('Another tab is saving. Reload after it finishes.');return work();
  });
}
const STORAGE_KEY = "cova-react-risk-os-v2";
const AUTH_SESSION_KEY = "cova-auth-session-v1";
const AUTH_INTENT_KEY = "cova-auth-intent-v1";
const OAUTH_FIRM_KEY = "cova-oauth-firm-v1";
const DEV_PREVIEW_EMAIL = "dev@cova.local";
type AuthMode = "login" | "signup";
type ImportMode = "append" | "replace" | "merge";
type ToastTone = "info" | "success" | "warning";
type ToastState = { message: string; tone?: ToastTone } | null;
type DeleteDecision = {
  demo: boolean;
  opener: HTMLElement | null;
  current: () => boolean;
  settle: (accepted: boolean) => void;
};

type PlanTier = "free" | "pro";
type Entitlements = {
  canEditAdvancedLimits: boolean;
  canUseDirectSync: boolean;
  insightLimit: number;
  maxStoredTrades: number;
  maxTradesPerImport: number;
  plan: PlanTier;
};
type AuthSession = {
  email: string;
  mode: AuthMode;
  plan: PlanTier;
  signedInAt: string;
  source: "local-preview" | "hosted" | "supabase";
  subscriptionStatus?: "active" | "preview" | "none";
  userId?: string;
  providerSessionId?: string;
};

const planEntitlements: Record<PlanTier, Entitlements> = {
  free: {
    canEditAdvancedLimits: false,
    canUseDirectSync: false,
    insightLimit: 2,
    maxStoredTrades: 25,
    maxTradesPerImport: 25,
    plan: "free",
  },
  pro: {
    canEditAdvancedLimits: true,
    canUseDirectSync: true,
    insightLimit: Number.POSITIVE_INFINITY,
    maxStoredTrades: Number.POSITIVE_INFINITY,
    maxTradesPerImport: Number.POSITIVE_INFINITY,
    plan: "pro",
  },
};

let initialGoogleReturn = typeof window === "undefined" ? null : captureGoogleReturn();
type GoogleProof = Extract<GoogleReturn, { ok: true }>;

export default function App() {
  // Auth sheets open this standalone document in another tab. Reading it must
  // never start the session observer or sign out the tab awaiting consent.
  const document = new URLSearchParams(window.location.search).get("read-policy");
  const Document = document === "terms" ? TermsPage : document === "privacy" ? PrivacyPage : document === "security" ? SecurityPage : null;
  if (Document) return <main><Document go={next => {
    if (next === "terms" || next === "privacy" || next === "security") window.location.assign(`/?read-policy=${next}`);
    else window.close();
  }} /></main>;
  return <AuthEntry />;
}

function AuthEntry() {
  const [readOnly, setReadOnly] = useState(() => window.location.hash === "#stop-history");
  const googleProof = useRef<GoogleProof | null>(null);
  const [googleReturning, setGoogleReturning] = useState(Boolean(initialGoogleReturn));
  const [googleFailure, setGoogleFailure] = useState("");
  function cancelGoogleReturn() {
    cancelGoogleSignIn();
    initialGoogleReturn = null;
    googleProof.current = null;
    setGoogleFailure("Google sign-in was canceled. Try again or use your email.");
    setGoogleReturning(false);
  }
  useEffect(() => {
    if (!initialGoogleReturn) return;
    let mounted = true;
    void initialGoogleReturn(isDemoPreviewEnabled()).then(result => {
      if (!mounted || !initialGoogleReturn) return;
      initialGoogleReturn = null;
      if (result.ok) googleProof.current = result;
      else setGoogleFailure(result.notice);
      setGoogleReturning(false);
    });
    return () => { mounted = false; };
  }, []);
  useLayoutEffect(() => {
    // Run before normal hash listeners can render an intermediate workspace
    // section and mount account/persistence effects during this transition.
    const navigate = (event: Event) => {
      // Give the open review a chance to restore its route before either the
      // read-only switch below or the normal hash router unmounts the editor.
      if (!window.dispatchEvent(new Event('cova:history-navigation', {cancelable:true}))) {
        event.stopImmediatePropagation();
        return;
      }
      const next = window.location.hash === "#stop-history";
      if (next) {
        if (initialGoogleReturn) cancelGoogleReturn();
        else { cancelGoogleSignIn(); googleProof.current = null; }
      }
      flushSync(() => setReadOnly(next));
    };
    window.addEventListener("hashchange", navigate, true);
    window.addEventListener("popstate", navigate, true);
    return () => { window.removeEventListener("hashchange", navigate, true); window.removeEventListener("popstate", navigate, true); };
  }, []);
  // Decide before the normal App mounts any importer or persistence effects.
  if (readOnly) {
    const login = stopHistoryLogin();
    return login ? <TradovateStopHistoryPage key={login} login={login} /> : <main><p role="status">Sign in to Cova before opening this read-only check.</p><a href="#dashboard">Return to Dashboard</a></main>;
  }
  if (googleReturning) return (
    <main className="grid min-h-screen place-content-center gap-4 text-center">
      <p role="status">Finishing Google sign-in…</p>
      <button className="text-sm text-[#b5c9ff] underline underline-offset-4" onClick={cancelGoogleReturn} type="button">Cancel sign-in</button>
    </main>
  );
  return <TradingApp googleProof={googleProof} googleFailure={googleFailure} clearGoogleFailure={() => setGoogleFailure("")} />;
}

function TradingApp({ googleProof, googleFailure, clearGoogleFailure }: { googleProof: { current: GoogleProof | null }; googleFailure: string; clearGoogleFailure: () => void }) {
  const [section, setSection] = useHashSection();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [mobileMenuHost, setMobileMenuHost] = useState<HTMLSpanElement | null>(null);
  const [coveeDock, setCoveeDock] = useState<HTMLSpanElement | null>(null);
  const [coveeHost, setCoveeHost] = useState<HTMLElement | null>(null);
  const [authMode, setAuthMode] = useState<AuthMode | "pricing-pro" | null>(null);
  const [authSession, setAuthSession] = useState<AuthSession | null>(() => loadAuthSession());
  const authSessionRef = useRef(authSession);
  const [initialLedger] = useState(() => ledgerAccessFor(authSession, null));
  const ledgerAccess = useRef(initialLedger);
  const [renderedLedger, setRenderedLedger] = useState(() => initialLedger);
  const ledgerKeyNow = () => renderedLedger === ledgerAccess.current ? renderedLedger?.() ?? null : null;
  useLayoutEffect(() => {
    // StrictMode re-runs setup after cleanup for the initial preview mount.
    ledgerAccess.current = initialLedger;
    return () => { ledgerAccess.current = null; };
  }, [initialLedger]);
  const workspaceSearchRef = useRef<WorkspaceSearchHandle>(null);
  const [oauthFirmId, setOauthFirmId] = useState<PropFirmId>(() => readOAuthFirmId() ?? "tradovate");
  const [toast, setToast] = useState<ToastState>(null);
  useEffect(() => {
    if (googleFailure) { announce(googleFailure, "warning"); clearGoogleFailure(); }
  }, [googleFailure, clearGoogleFailure]);
  const [status, setStatus] = useState("Trade history ready.");
  const readCurrentBrokerStatus = () => readBrokerStatus({ owner: toImportPrincipalIdentity(authSession), current: () => !!ledgerKeyNow() });
  const [brokerStatus, setBrokerStatus] = useState<BrokerStatus | null>(readCurrentBrokerStatus);
  const [trades, setTrades] = useState<Trade[]>(() => {
    const savedSession = authSession;
    return savedSession ? initialTradesForSession(loadState(savedSession, ledgerKeyNow())?.trades, savedSession.source) : [];
  });
  const tradesRef = useRef(trades);
  const searchLedgerOwnerRef = useRef(toImportPrincipalIdentity(authSession));
  const [tradeAccount, setTradeAccount] = useState(() => loadState(authSession, ledgerKeyNow())?.tradeAccount || "all");
  const historySelection = useRef(new HistorySelectionEpoch());
  function selectTradeAccount(account: string) {
    if (!ledgerKeyNow() || !window.dispatchEvent(new Event('cova:before-account-change', { cancelable: true }))) return;
    historySelection.current.change();
    setTradeAccount(account);
    window.dispatchEvent(new Event("cova:history-selection"));
  }
  const [rules, setRules] = useState<RiskRule[]>(() => loadState(authSession, ledgerKeyNow())?.rules ?? defaultRules);
  const [pendingSupabaseSession, setPendingSupabaseSession] = useState<SupabaseSession | null>(null);
  const [deleteDecision, setDeleteDecision] = useState<DeleteDecision | null>(null);
  const decisionRef = useRef<DeleteDecision | null>(null);
  const deleteBusy = useRef(false);
  const deleteMounted = useRef(false);
  const [passwordRecoverySession, setPasswordRecoverySession] = useState<SupabaseSession | null>(null);
  const authGenerationRef = useRef(0);
  const identitySwitchGenerationRef = useRef(0);
  const manualTradeAuth = useRef(new ManualTradeAuth());
  const activeProviderUserIdRef = useRef<string | null>(null);
  const pendingPolicyUserIdRef = useRef<string | null>(null);
  const passwordRecoveryUserIdRef = useRef<string | null>(null);
  const passwordRecoverySessionIdRef = useRef<string | null>(null);
  const providerSessionRef = useRef<SupabaseSession | null>(null);
  const accountCoveeColors = useMemo(() => createAccountCoveeColors((owner, token) => {
    const installed = providerSessionRef.current;
    return installed?.user.id === owner && installed.access_token === token
      && getSessionOwner().currentRevision(installed);
  }), []);
  // A private email ceremony may publish only over the session it started with.
  const emailAttempt = useRef<{ recovery: boolean; typed?: boolean; previous: ReturnType<ReturnType<typeof getSessionOwner>["capture"]>; session: SupabaseSession | null } | null>(null);
  const recoveryInit = useRef<Promise<SupabaseSession | null> | null>(null);
  const [stagingGoogle, setStagingGoogle] = useState(Boolean(googleProof.current));
  const providerSessionsBlockedRef = useRef(Boolean(googleFailure));
  const authCeremonyActiveRef = useRef(false);
  const providerAuthAttemptIdRef = useRef(0);
  const validatedAccessTokenRef = useRef("");
  // A replacement session can belong to the same member. Publish its generation
  // to Covee only on acceptance, never through a render during policy validation.
  // The auth subscriber lives across renders. A matching login ID alone does
  // not prove its current generation has passed policy validation.
  const acceptedAskGenerationRef = useRef(-1);
  const acceptedAskGeneration = acceptedAskGenerationRef.current;
  const { enabled: askCovaEnabled, revoke: revokeAskCovaAccess } = useAskCovaAccess(
    (import.meta as ImportMeta & { env?: Record<string, string> }).env?.VITE_ASK_COVA_ENABLED === 'true',
    authSession?.source === 'supabase' ? authSession.userId : undefined,
    acceptedAskGeneration,
    acceptedAskGeneration === authGenerationRef.current && activeProviderUserIdRef.current === authSession?.userId
      ? providerSessionRef.current?.access_token : undefined,
    authority => !providerSessionsBlockedRef.current && !authCeremonyActiveRef.current
      && !pendingPolicyUserIdRef.current && !passwordRecoveryUserIdRef.current
      && activeProviderUserIdRef.current === authority.owner
      && authGenerationRef.current === authority.generation
      && providerSessionRef.current?.user.id === authority.owner
      && providerSessionRef.current?.access_token === authority.token
      && getSessionOwner().currentRevision(providerSessionRef.current),
  );
  const isSignedIn = Boolean(authSession);
  const entitlements = planEntitlements[authSession?.plan ?? "free"];
  const proCheckoutAvailable = isBillingEnabled() || Boolean(getProCheckoutUrl()) || isDemoPreviewEnabled();
  const visibleTrades = useMemo(() => filterTradeAccount(trades, tradeAccount), [trades, tradeAccount]);
  const accountNames = useAccountNames(toImportPrincipalIdentity(authSession));
  const tradeAccounts = useMemo(() => [...new Set([...filterTradeAccount(trades, "all").map(tradeAccountKey), ...Object.keys(accountNames)])], [trades, accountNames]);
  const accountMenuAccounts = useMemo(() => tradeAccounts.filter(account => account !== "local" || trades.some(trade => tradeAccountKey(trade) === "local") || Boolean(accountNames.local && accountNames.local !== "Manual account")), [tradeAccounts, trades, accountNames]);
  const analysis = useMemo(() => analyze(visibleTrades, rules), [visibleTrades, rules]);
  const visibleRiskScore = visibleTrades.length ? analysis.score : null;
  const reviewRange = useReviewRange();
  const brokerLabel = getAccountSourceLabel(visibleTrades, tradeAccount === "local" || isManualAccountKey(tradeAccount) ? null : brokerStatus);
  const dashboardPrincipal: ImportPrincipal | null = authSession ? {
    identity: toImportPrincipalIdentity(authSession),
    authGeneration: authGenerationRef.current,
    identityGeneration: identitySwitchGenerationRef.current,
  } : null;

  useLayoutEffect(() => {
    authSessionRef.current = authSession;
  }, [authSession]);

  useEffect(() => {
    tradesRef.current = trades;
  }, [trades]);

  const workspaceSync = useWorkspaceSync(authSession?.source === 'supabase' ? authSession.userId : undefined, trades, rules, (nextTrades, nextRules) => {
    if (!ledgerKeyNow()) return;
    searchLedgerOwnerRef.current = toImportPrincipalIdentity(authSession);
    tradesRef.current = nextTrades;
    setTrades(nextTrades);
    setRules(nextRules);
  }, cleanupAccess);

  function cleanupAccess() {
    const key=ledgerKeyNow(), provider=providerSessionRef.current, member=authSession?.source==='supabase';
    const login=member && provider ? getSessionOwner().loginOf(provider) : authSession?.signedInAt;
    if(!key || !login || !workspaceIdentityCurrent()) return null;
    const current=()=>ledgerKeyNow()===key && workspaceIdentityCurrent() && (!member || !!provider && getSessionOwner().currentRevision(provider));
    return {key,login,token:member?provider?.access_token:undefined,current};
  }
  const cleanupOwner=dashboardPrincipal?.identity;
  const [cleanupWarning,setCleanupWarning]=useState<{owner:string;message:string}|null>(null);
  async function reviewUnfinishedCleanup(){
    const o=cleanupOwner, grant=cleanupAccess();if(!o || !grant?.current())return;
    try{
      const p=pendingCleanup(o);if(!p || p.login===grant.login)return;
      const cloud=p.kind==='account' && p.revision!==null;
      const sameMode=()=>cloud ? workspaceSync.enabled && localStorage.getItem('cova-workspace-mode-v2:'+encodeURIComponent(o))!=='local' : deviceCleanupMode(o);
      if(!sameMode())throw Error('Open the original storage mode to review this cleanup.');
      const subject=p.kind==='account'?accountDisplayName(p.account,accountNames):'the replaced trades';
      if(!window.confirm(`Finish the earlier device cleanup for ${subject}? ${cloud?'Cova will check the saved removal receipt without removing the account again.':'Only data from the original change on this device will be removed.'}`))return;
      await withCleanupLock(o,async()=>{if(!grant.current() || !sameMode())throw Error('Your session changed.');adoptCleanup(o,p.id,grant.login);});
      if(grant.current())location.reload();
    }catch(err){if(grant.current())setCleanupWarning({owner:o,message:err instanceof Error?err.message:cleanupFailed});}
  }
  async function keepChangedBrowserData(){
    const owner=cleanupOwner,grant=cleanupAccess();if(!owner || !grant?.current() || workspaceSync.error!==changedDeviceData)return;
    const pending=pendingCleanup(owner);if(!pending || pending.kind!=='account' || pending.revision===null || pending.phase!=='received' || pending.login!==grant.login)return;
    if(!window.confirm('Keep your newer browser changes? Old device reviews and setups will still be cleaned up. Cova won’t remove the saved account again.'))return;
    try{await withCleanupLock(owner,async()=>{
      if(!grant.current() || !workspaceSync.enabled || localStorage.getItem('cova-workspace-mode-v2:'+encodeURIComponent(owner))==='local')throw Error('Your account or storage mode changed.');
      advanceCleanup(pending,'preserved');
    });if(grant.current())location.reload();}catch(err){if(grant.current())setCleanupWarning({owner,message:err instanceof Error?err.message:cleanupFailed});}
  }
  function deviceCleanupMode(owner:string){
    const browserOnly=localStorage.getItem('cova-workspace-mode-v2:'+encodeURIComponent(owner))==='local';
    return workspaceSync.enabled ? workspaceSync.phase==='local' && browserOnly : authSession?.source!=='supabase' || browserOnly || !readWorkspaceCache(owner);
  }
  const hasPending=(o:string)=>localStorage.getItem(cleanupKey(o))!==null;
  const recoveryKeyFor=(owner:string)=>'cova-account-removal-recovery-v1:'+encodeURIComponent(owner.trim().toLowerCase());
  useEffect(()=>{
    const o=cleanupOwner;
    if(!o || !ledgerKeyNow() || !hasPending(o) || workspaceSync.enabled && workspaceSync.phase!=='local')return;
    const grant=cleanupAccess();if(!grant)return;
    let active=true;
    void withCleanupLock(o,async()=>{
      const pending=pendingCleanup(o);if(!pending || !active)return;
      if(pending.kind==='account' && pending.revision!==null)throw Error('This browser has an unfinished saved-account removal. Reopen account storage to check its receipt.');
      const rollback=localStorage.getItem(recoveryKeyFor(o))!==null;
      const recovered=await recoverCleanup(pending,grant.login,grant.key,()=>active && grant.current() && deviceCleanupMode(o));
      if(active && grant.current()){
        // Both interrupted removals and replacements may roll back and return
        // null. Don't let the next edit replay the partial snapshot from mount.
        const l=recovered ?? (rollback ? loadState(authSession,grant.key) : null);
        if(l){tradesRef.current=l.trades;setTrades(l.trades);setRules(l.rules);setTradeAccount(l.tradeAccount ?? 'all');}
        setCleanupWarning(null);
      }
    }).catch(err=>{if(active && grant.current())setCleanupWarning({owner:o,message:err instanceof Error?err.message:cleanupFailed});});
    return ()=>{active=false;};
  },[cleanupOwner,renderedLedger,workspaceSync.enabled,workspaceSync.phase]);

  const currentLedgerFields = useRef({ rules, tradeAccount });
  currentLedgerFields.current = { rules, tradeAccount };
  const assignedLedger = useRef<{ key: string; trades: Trade[]; rules: RiskRule[]; tradeAccount: string } | null>(null);

  useEffect(() => {
    const key = ledgerKeyNow();
    if (assignedLedger.current && (assignedLedger.current.key !== key || assignedLedger.current.trades !== trades)) assignedLedger.current = null;
    if (key && isSignedIn && cleanupOwner && !hasPending(cleanupOwner) && workspaceSync.allowEdit && workspaceSync.canEditNow()) {
      // Assignment already committed this exact snapshot under the workspace lock.
      // Replaying it on render (or on sync acknowledgement) could undo another tab's edit.
      const assigned = assignedLedger.current;
      if (assigned?.key === key && assigned.trades === trades && assigned.rules === rules && assigned.tradeAccount === tradeAccount) return;
      if (!persistTradingLedger(key, JSON.stringify({ trades, rules, tradeAccount }), () => ledgerKeyNow() === key)) {
        setStatus("Browser storage is full or unavailable. Recent changes could not be saved. Export your trades before leaving.");
      }
    }
  }, [authSession?.email, authSession?.userId, isSignedIn, trades, rules, tradeAccount, workspaceSync.allowEdit]);

  useEffect(() => {
    const refreshBrokerStatus = () => setBrokerStatus(readCurrentBrokerStatus());
    window.addEventListener("cova:broker-status", refreshBrokerStatus);
    window.addEventListener("storage", refreshBrokerStatus);
    refreshBrokerStatus();
    return () => {
      window.removeEventListener("cova:broker-status", refreshBrokerStatus);
      window.removeEventListener("storage", refreshBrokerStatus);
    };
  }, [authSession, renderedLedger]);

  useEffect(() => {
    // Observe only the staged session until its exact owner has accepted policy.
    if (stagingGoogle) {
      const proof = googleProof.current;
      if (proof?.isCurrent()) startSupabaseValidation(proof.session);
      else closeStagedGoogle();
      const changed = () => { if (googleProof.current && !googleProof.current.isCurrent()) closeStagedGoogle(); };
      window.addEventListener("storage", changed);
      return () => { window.removeEventListener("storage", changed); invalidateProviderSession(); };
    }
    const client = getSupabaseClient();
    if (!client) {
      return;
    }

    let mounted = true;
    if (hasSupabasePasswordRecoveryCallbackMarker() && !recoveryInit.current) {
      try {
        requireFreshSignIn();
        emailAttempt.current = { recovery: true, previous: getSessionOwner().capture(), session: null };
        recoveryInit.current = readRecoverySession().catch(() => null);
      } catch {
        recoveryInit.current = Promise.resolve(null);
        providerSessionsBlockedRef.current = true;
        rejectRecovery();
      }
    }
    if (hasTypedEmailCallback() && !recoveryInit.current) {
      try {
        requireFreshSignIn();
        emailAttempt.current = {recovery:false, typed:true, previous:getSessionOwner().capture(), session:null};
        recoveryInit.current = readTypedEmailSession().catch(() => null);
      } catch { abandonAuthSheet(); recoveryInit.current = Promise.resolve(null); }
    }
    const recovering = emailAttempt.current;
    if (recoveryInit.current && recovering) void recoveryInit.current.then(session => {
      if (!mounted || emailAttempt.current !== recovering) return;
      recoveryInit.current = Promise.resolve(null);
      if (!session?.user.email || !sessionIdentity(session) || !emailAttemptIsCurrent()) {
        if (recovering.recovery) rejectRecovery();
        else {
          abandonAuthSheet(); window.history.replaceState(null, "", window.location.pathname);
          announce("This email sign-in link could not be verified. Request a new link.", "warning");
        }
        return;
      }
      recovering.session = session;
      if (recovering.recovery) beginPasswordRecovery(session);
      else if (isSupabaseAuthCallback(session.access_token)) startSupabaseValidation(session);
    });
    const initialAuthGeneration = authGenerationRef.current;
    client.auth.getSession().then(({ data, error }) => {
      const session = data.session;
      if (!mounted || emailAttempt.current || initialAuthGeneration !== authGenerationRef.current || providerSessionsBlockedRef.current) {
        return;
      }
      if (error && !session) { handleSupabaseAuthFailure(); return; }
      if (!session?.user?.email) {
        invalidateProviderSession();
        lockWorkspace(false);
        return;
      }

      if (rejectUnprovenSupabaseSession(session)) {
        return;
      }
      startSupabaseValidation(session);
    }).catch(() => {
      if (!mounted || emailAttempt.current || initialAuthGeneration !== authGenerationRef.current || providerSessionsBlockedRef.current) return;
      invalidateProviderSession();
      handleSupabaseAuthFailure();
    });

    const { data } = client.auth.onAuthStateChange((event, session) => {
      // Only this tab's private SDK response, never an ordinary broadcast,
      // can supply the identity for a password or recovery ceremony.
      if (emailAttempt.current) return;
      // SDK notifications may arrive after another tab has already published.
      // A null event has no owner; defer to the durable slot, not event order.
      try {
        const live = storedSupabaseIdentity(localStorage);
        if (session ? live !== sessionIdentity(session) : Boolean(live)) return;
      } catch { lockWorkspace(false); return; }
      if (!session?.user?.email) {
        if (event === "SIGNED_OUT") {
          providerSessionsBlockedRef.current = true;
          passwordRecoveryUserIdRef.current = null;
          passwordRecoverySessionIdRef.current = null;
          setPasswordRecoverySession(null);
        }
        invalidateProviderSession();
        // An observer revokes this tab. Only the initiating sign-out owns
        // shared cleanup; a delayed notification must not delete its successor.
        lockWorkspace(event === "SIGNED_OUT");
        return;
      }
      if (providerSessionsBlockedRef.current) {
        return;
      }
      if (event === "PASSWORD_RECOVERY") return;
      const knownSessionId = getSupabaseAuthSessionId(providerSessionRef.current?.access_token || "");
      const sameKnownUser = (activeProviderUserIdRef.current === session.user.id || pendingPolicyUserIdRef.current === session.user.id)
        && Boolean(knownSessionId) && knownSessionId === getSupabaseAuthSessionId(session.access_token)
        && !!providerSessionRef.current && getSessionOwner().owns(providerSessionRef.current);
      if ((event === "TOKEN_REFRESHED" || event === "USER_UPDATED" || event === "SIGNED_IN") && sameKnownUser
          && acceptedAskGenerationRef.current === authGenerationRef.current
          && getSessionOwner().currentRevision(session)) {
        adoptSupabaseSession(session);
        return;
      }
      if (rejectUnprovenSupabaseSession(session)) {
        return;
      }
      // A replacement login can have the same member ID. Retire the old
      // conversation before yielding to deferred session validation.
      revokeAskCovaAccess();
      prepareSupabaseIdentity(session);
      window.setTimeout(() => {
        if (mounted && !emailAttempt.current && hasOrdinarySupabaseAuthAuthority(session)) {
          startSupabaseValidation(session);
        }
      }, 0);
    });

    const sharedSessionChanged = (event: StorageEvent) => {
      if (event.storageArea !== localStorage) return;
      const session = providerSessionRef.current;
      if (session && activeProviderUserIdRef.current && !emailAttempt.current && !googleProof.current) {
        const login = getSessionOwner().loginOf(session);
        if ((!event.key || event.key === loginPolicyKey(login)) && !hasCurrentLoginPolicy(login)) {
          advanceAuthGeneration();
          activeProviderUserIdRef.current = null;
          pendingPolicyUserIdRef.current = session.user.id;
          flushSync(() => { hideWorkspaceForAuthCheck(); setPendingSupabaseSession(session); setAuthMode("signup"); });
        }
      }
      if (!isSessionSlot(event.key)) return;
      if (emailAttempt.current) {
        if (!emailAttemptIsCurrent()) {
          if (emailAttempt.current.recovery) rejectRecovery();
          else abandonAuthSheet();
        }
        return;
      }
      // Ordinary installs, rotations and retirements arrive via the coordinator.
    };
    window.addEventListener("storage", sharedSessionChanged);
    return () => {
      window.removeEventListener("storage", sharedSessionChanged);
      mounted = false;
      // Leaving the normal App for the read-only entry must revoke already
      // pending auth/import continuations before they can persist or redirect.
      authGenerationRef.current += 1;
      identitySwitchGenerationRef.current += 1;
      historySelection.current.change();
      providerAuthAttemptIdRef.current += 1;
      providerSessionRef.current = null;
      data.subscription.unsubscribe();
    };
  }, [stagingGoogle]);

  useEffect(() => {
    if (!isDemoPreviewEnabled()) {
      return;
    }
    const params = new URLSearchParams(window.location.search);
    const authStatus = params.get("covaAuthStatus") || params.get("authStatus");
    if (authStatus !== "authenticated" && authStatus !== "signed-in") {
      return;
    }

    const intent = readAuthIntent();
    window.history.replaceState(null, "", `${window.location.pathname}${window.location.hash || "#dashboard"}`);
    completeAuth(intent?.email ?? "", intent?.mode ?? "login", "hosted", "free");
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const broker = params.get("broker");
    const brokerStatus = params.get("brokerStatus");

    if (broker !== "tradovate" || !brokerStatus) {
      return;
    }

    // The callback query is navigation only. ImportDesk independently verifies the owner-bound connection.
    const message = brokerStatus === "connected" ? "Checking the Tradovate connection before loading recent history." : brokerMessageForStatus(brokerStatus);
    setStatus(message);
    announce(message, "info");
    window.history.replaceState(null, "", `${window.location.pathname}#import`);
    setSection("import");
  }, []);

  useEffect(() => {
    const selector = ".liquid-glass, .liquid-glass-strong";
    const clamp = (value: number) => Math.max(0, Math.min(100, value));
    const coarsePointer = window.matchMedia("(pointer: coarse)").matches;
    if (coarsePointer) {
      return;
    }

    let activeGlassSurface: HTMLElement | null = null;
    let pendingGlassPointer: { clientX: number; clientY: number; surface: HTMLElement } | null = null;
    let glassFrame: number | null = null;
    let lastGlassUpdate = 0;

    function applyGlassLight() {
      glassFrame = null;
      if (!pendingGlassPointer) {
        return;
      }
      const surface = pendingGlassPointer.surface;
      const rect = surface.getBoundingClientRect();
      if (!rect.width || !rect.height) {
        return;
      }
      const x = clamp(((pendingGlassPointer.clientX - rect.left) / rect.width) * 100);
      const y = clamp(((pendingGlassPointer.clientY - rect.top) / rect.height) * 100);
      surface.style.setProperty("--glass-x", `${x.toFixed(1)}%`);
      surface.style.setProperty("--glass-y", `${y.toFixed(1)}%`);
    }

    function findGlassSurface(target: EventTarget | null) {
      return target instanceof Element ? target.closest<HTMLElement>(selector) : null;
    }

    function trackGlassSurface(event: PointerEvent) {
      activeGlassSurface = findGlassSurface(event.target);
    }

    function updateGlassLight(event: PointerEvent) {
      if (!activeGlassSurface) {
        return;
      }
      if (event.timeStamp - lastGlassUpdate < 34) {
        return;
      }
      lastGlassUpdate = event.timeStamp;
      pendingGlassPointer = { clientX: event.clientX, clientY: event.clientY, surface: activeGlassSurface };
      if (glassFrame === null) {
        glassFrame = window.requestAnimationFrame(applyGlassLight);
      }
    }

    function clearGlassLight(event: PointerEvent) {
      if (!activeGlassSurface) {
        return;
      }
      if (event.relatedTarget instanceof Node && activeGlassSurface.contains(event.relatedTarget)) {
        return;
      }
      activeGlassSurface.style.removeProperty("--glass-x");
      activeGlassSurface.style.removeProperty("--glass-y");
      activeGlassSurface = null;
      pendingGlassPointer = null;
    }

    window.addEventListener("pointerover", trackGlassSurface, { passive: true });
    window.addEventListener("pointermove", updateGlassLight, { passive: true });
    window.addEventListener("pointerout", clearGlassLight, { passive: true });
    return () => {
      if (glassFrame !== null) {
        window.cancelAnimationFrame(glassFrame);
      }
      window.removeEventListener("pointerover", trackGlassSurface);
      window.removeEventListener("pointermove", updateGlassLight);
      window.removeEventListener("pointerout", clearGlassLight);
    };
  }, []);

  function go(next: Section) {
    if (next !== section && !window.dispatchEvent(new Event("cova:before-account-change", {cancelable:true}))) return;
    setMobileOpen(false);
    setSection(next);
  }

  const openAuth = useCallback((mode: AuthMode) => {
    setAuthMode(mode);
  }, []);

  function emailAttemptIsCurrent() {
    try { return emailAttempt.current !== null && getSessionOwner().matchesAttempt(emailAttempt.current.previous, emailAttempt.current.recovery); }
    catch { return false; }
  }

  function startProviderAuthAttempt() {
    requireFreshSignIn();
    emailAttempt.current = { recovery: false, previous: getSessionOwner().capture(), session: null };
    invalidateProviderSession();
    providerSessionsBlockedRef.current = false;
    authCeremonyActiveRef.current = true;
    providerAuthAttemptIdRef.current += 1;
    return providerAuthAttemptIdRef.current;
  }

  function abortProviderAuthAttempt(attemptId: number) {
    if (attemptId !== providerAuthAttemptIdRef.current) return;
    emailAttempt.current = null;
    providerAuthAttemptIdRef.current += 1;
    authCeremonyActiveRef.current = false;
    providerSessionsBlockedRef.current = true;
    invalidateProviderSession();
  }

  function acceptPasswordResponse(session: SupabaseSession, attemptId: number) {
    const attempt = emailAttempt.current;
    if (!attempt || attemptId !== providerAuthAttemptIdRef.current || providerSessionsBlockedRef.current) return false;
    if (!sessionIdentity(session) || !emailAttemptIsCurrent()) { abandonAuthSheet(); return false; }
    attempt.session = session;
    startSupabaseValidation(session);
    return true;
  }

  function completeAuth(email: string, mode: AuthMode, source: AuthSession["source"] = "local-preview", planOverride?: PlanTier, userId?: string) {
    const authIntent = readAuthIntent();
    const proof = googleProof.current;
    const providerToken = providerSessionRef.current?.access_token || "";
    const providerSessionId = getSupabaseAuthSessionId(providerToken);
    const googleIntent = source === "supabase" && proof && proof.owner === userId &&
      (proof.token === providerToken || (providerSessionId && getSupabaseAuthSessionId(proof.token) === providerSessionId)) ? proof : null;
    const emailAddress = email.trim() || "preview@cova.local";
    const plan = planOverride ?? loadAuthSession()?.plan ?? "free";
    const session: AuthSession = {
      email: emailAddress,
      mode: googleIntent?.mode ?? mode,
      plan,
      source,
      signedInAt: new Date().toISOString(),
      subscriptionStatus: plan === "pro" ? "active" : "none",
      userId,
      providerSessionId: source === "supabase" ? providerSessionId || undefined : undefined,
    };
    const staged = proof?.session || emailAttempt.current?.session;
    if (staged) {
      if ((proof && (!googleIntent || !proof.isCurrent())) || (!proof && (!emailAttemptIsCurrent() || staged !== providerSessionRef.current)) ||
          !providerSessionId || (staged.expires_at || 0) * 1000 <= Date.now()) {
        if (proof) closeStagedGoogle(); else abandonAuthSheet();
        return;
      }
      // Every fresh ceremony publishes in the customer slot. Only a resume
      // follows the installed login; the Google button does not select storage.
      const receiptKey = slotStorageKey(AUTH_SESSION_KEY, 'customer');
      const previousReceipt = localStorage.getItem(receiptKey);
      localStorage.setItem(receiptKey, JSON.stringify(session));
      try { getSessionOwner().installLocked(staged, true); }
      catch (error) {
        if (previousReceipt === null) localStorage.removeItem(receiptKey);
        else localStorage.setItem(receiptKey, previousReceipt);
        throw error;
      }
      emailAttempt.current = null;
      if (proof) {
        googleProof.current = null;
        cancelGoogleSignIn();
        setStagingGoogle(false);
      }
    }
    if (source === "supabase" && providerSessionRef.current) {
      acceptLoginPolicy(getSessionOwner().loginOf(providerSessionRef.current));
    }
    allowAcceptedSignIn();
    setActiveStorageIdentity(userId || emailAddress, Boolean(staged));
    if (!staged) localStorage.setItem(sessionStorageKey(AUTH_SESSION_KEY), JSON.stringify(session));
    const access = ledgerAccessFor(session, providerSessionRef.current);
    ledgerAccess.current = access;
    setRenderedLedger(() => access);
    const saved = loadState(session, access?.() ?? null);
    authCeremonyActiveRef.current = false;
    activeProviderUserIdRef.current = source === "supabase" ? userId || null : null;
    pendingPolicyUserIdRef.current = null;
    passwordRecoveryUserIdRef.current = null;
    passwordRecoverySessionIdRef.current = null;
    acceptedAskGenerationRef.current = source === "supabase" ? authGenerationRef.current : -1;
    setAuthSession(session);
    setPendingSupabaseSession(null);
    setPasswordRecoverySession(null);
    setBrokerStatus(readBrokerStatus({ owner: toImportPrincipalIdentity(session), current: () => !!access?.() }));
    if (!staged && source === "supabase") announceAcceptedResume();
    sessionStorage.removeItem(AUTH_INTENT_KEY);
    searchLedgerOwnerRef.current = toImportPrincipalIdentity(session);
    setTrades(initialTradesForSession(saved?.trades, source));
    setTradeAccount(saved?.tradeAccount || "all");
    setRules(saved?.rules ?? defaultRules);
    setStatus("Signed in. Account stats are unlocked.");
    setAuthMode(null);
    announce("Signed in. Account stats are unlocked.", "success");
    const returnSection = authIntent?.returnSection;
    if (googleIntent) {
      setSection(googleIntent.section);
    } else if (returnSection && isProtectedSection(returnSection)) {
      setSection(returnSection);
    } else if (!staged && source === "supabase" && window.location.hash === "#pricing") {
      // The installed-session observer revalidates; it has no new destination.
      // Consult the live hash because its callback can predate this navigation.
      return;
    } else if (isProtectedSection(section)) {
      setSection(section);
    } else {
      setSection("dashboard");
    }
  }

  function invalidateProviderSession() {
    advanceAuthGeneration();
    providerSessionRef.current = null;
    validatedAccessTokenRef.current = "";
  }

  function advanceAuthGeneration() {
    workspaceSearchRef.current?.revoke();
    // Remove the previous beta grant synchronously, not at the next queued App render.
    revokeAskCovaAccess();
    authGenerationRef.current += 1;
  }

  function isCurrentSupabaseTask(session: SupabaseSession, generation: number) {
    const current = providerSessionRef.current;
    return (
      authGenerationRef.current === generation &&
      current?.access_token === session.access_token &&
      current?.user.id === session.user.id && (!googleProof.current || googleProof.current.isCurrent())
      && (!emailAttempt.current || (emailAttempt.current.session === session && emailAttemptIsCurrent()))
      && (!!emailAttempt.current || !!googleProof.current || getSessionOwner().currentRevision(session))
    );
  }

  function hasDeletionIdentityContinuity(userId: string, identityGeneration: number) {
    const currentUserId = providerSessionRef.current?.user.id;
    return (
      identitySwitchGenerationRef.current === identityGeneration &&
      (!currentUserId || currentUserId === userId)
    );
  }

  function adoptSupabaseSession(session: SupabaseSession) {
    const previous: ImportPrincipal = {
      identity: toImportPrincipalIdentity(authSessionRef.current),
      authGeneration: authGenerationRef.current,
      identityGeneration: identitySwitchGenerationRef.current,
    };
    const previousSessionId = providerSessionRef.current
      ? getSupabaseAuthSessionId(providerSessionRef.current.access_token) : null;
    advanceAuthGeneration();
    manualTradeAuth.current.refresh(previous, {
      ...previous, identity: session.user.id, authGeneration: authGenerationRef.current,
    }, previousSessionId, getSupabaseAuthSessionId(session.access_token));
    providerSessionRef.current = session;
    validatedAccessTokenRef.current = session.access_token;
    if (pendingPolicyUserIdRef.current === session.user.id) {
      setPendingSupabaseSession(session);
    }
    if (activeProviderUserIdRef.current === session.user.id && session.user.email) {
      acceptedAskGenerationRef.current = authGenerationRef.current;
      setAuthSession((current) => current?.source === "supabase" && current.userId === session.user.id
        ? { ...current, email: session.user.email || current.email, plan: normalizePlan(getSupabaseUserPlan(session.user)) }
        : current);
    }
  }

  function prepareSupabaseIdentity(session: SupabaseSession) {
    const knownUserId = activeProviderUserIdRef.current || pendingPolicyUserIdRef.current || passwordRecoveryUserIdRef.current;
    const switchingIdentity = Boolean(knownUserId && knownUserId !== session.user.id);
    if (switchingIdentity) {
      identitySwitchGenerationRef.current += 1;
      advanceAuthGeneration();
      providerAuthAttemptIdRef.current += 1;
      authCeremonyActiveRef.current = false;
      providerSessionRef.current = null;
      validatedAccessTokenRef.current = "";
      hideWorkspaceForAuthCheck();
      activeProviderUserIdRef.current = null;
      pendingPolicyUserIdRef.current = null;
      passwordRecoveryUserIdRef.current = null;
      setPendingSupabaseSession(null);
      setPasswordRecoverySession(null);
      setAuthMode(null);
    }
  }

  function hasOrdinarySupabaseAuthAuthority(session: SupabaseSession) {
    if (googleProof.current) return googleProof.current.owner === session.user.id && googleProof.current.token === session.access_token;
    if (emailAttempt.current) return emailAttempt.current.session === session && emailAttemptIsCurrent()
      && (!emailAttempt.current.typed || isSupabaseAuthCallback(session.access_token));
    if (requiresFreshSignIn()) return false;
    try {
      const saved = JSON.parse(localStorage.getItem(sessionStorageKey(AUTH_SESSION_KEY)) || "null") as Partial<AuthSession> | null;
      const providerSessionId = getSupabaseAuthSessionId(session.access_token);
      return (
        saved?.source === "supabase"
        && saved.userId === session.user.id
        && Boolean(providerSessionId)
        && saved.providerSessionId === providerSessionId
      );
    } catch {
      return false;
    }
  }

  function rejectUnprovenSupabaseSession(session: SupabaseSession) {
    if (hasOrdinarySupabaseAuthAuthority(session)) return false;
    lockWorkspace(false);
    return true;
  }

  function rejectRecovery() {
    abandonAuthSheet();
    window.history.replaceState(null, "", window.location.pathname);
    announce("This password reset session changed. Request a new reset link.", "warning");
  }

  function beginPasswordRecovery(session: SupabaseSession) {
    const recoverySessionId = getSupabaseAuthSessionId(session.access_token);
    authCeremonyActiveRef.current = true;
    prepareSupabaseIdentity(session);
    advanceAuthGeneration();
    providerSessionRef.current = session;
    validatedAccessTokenRef.current = "";
    activeProviderUserIdRef.current = null;
    pendingPolicyUserIdRef.current = null;
    passwordRecoveryUserIdRef.current = session.user.id;
    passwordRecoverySessionIdRef.current = recoverySessionId;
    setPendingSupabaseSession(null);
    setPasswordRecoverySession(session);
    hideWorkspaceForAuthCheck();
    setAuthMode("login");
  }

  function isCurrentPasswordRecoveryTask(session: SupabaseSession, generation: number, identityGeneration: number) {
    const current = providerSessionRef.current;
    return (
      !providerSessionsBlockedRef.current &&
      authGenerationRef.current === generation &&
      identitySwitchGenerationRef.current === identityGeneration &&
      passwordRecoveryUserIdRef.current === session.user.id &&
      passwordRecoverySessionIdRef.current === getSupabaseAuthSessionId(session.access_token) &&
      current?.user.id === session.user.id &&
      current.access_token === session.access_token && emailAttemptIsCurrent()
    );
  }

  async function updatePendingPassword(password: string) {
    const session = providerSessionRef.current;
    if (!session?.access_token || !session.user.email || passwordRecoveryUserIdRef.current !== session.user.id) {
      throw new Error("This password reset session expired. Request a new reset link.");
    }
    const generation = authGenerationRef.current;
    const identityGeneration = identitySwitchGenerationRef.current;
    if (!isCurrentPasswordRecoveryTask(session, generation, identityGeneration)) throw new Error("Request a new reset link.");
    const verified = await verifySupabaseRecoveryIdentity(session.access_token, session.user.id);
    if (verified.error) throw verified.error;
    if (!isCurrentPasswordRecoveryTask(session, generation, identityGeneration)) {
      throw new Error("This password reset session changed. Request a new reset link.");
    }
    const updated = await updateSupabasePassword(password, session.access_token, session.user.id);
    if (updated.error) throw updated.error;
    if (!isCurrentPasswordRecoveryTask(session, generation, identityGeneration)) {
      throw new Error("This password reset session changed. Sign in with your new password.");
    }
  }

  function finishPasswordRecovery() {
    const session = providerSessionRef.current;
    if (!session?.user?.email || !isCurrentPasswordRecoveryTask(session, authGenerationRef.current, identitySwitchGenerationRef.current)) {
      announce("This password reset session expired. Request a new reset link.", "warning");
      return;
    }
    passwordRecoveryUserIdRef.current = null;
    passwordRecoverySessionIdRef.current = null;
    setPasswordRecoverySession(null);
    window.history.replaceState(null, "", window.location.pathname);
    authCeremonyActiveRef.current = true;
    startSupabaseValidation(session);
  }

  function startSupabaseValidation(session: SupabaseSession) {
    if (providerSessionsBlockedRef.current) {
      return;
    }
    prepareSupabaseIdentity(session);
    const current = providerSessionRef.current;
    if (current?.access_token !== session.access_token || current.user.id !== session.user.id) {
      advanceAuthGeneration();
      providerSessionRef.current = session;
      validatedAccessTokenRef.current = "";
    }
    const generation = authGenerationRef.current;
    void completeSupabaseAuth(session, generation).catch(() => {
      if (isCurrentSupabaseTask(session, generation)) {
        validatedAccessTokenRef.current = "";
        handleSupabaseAuthFailure();
      }
    });
  }

  async function completeSupabaseAuth(session: SupabaseSession, generation: number) {
    const accessToken = session.access_token;
    const user = session.user;
    if (!accessToken || !user.email || validatedAccessTokenRef.current === accessToken) {
      return;
    }
    validatedAccessTokenRef.current = accessToken;

    try {
      const consent = await fetchPolicyAcceptance(accessToken, "GET");
      if (!isCurrentSupabaseTask(session, generation)) {
        return;
      }
      const login = getSessionOwner().loginOf(session);
      if (!consent.accepted || loginPolicyRequired(login)) {
        if (!consent.accepted) {
          await withSessionStore(() => {
            if (isCurrentSupabaseTask(session, generation)) requireLoginPolicy(login);
          });
          if (!isCurrentSupabaseTask(session, generation)) return;
        }
        hideWorkspaceForAuthCheck();
        pendingPolicyUserIdRef.current = user.id;
        setPendingSupabaseSession(session);
        setAuthMode("signup");
        announce("Confirm the current Terms and Privacy Policy to finish account setup.", "warning");
        return;
      }

      pendingPolicyUserIdRef.current = null;
      setPendingSupabaseSession(null);
      const authIntent = readAuthIntent();
      await finishAcceptedSession(session, generation, authIntent?.mode ?? "login");
    } catch (error) {
      if (isCurrentSupabaseTask(session, generation)) {
        validatedAccessTokenRef.current = "";
      }
      throw error;
    }
  }

  async function acceptPendingPolicies() {
    const session = pendingSupabaseSession;
    if (!session?.access_token || !session.user.email) {
      throw new Error("The verified member session expired. Sign in again.");
    }
    const generation = authGenerationRef.current;
    if (!isCurrentSupabaseTask(session, generation)) {
      throw new Error("The verified member session changed. Sign in again.");
    }
    const consent = await fetchPolicyAcceptance(session.access_token, "POST");
    if (!isCurrentSupabaseTask(session, generation) || !consent.accepted) {
      throw new Error("Cova could not record policy acceptance.");
    }
    pendingPolicyUserIdRef.current = null;
    setPendingSupabaseSession(null);
    validatedAccessTokenRef.current = session.access_token;
    const authIntent = readAuthIntent();
    await finishAcceptedSession(session, generation, authIntent?.mode ?? "signup", true);
  }

  async function finishAcceptedSession(session: SupabaseSession, generation: number, mode: AuthMode, checkedAcceptance = false) {
    await withSessionStore(() => {
      if (!isCurrentSupabaseTask(session, generation) || !session.user.email || !sessionIdentity(session)) return;
      if (!googleProof.current && !emailAttempt.current && !getSessionOwner().currentRevision(session)) return;
      const login = getSessionOwner().loginOf(session);
      if (!checkedAcceptance && loginPolicyRequired(login)) {
        hideWorkspaceForAuthCheck();
        activeProviderUserIdRef.current = null;
        pendingPolicyUserIdRef.current = session.user.id;
        setPendingSupabaseSession(session); setAuthMode("signup");
        return;
      }
      completeAuth(session.user.email, mode, "supabase", normalizePlan(getSupabaseUserPlan(session.user)), session.user.id);
    });
  }

  function abandonAuthSheet() {
    try { requireFreshSignIn(); sessionStorage.removeItem(AUTH_INTENT_KEY); } catch { /* still lock this document */ }
    lockWorkspace(false);
  }

  function closeStagedGoogle() {
    cancelGoogleSignIn();
    abandonAuthSheet();
    setStagingGoogle(false);
  }

  function closeAuthSheet() {
    if (googleProof.current) { closeStagedGoogle(); return; }
    cancelGoogleSignIn();
    if (emailAttempt.current || pendingSupabaseSession || passwordRecoverySession || authCeremonyActiveRef.current) {
      abandonAuthSheet();
      return;
    }
    setAuthMode(null);
  }

  async function signOutRestricted() {
    const session = pendingSupabaseSession;
    if (!session || !isCurrentSupabaseTask(session, authGenerationRef.current)) { closeAuthSheet(); return; }
    const privateSession = Boolean(googleProof.current || emailAttempt.current);
    closeAuthSheet();
    try {
      if (!privateSession) await removeOwnedSession(session);
      const result = await settleWithin(signOutSupabase(session), 5_000);
      if (result.error) throw result.error;
    } catch { announce("Signed out on this device. Server session revocation could not be confirmed.", "warning"); }
  }

  async function inspectPendingProviders() {
    const session = pendingSupabaseSession;
    if (!session?.access_token) {
      throw new Error("The verified member session expired. Sign in again.");
    }
    const generation = authGenerationRef.current;
    if (!isCurrentSupabaseTask(session, generation)) {
      throw new Error("The verified member session changed. Sign in again.");
    }
    const response = await fetch("/api/connectors/status", {
      headers: { Authorization: `Bearer ${session.access_token}` },
      signal: AbortSignal.timeout(5_000),
    }).catch(() => null);
    const payload = response ? await response.json().catch(() => ({})) as { providers?: Array<{ provider?: string }> } : {};
    if (!isCurrentSupabaseTask(session, generation) || !response?.ok || !Array.isArray(payload.providers)) {
      throw new Error("Cova could not inspect saved provider credentials.");
    }
    const connected = [...new Set(payload.providers.map((provider) => String(provider.provider || "").trim()).filter(Boolean))];
    announce(connected.length ? `Saved provider credentials: ${connected.join(", ")}.` : "No saved provider credentials were found.", "info");
  }

  async function disconnectPendingProviders() {
    const session = pendingSupabaseSession;
    if (!session?.access_token) {
      throw new Error("The verified member session expired. Sign in again.");
    }
    const generation = authGenerationRef.current;
    if (!isCurrentSupabaseTask(session, generation)) {
      throw new Error("The verified member session changed. Sign in again.");
    }
    const response = await fetch("/api/connectors/disconnect", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${session.access_token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ provider: "all" }),
      signal: AbortSignal.timeout(5_000),
    }).catch(() => null);
    if (!isCurrentSupabaseTask(session, generation) || !response?.ok) {
      throw new Error("Cova could not confirm provider credential deletion.");
    }
    announce("Saved provider credentials were disconnected.", "success");
  }

  function deletedOwnerSlots(owner: string) {
    return (['legacy', 'customer'] as const).map(slot => {
      const receiptKey = slotStorageKey(AUTH_SESSION_KEY, slot);
      const saved = JSON.parse(localStorage.getItem(receiptKey) || 'null') as AuthSession | null;
      return { slot, login: getSessionOwner().deletionLogin(owner, slot),
        receiptId: saved?.source === 'supabase' && saved.userId === owner ? saved.providerSessionId || '' : null,
        active: getActiveStorageIdentity(slot) === encodeURIComponent(owner.trim().toLowerCase()) };
    });
  }

  // Verification timestamps and bearer rotations are not new logins. The
  // coordinator owns the installation generation and selects the live slot.
  function deletionDeviceBinding(session: SupabaseSession, pending: boolean, staged = false): string | null {
    try {
      const id = session.user.id, sid = getSupabaseAuthSessionId(session.access_token);
      if (!id || !sid) return null;
      const coordinator = getSessionOwner(), stamp = coordinator.capture();
      const key = sessionStorageKey(AUTH_SESSION_KEY), active = getActiveStorageIdentity();
      const raw = localStorage.getItem(key);
      const saved = raw === null ? null : JSON.parse(raw) as AuthSession | null;
      if (!staged) {
        if (!coordinator.owns(session)) return null;
        if ((active || !pending) && active !== encodeURIComponent(id.trim().toLowerCase())) return null;
        if ((raw !== null || !pending) && (saved?.source !== 'supabase' || saved.userId !== id || saved.providerSessionId !== sid)) return null;
      }
      // A private Google/email ceremony has not published anything. Bind its
      // unchanged predecessor too, without using that login to authorize this one.
      return JSON.stringify([id, sid, stamp.identity, stamp.generation, key, active, saved?.source,
        saved?.userId, saved?.providerSessionId, saved?.source === 'supabase' ? null : saved?.signedInAt, deletedOwnerSlots(id)]);
    } catch { return null; }
  }

  async function finishConfirmedDeletion(session: SupabaseSession, staged: boolean, current: () => boolean) {
    let lockedLocally = false;
    const revokeLocal = () => {
      if (staged && googleProof.current) closeStagedGoogle(); else abandonAuthSheet();
      lockedLocally = true;
    };
    let journalDataRemoved: Promise<boolean> | undefined;
    const cleaned = await withSessionStore(() => {
      const owner = session.user.id, slots = deletedOwnerSlots(owner);
      if (!deleteMounted.current || !current()) return null;
      revokeLocal();
      let complete = true;
      try { removeDeletedOwnerStorage(session.user.id); } catch { complete = false; }
      journalDataRemoved = deleteDeviceJournalData(owner).then(() => true, () => false);
      // The continuity check above pins all matching installations, including
      // the one not selected by this build. A private ceremony installs nothing.
      for (const {slot, login, receiptId, active} of slots) {
        if (receiptId !== null) localStorage.removeItem(slotStorageKey(AUTH_SESSION_KEY, slot));
        if (active) {
          localStorage.removeItem(slotStorageKey(OAUTH_FIRM_KEY, slot));
          clearActiveStorageIdentity(slot);
        }
        if (!getSessionOwner().removeDeletedLoginLocked(owner, slot, login)) complete = false;
      }
      if (!staged) cancelGoogleSignIn(true);
      return complete;
    }).catch(() => {
      // The server already confirmed deletion. If the store lock itself failed,
      // close only this still-current document; never purge shared data unlocked.
      if (!lockedLocally && deleteMounted.current && current()) revokeLocal();
      return false;
    });
    if (cleaned === null) {
      announce('Account deleted. The browser identity changed, so its local data was left untouched.', 'warning');
    } else {
      const complete = cleaned && await journalDataRemoved;
      announce(complete ? 'Your Cova account and connector records were deleted.' : 'Account deleted. Browser storage cleanup could not be fully confirmed.', complete ? 'success' : 'warning');
    }
  }

  async function deletePendingAccount() {
    const session = pendingSupabaseSession;
    const staged = googleProof.current || emailAttempt.current;
    if (!session?.access_token || !session.user.id || (staged && !isCurrentSupabaseTask(session, authGenerationRef.current))) {
      throw new Error("The verified member session expired. Sign in again.");
    }
    const generation = authGenerationRef.current;
    const readDeviceBinding = () => deletionDeviceBinding(session, true, Boolean(staged));
    const deviceBinding = readDeviceBinding();
    if (deviceBinding === null) throw new Error('The browser account changed. Reload before trying again.');
    const current = () => staged === (googleProof.current || emailAttempt.current) && readDeviceBinding() === deviceBinding
      && (Boolean(staged) || !requiresFreshSignIn())
      && isCurrentSupabaseTask(session, generation) && !providerSessionsBlockedRef.current
      && !passwordRecoveryUserIdRef.current && pendingPolicyUserIdRef.current === session.user.id
      && validatedAccessTokenRef.current === session.access_token;
    return withDeleteConfirmation(false, current, async () => {
      const deletionIdentityGeneration = identitySwitchGenerationRef.current;
      advanceAuthGeneration();
      const response = await fetch("/api/account/delete", {
        method: "DELETE",
        headers: { Authorization: `Bearer ${session.access_token}` },
        signal: AbortSignal.timeout(10_000),
      }).catch(() => null);
      const data = response ? await response.json().catch(() => ({})) as { deleted?: boolean; error?: string } : {};
      if (!response?.ok || !data.deleted) {
        throw new Error(data.error || "Account deletion could not be completed.");
      }
      await finishConfirmedDeletion(session, Boolean(staged), () => {
        if (!hasDeletionIdentityContinuity(session.user.id, deletionIdentityGeneration) || readDeviceBinding() !== deviceBinding) return false;
        return staged === (googleProof.current || emailAttempt.current)
          && (!staged || isCurrentSupabaseTask(session, authGenerationRef.current));
      });
    });
  }

  function handleSupabaseAuthFailure() {
    hideWorkspaceForAuthCheck();
    announce("Account verification is temporarily unavailable. Reload to retry.", "warning");
  }

  function hideWorkspaceForAuthCheck() {
    ledgerAccess.current = null;
    revokeAskCovaAccess();
    setAuthSession(null);
    setBrokerStatus(null);
    setMobileOpen(false);
    setTrades([]);
    setRules(defaultRules);
    setStatus("Account verification pending.");
    if (isProtectedSection(section)) {
      setSection("overview");
    }
  }

  function tryPurgeCurrentAccountDeviceData() {
    try { removeCurrentIdentityStorage(); return true; } catch { return false; }
  }

  // No caller that merely observes, rejects or abandons may mutate shared auth.
  function lockWorkspace(announceChange = true) {
    ledgerAccess.current = null;
    emailAttempt.current = null;
    googleProof.current = null;
    providerSessionsBlockedRef.current = true;
    authCeremonyActiveRef.current = false;
    providerAuthAttemptIdRef.current += 1;
    invalidateProviderSession();
    activeProviderUserIdRef.current = null;
    pendingPolicyUserIdRef.current = null;
    passwordRecoveryUserIdRef.current = null;
    passwordRecoverySessionIdRef.current = null;
    setAuthSession(null);
    setPendingSupabaseSession(null);
    setPasswordRecoverySession(null);
    setBrokerStatus(null);
    setAuthMode(null);
    setMobileOpen(false);
    setTrades([]);
    setRules(defaultRules);
    setStatus("Signed out. Account stats are hidden.");
    if (announceChange) {
      announce("Signed out. Account stats are hidden.", "info");
    }
    if (isProtectedSection(section)) {
      setSection("overview");
    }
  }

  function removeOwnedSession(session: SupabaseSession) {
    return withSessionStore(() => removeOwnedSessionLocked(session));
  }

  function removeOwnedSessionLocked(session: SupabaseSession) {
    const coordinator = getSessionOwner();
    if (!coordinator.owns(session)) return false;
    const key = sessionStorageKey(AUTH_SESSION_KEY);
    const raw = localStorage.getItem(key);
    const saved = JSON.parse(raw || "null") as AuthSession | null;
    const ownsReceipt = saved?.source === "supabase" && saved.userId === session.user.id && saved.providerSessionId === getSupabaseAuthSessionId(session.access_token);
    if (ownsReceipt) localStorage.removeItem(key);
    if (ownsReceipt && getActiveStorageIdentity() === encodeURIComponent(session.user.id.toLowerCase())) {
      localStorage.removeItem(sessionStorageKey(OAUTH_FIRM_KEY));
      clearActiveStorageIdentity();
    }
    cancelGoogleSignIn(true);
    return coordinator.removeLocked(session);
  }

  async function signOut() {
    const source = authSession?.source;
    const current = providerSessionRef.current;
    // The action belongs to the login that rendered it, not a replacement that
    // may already be undergoing validation in this document.
    const session = source === "supabase" && current && current.user.id === authSession?.userId
      && getSupabaseAuthSessionId(current.access_token) === authSession.providerSessionId ? current : null;
    const accessToken = session?.access_token;
    try { requireFreshSignIn(); sessionStorage.removeItem(AUTH_INTENT_KEY); } catch { /* still revoke the captured login */ }
    lockWorkspace(true);
    let cleanupFailed = false;
    if (source === "supabase" && session) {
      await removeOwnedSession(session).catch(() => { cleanupFailed = true; });
    } else if (source === "local-preview" || source === "hosted") {
      await withSessionStore(() => {
        const saved = JSON.parse(localStorage.getItem(sessionStorageKey(AUTH_SESSION_KEY)) || "null");
        if (saved?.source !== source || saved?.signedInAt !== authSession?.signedInAt || saved?.email !== authSession?.email) return;
        localStorage.removeItem(sessionStorageKey(AUTH_SESSION_KEY));
        localStorage.removeItem(sessionStorageKey(OAUTH_FIRM_KEY));
        clearActiveStorageIdentity();
      }).catch(() => { cleanupFailed = true; });
    }
    if (source !== "local-preview") {
      if (accessToken) {
        const response = await fetch("/api/connectors/disconnect", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${accessToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ provider: "all" }),
          signal: AbortSignal.timeout(5_000),
        }).catch(() => null);
        cleanupFailed ||= !response?.ok;
      } else {
        cleanupFailed = true;
      }
    }

    if (source === "supabase" && session) {
      const result = await settleWithin(signOutSupabase(session), 5_000).catch(() => ({ error: new Error("Sign-out timed out.") }));
      cleanupFailed ||= Boolean(result.error);
    }
    const logoutUrl = source === "hosted" && getHostedLogoutUrl();
    if (logoutUrl) {
      const response = await fetch(logoutUrl, {
        method: "POST",
        credentials: "include",
        signal: AbortSignal.timeout(5_000),
      }).catch(() => null);
      cleanupFailed ||= !response?.ok;
    }
    if (cleanupFailed) {
      announce("Signed out locally. Remote session or connector cleanup could not be fully confirmed.", "warning");
    }
  }

  async function deleteAccount() {
    if (!authSession) {
      return;
    }
    const deletingUserId = authSession.userId;
    const deletionSession = providerSessionRef.current;
    const generation = authGenerationRef.current;
    const demo = authSession.source === "local-preview";
    const readDeviceBinding = () => deletionSession ? deletionDeviceBinding(deletionSession, false) : null;
    const deviceBinding = readDeviceBinding();
    let failure: string | undefined;
    const warn = (message: string) => { failure = message; announce(message, 'warning'); };
    const current = () => {
      if (authSessionRef.current !== authSession || generation !== authGenerationRef.current
        || pendingPolicyUserIdRef.current || passwordRecoveryUserIdRef.current || authCeremonyActiveRef.current) return false;
      // A different tab may have switched this device's storage owner without a React render.
      try {
        const saved: AuthSession | null = JSON.parse(localStorage.getItem(sessionStorageKey(AUTH_SESSION_KEY)) || "null");
        const owner = toImportPrincipalIdentity(authSession);
        if (!owner || getActiveStorageIdentity() !== encodeURIComponent(owner.toLowerCase())
          || saved?.source !== authSession.source
          || toImportPrincipalIdentity(saved) !== owner) return false;
        if (demo) return !providerSessionRef.current && !getSessionOwner().peek() && saved.signedInAt === authSession.signedInAt;
        return !!deletionSession && !requiresFreshSignIn() && hasCurrentLoginPolicy(getSessionOwner().loginOf(deletionSession))
          && !providerSessionsBlockedRef.current && activeProviderUserIdRef.current === deletingUserId
          && isCurrentSupabaseTask(deletionSession, generation) && deviceBinding !== null && readDeviceBinding() === deviceBinding;
      } catch { return false; }
    };
    if (!current()) { warn('The browser account changed. Reload before trying again.'); return failure; }
    await withDeleteConfirmation(demo, current, async () => {
      if (authSession.source === "local-preview") {
        let journalDataRemoved: Promise<boolean> | undefined;
        const deviceCleanupConfirmed = await withSessionStore(() => {
          if (!current()) return null;
          abandonAuthSheet();
          const cleaned = tryPurgeCurrentAccountDeviceData();
          journalDataRemoved = deleteDeviceJournalData(toImportPrincipalIdentity(authSession)).then(() => true, () => false);
          localStorage.removeItem(sessionStorageKey(AUTH_SESSION_KEY));
          localStorage.removeItem(sessionStorageKey(OAUTH_FIRM_KEY));
          clearActiveStorageIdentity();
          return cleaned;
        }).catch(() => false);
        if (deviceCleanupConfirmed === null) return;
        const complete = deviceCleanupConfirmed && await journalDataRemoved;
        announce(complete ? "Demo account data was removed from this device." : "Demo account closed. Browser storage cleanup could not be fully confirmed.", complete ? "success" : "warning");
        return;
      }

      if (
        !deletingUserId ||
        !deletionSession?.access_token ||
        deletionSession.user.id !== deletingUserId ||
        validatedAccessTokenRef.current !== deletionSession.access_token
      ) {
        hideWorkspaceForAuthCheck();
        announce("The verified account changed. Reload before trying account deletion again.", "warning");
        return;
      }

      const deletionIdentityGeneration = identitySwitchGenerationRef.current;
      advanceAuthGeneration();

      try {
        const response = await fetch("/api/account/delete", {
          method: "DELETE",
          headers: { Authorization: `Bearer ${deletionSession.access_token}` },
          signal: AbortSignal.timeout(10_000),
        });
        const data = await response.json() as { deleted?: boolean; error?: string };
        if (!response.ok || !data.deleted) {
          throw new Error(data.error || "Account deletion could not be completed.");
        }
        await finishConfirmedDeletion(deletionSession, false, () => {
          if (!hasDeletionIdentityContinuity(deletingUserId, deletionIdentityGeneration) || readDeviceBinding() !== deviceBinding) return false;
          return !googleProof.current && !emailAttempt.current;
        });
      } catch (error) {
        warn(error instanceof Error ? error.message : "Account deletion could not be completed.");
      }
    });
    return failure;
  }

  function signInAsDevPreview() {
    if (!isDemoPreviewEnabled()) {
      openAuth("login");
      return;
    }
    completeAuth(DEV_PREVIEW_EMAIL, "login", "local-preview", "pro");
  }

  function upgradeToPro() {
    const signupEntry = section === "pricing" ? "pricing-pro" : "signup";
    if (isBillingEnabled()) {
      if (authSession?.source !== "supabase") { setAuthMode(signupEntry); return; }
      openBilling(); return;
    }
    const checkoutUrl = getProCheckoutUrl();
    if (!checkoutUrl && !isDemoPreviewEnabled()) {
      announce("Pro checkout is not open yet. Keep using Free while billing is prepared.", "warning");
      return;
    }

    if (!authSession) {
      setAuthMode(signupEntry);
      announce("Create a free account first, then choose Pro.", "info");
      return;
    }

    if (checkoutUrl) {
      window.location.assign(checkoutUrl);
      return;
    }

    if (isDemoPreviewEnabled()) {
      const nextSession: AuthSession = {
        ...authSession,
        plan: "pro",
        subscriptionStatus: "preview",
      };
      setAuthSession(nextSession);
      localStorage.setItem(sessionStorageKey(AUTH_SESSION_KEY), JSON.stringify(nextSession));
      announce("Pro preview unlocked locally.", "success");
      return;
    }

    announce("Pro checkout is not configured yet. Keep using the free preview for now.", "warning");
  }

  function openFirmOAuth(firmId: PropFirmId) {
    if (firmId === "topstepx") {
      localStorage.removeItem(sessionStorageKey(OAUTH_FIRM_KEY));
      setStatus("TopstepX is available through CSV import only.");
      announce("TopstepX is CSV-only. Upload an export from Trade History.", "info");
      go("import");
      return;
    }
    if (!entitlements.canUseDirectSync) {
      setStatus("Direct account sync is a Pro feature. CSV import remains available on Free.");
      announce("Direct account sync is a Pro feature. Use CSV import or review Pro.", "warning");
      go("pricing");
      return;
    }
    const firm = getPropFirm(firmId);
    setOauthFirmId(firm.id);
    localStorage.setItem(sessionStorageKey(OAUTH_FIRM_KEY), firm.id);
    setStatus(`Opening ${firm.name} read-only sign-in.`);
    announce(`Opening ${firm.name} read-only sign-in.`, "info");
    go("oauth");
  }

  function completeFirmOAuth(firmId: PropFirmId) {
    if (firmId === "topstepx") {
      localStorage.removeItem(sessionStorageKey(OAUTH_FIRM_KEY));
      setStatus("TopstepX is available through CSV import only.");
      announce("TopstepX direct linking is unavailable. Use CSV import.", "warning");
      go("import");
      return;
    }
    const firm = getPropFirm(firmId);
    const nextStatus: BrokerStatus = {
      provider: firm.name,
      status: "connected",
      connected: true,
      connectionId: `dev-${firm.id}-${Date.now()}`,
      message: `${firm.name} linked in read-only preview. Dashboard is now showing the account source Cova will review.`,
      updatedAt: new Date().toISOString(),
    };
    localStorage.setItem(BROKER_STATUS_KEY, JSON.stringify(nextStatus));
    setBrokerStatus(nextStatus);
    window.dispatchEvent(new CustomEvent("cova:broker-status"));
    setStatus(nextStatus.message);
    announce(`${firm.name} connected read-only.`, "success");
    go("dashboard");
  }

  function cancelFirmOAuth() {
    announce("Connection cancelled. You can still upload a trade export.", "info");
    go("import");
  }

  function announce(message: string, tone: ToastTone = "info") {
    setToast({ message, tone });
    window.setTimeout(() => setToast((current) => current?.message === message ? null : current), 2800);
  }

  // A retained callback can only consume its own prompt, once, even before React renders.
  useLayoutEffect(() => {
    deleteMounted.current = true;
    return () => { deleteMounted.current = false; decisionRef.current?.settle(false); };
  }, []);
  useLayoutEffect(() => {
    const decision = decisionRef.current;
    if (decision && !decision.current()) decision.settle(false);
  });

  async function withDeleteConfirmation(demo: boolean, authorized: () => boolean, perform: () => Promise<void>) {
    const location = window.location.href;
    const current = () => deleteMounted.current && location === window.location.href && authorized();
    if (deleteBusy.current || !current()) return;
    deleteBusy.current = true;
    try {
      // The mobile footer also requests menu dismissal in this click. Keep the
      // initiator mounted underneath the modal so cancelling restores that button.
      if (mobileOpen) setMobileOpen(true);
      const accepted = await new Promise<boolean>(resolve => {
        const decision: DeleteDecision = {
          demo, current,
          opener: document.activeElement instanceof HTMLElement ? document.activeElement : null,
          settle(affirmative) {
            if (decisionRef.current !== decision) return;
            decisionRef.current = null;
            setDeleteDecision(null);
            resolve(affirmative);
          },
        };
        decisionRef.current = decision;
        setDeleteDecision(decision);
      });
      if (accepted && current()) await perform();
    } finally {
      deleteBusy.current = false;
    }
  }

  function getCurrentImportPrincipal(): ImportPrincipal | null {
    return workspaceSync.canEditNow() ? boundLedgerPrincipal() : null;
  }

  function boundLedgerPrincipal(): ImportPrincipal | null {
    if (!ledgerKeyNow()) return null;
    const session = authSessionRef.current;
    const identity = toImportPrincipalIdentity(session);
    if (!identity || identity !== toImportPrincipalIdentity(authSession)) return null;
    return {
      authGeneration: authGenerationRef.current,
      identity,
      identityGeneration: identitySwitchGenerationRef.current,
    };
  }

  function workspaceIdentityCurrent() {
    if (!dashboardPrincipal || searchLedgerOwnerRef.current !== dashboardPrincipal.identity
      || !isImportPrincipalCurrent(dashboardPrincipal, boundLedgerPrincipal())
      || providerSessionsBlockedRef.current || authCeremonyActiveRef.current
      || pendingPolicyUserIdRef.current || passwordRecoveryUserIdRef.current) return false;
    if (authSessionRef.current?.source !== 'supabase') return true;
    try {
      const saved = JSON.parse(localStorage.getItem(sessionStorageKey(AUTH_SESSION_KEY)) || 'null');
      return activeProviderUserIdRef.current === dashboardPrincipal.identity
        && providerSessionRef.current?.user.id === dashboardPrincipal.identity
        && !!validatedAccessTokenRef.current
        && validatedAccessTokenRef.current === providerSessionRef.current?.access_token
        && saved?.userId === dashboardPrincipal.identity
        && saved?.providerSessionId === getSupabaseAuthSessionId(providerSessionRef.current?.access_token || '');
    } catch { return false; }
  }

  const workspaceSearchSource = {
    askCovaEnabled,
    owner: searchLedgerOwnerRef.current,
    scopeKey: JSON.stringify(dashboardPrincipal),
    trades,
    names: accountNames,
    isCurrent: () => workspaceSync.canEditNow() && workspaceIdentityCurrent(),
  };
  const dashboardSelectionCurrent = historySelection.current.capture();
  const askScopeCurrent = () => coveeRoute(window.location.hash) && workspaceIdentityCurrent()
    && dashboardSelectionCurrent() && reviewRange.current();
  async function captureAskScope() {
    if (!askScopeCurrent()) return null;
    const savedCurrent = await workspaceSync.captureAskCovaAuthority();
    return savedCurrent && askScopeCurrent() ? () => askScopeCurrent() && savedCurrent() : null;
  }
  const manualTradePrincipal = manualTradeAuth.current.capture(dashboardPrincipal);
  // Distinguish a new visit to the same storage phase from the original grant.
  const reviewEpoch = useMemo(() => ({}), [dashboardPrincipal?.identity, dashboardPrincipal?.authGeneration,
    dashboardPrincipal?.identityGeneration, tradeAccount, workspaceSync.phase, workspaceSync.enabled, section]);
  const liveReviewEpoch = useRef(reviewEpoch);
  liveReviewEpoch.current = reviewEpoch;
  const pickedReview = useRef<{id:string; epoch:object; editor?: TradeReviewAccess; paused?: (displayScopeCurrent?: () => boolean) => TradeReviewAccess | null} | null>(null);
  const onReviewPage = section === 'dashboard' || section === 'journal';
  if (!dashboardPrincipal || !onReviewPage) pickedReview.current = null;
  function reviewFor(id: string, keepEditor = false): TradeReviewAccess | null {
    if (!dashboardPrincipal || !onReviewPage || !workspaceSync.hasWorkspace ||
        liveReviewEpoch.current !== reviewEpoch || !dashboardSelectionCurrent()) return null;
    // Even an unavailable new pick retires callbacks for the previous trade.
    if (pickedReview.current && pickedReview.current.id !== id) pickedReview.current = null;
    if (!workspaceSync.allowEdit || !workspaceSync.canEditNow()) {
      // Keep only an already-open, still owner/row-bound editor during background
      // sync. Its write methods remain blocked by the live phase/epoch checks.
      const picked = pickedReview.current;
      return workspaceSync.enabled && ['saved','saving','error','review'].includes(workspaceSync.phase) && picked?.id === id
        ? picked.paused?.(keepEditor && picked.editor?.mode === 'cloud' ? workspaceIdentityCurrent : undefined) ?? null : null;
    }
    const owner = dashboardPrincipal.identity;
    const mode = workspaceSync.enabled ? (workspaceSync.phase === 'saved' ? 'cloud' : workspaceSync.phase === 'local' ? 'local' : null)
      : workspaceSync.phase === 'disabled' ? 'local' : null;
    const account = reviewTradeAccount(tradesRef.current, id, tradeAccountKey);
    if (!mode || !account || (tradeAccount !== 'all' && tradeAccount !== account)) return null;
    const provider = providerSessionRef.current;
    const member = authSession?.source === 'supabase';
    if (mode === 'cloud' && (!member || workspaceSync.owner !== owner || !provider)) return null;
    if (!pickedReview.current || pickedReview.current.epoch !== reviewEpoch) pickedReview.current = {id,epoch:reviewEpoch};
    const picked = pickedReview.current;
    let previousLedger: string | null = null, storedAccount: string | null = null;
    const attached = () => {
      try {
        if (window.location.hash !== `#${section}` || pickedReview.current !== picked || !dashboardSelectionCurrent() ||
          identitySwitchGenerationRef.current !== dashboardPrincipal.identityGeneration ||
          currentLedgerFields.current.tradeAccount !== tradeAccount || reviewTradeAccount(tradesRef.current,id,tradeAccountKey)!==account) return false;
        const key = ledgerKeyNow();
        if (!key) return false;
        // Even before another tab's storage event, a removed row has no authority.
        const raw = localStorage.getItem(key); if (!raw) return false;
        if (raw !== previousLedger) {
          const saved = JSON.parse(raw); storedAccount = reviewTradeAccount<Trade>(saved.trades,id,tradeAccountKey); previousLedger = raw;
        }
        if (storedAccount !== account) return false;
        const browserOnly = localStorage.getItem('cova-workspace-mode-v2:'+encodeURIComponent(owner)) === 'local';
        if (workspaceSync.enabled) return (mode === 'local') === browserOnly;
        // A disabled cloud build must not silently redirect a known account copy.
        return !member || browserOnly || !localStorage.getItem('cova-workspace-cache-v2:'+encodeURIComponent(owner));
      } catch { return false; }
    };
    const providerCurrent = (displayOnly: boolean) => {
      if (!member) return true;
      try { return !!provider && (displayOnly ? getSessionOwner().owns(provider) : getSessionOwner().currentRevision(provider)); }
      catch { return false; }
    };
    const grantAttached = () => workspaceIdentityCurrent() && providerCurrent(false) && attached();
    const current = () => liveReviewEpoch.current === reviewEpoch && workspaceSync.canEditNow() && grantAttached();
    // An open editor can remain visible without authorizing an operation.
    const displayAttached = (scopeCurrent: () => boolean) => scopeCurrent() && providerCurrent(true) && attached();
    const binding = JSON.stringify([dashboardPrincipal.authGeneration,dashboardPrincipal.identityGeneration,tradeAccount]);
    const key = ledgerKeyNow();
    if (!key) return null;
    // Only the in-memory editor follows an installed login across token revisions.
    // The capability key, epoch and synchronous write checks still rotate.
    const login = member && provider ? getSessionOwner().loginOf(provider) : authSession?.signedInAt;
    if (!login) return null;
    const editorKey = JSON.stringify([mode, owner, login, dashboardPrincipal.identityGeneration, tradeAccount, account, id]);
    if (!current()) {
      // Publication precedes the auth subscriber. An unrelated render in between
      // may retain only the same open editor, never issue a new action grant.
      return keepEditor && member && picked.editor?.editorKey === editorKey && displayAttached(workspaceIdentityCurrent) ? picked.editor : null;
    }
    const withAssignment = (access: TradeReviewAccess): TradeReviewAccess => ({ ...access, editorKey,
      assignSetup: (expected, name) => assignTradeSetup({ owner, key, account, id,
        current: () => {
          if (!current() || ledgerKeyNow() !== key) return false;
          if (mode === 'local') return true;
          // Do not queue an edit against a deleted, moved or unacknowledged trade.
          const saved = readWorkspaceCache(owner)?.find(r => r.kind === 'trade' && r.recordId === id);
          return !!saved && !saved.deletedAt && saved.accountId === account && saved.payload.id === id && saved.payload.setup === expected;
        },
        ledger: () => ({ trades: tradesRef.current, ...currentLedgerFields.current }),
        publish: next => {
          assignedLedger.current = { key, trades: next, ...currentLedgerFields.current };
          tradesRef.current = next;
          setTrades(next);
        },
      }, expected, name),
    });
    if (mode === 'local') {
      const access = withAssignment(createTradeReviewAccess({owner,account,trade:id,mode,current,binding}));
      if (keepEditor) picked.editor = access;
      return access;
    }
    const row = readWorkspaceCache(owner)?.find(r=>r.kind==='trade' && r.recordId===id && !r.deletedAt);
    if (!row || row.accountId!==account || row.payload.id!==id) return null;
    const sessionId = getSupabaseAuthSessionId(provider!.access_token);
    if (!sessionId) return null;
    const access = withAssignment(createTradeReviewAccess({owner,account:row.accountId,trade:row.recordId,mode,current,binding,
      cloud:{sessionId, verifiedToken:()=>providerSessionRef.current===provider && validatedAccessTokenRef.current===provider!.access_token ? provider!.access_token : null}}));
    if (keepEditor) picked.editor = access;
    picked.paused = scopeCurrent => (scopeCurrent ? displayAttached(scopeCurrent) : grantAttached()) ? access : null;
    return access;
  }
  const journalActions = {
    reviewFor,
    accountStorage: workspaceSync.enabled && workspaceSync.phase !== "local",
    draftKey: dashboardPrincipal ? JSON.stringify([dashboardPrincipal.identity, tradeAccount]) : undefined,
    read: (date: string) => dashboardPrincipal && dashboardSelectionCurrent() && isImportPrincipalCurrent(dashboardPrincipal,getCurrentImportPrincipal()) ? readDailyJournal(dashboardPrincipal.identity,tradeAccount,date) : "",
    readEntry: (date: string) => dashboardPrincipal && dashboardSelectionCurrent() && isImportPrincipalCurrent(dashboardPrincipal,getCurrentImportPrincipal()) ? readDailyJournalEntry(dashboardPrincipal.identity,tradeAccount,date) : {note:"",tradeId:null},
    list: () => dashboardPrincipal && dashboardSelectionCurrent() && isImportPrincipalCurrent(dashboardPrincipal,getCurrentImportPrincipal()) ? listDailyJournalEntries(dashboardPrincipal.identity,tradeAccount) : [],
    save: (date: string, note: string, tradeId?: string | null, pickedAccount?: string) => Boolean(
      dashboardPrincipal && dashboardSelectionCurrent() && isImportPrincipalCurrent(dashboardPrincipal,getCurrentImportPrincipal()) &&
      canSaveJournalTrade(tradesRef.current,tradeAccount,ledgerKeyNow(),tradeId,pickedAccount) &&
      saveDailyJournal(dashboardPrincipal.identity,tradeAccount,date,note,tradeId)),
  };
  function createManualAccount(name: string) {
    const principal = getCurrentImportPrincipal();
    if (!isImportPrincipalCurrent(dashboardPrincipal, principal)) return "Your account changed. Reopen Accounts.";
    if (!window.dispatchEvent(new Event('cova:before-account-change', { cancelable: true }))) return "Keep or discard your open draft first.";
    const key = newManualAccountKey();
    if (!saveManualAccountName(principal!.identity, key, name)) return "Use a unique account name and check that browser storage is available.";
    historySelection.current.change(); setTradeAccount(key); window.dispatchEvent(new Event('cova:history-selection')); go('dashboard');
    return null;
  }
  function renameManualAccount(key: string, name: string) {
    const principal = getCurrentImportPrincipal();
    if (!isImportPrincipalCurrent(dashboardPrincipal, principal) || (key !== 'local' && !tradeAccounts.includes(key))) return "Your account changed. Reopen Accounts.";
    return saveManualAccountName(principal!.identity, key, name) ? null : "Use a unique account name and check that browser storage is available.";
  }
  function prepareRemoveAccount(key: string) {
    const principal = getCurrentImportPrincipal();
    if (!isImportPrincipalCurrent(dashboardPrincipal, principal)) return null;
    const preview = prepareAccountRemoval(principal!.identity, key, tradesRef.current, [...new Set([...tradeAccounts, "local"])]);
    if (!preview || !cleanupAccess() || hasPending(principal!.identity)) return null;
    if (workspaceSync.enabled && workspaceSync.phase !== 'local') {
      const revision = workspaceSync.removalRevision(), provider = providerSessionRef.current;
      const sessionId = provider && getSupabaseAuthSessionId(provider.access_token);
      if (revision === null || !sessionId || !workspaceIdentityCurrent() || !getSessionOwner().currentRevision(provider)) return null;
      return { ...preview, principal: principal!, cloud: {revision,sessionId,
        current: () => providerSessionRef.current === provider && getSessionOwner().currentRevision(provider)} };
    }
    if (authSessionRef.current?.source === 'supabase' && localStorage.getItem('cova-workspace-mode-v2:'+encodeURIComponent(principal!.identity)) !== 'local' && readWorkspaceCache(principal!.identity)) return null;
    return { ...preview, principal: principal! };
  }
  async function removeTradingAccount(preview: AccountRemovalPreview) {
    const principal = getCurrentImportPrincipal();
    if (!isImportPrincipalCurrent(preview.principal || null, principal)) return "Your account changed or storage is busy. Reopen Accounts after saving finishes.";
    if (!window.dispatchEvent(new Event('cova:before-account-change', { cancelable: true }))) return "Keep or discard your open draft first.";
    const owner = principal!.identity;
    const commitLocal = () => {
      const result = commitAccountRemoval(owner, preview, tradesRef.current, currentLedgerFields.current.rules, currentLedgerFields.current.tradeAccount);
      if (result.error) return result.error;
      historySelection.current.change(); window.dispatchEvent(new Event('cova:history-selection'));
      tradesRef.current = result.trades; setTrades(result.trades); setTradeAccount(result.selection);

      return null;
    };
    if (Boolean(preview.cloud) !== (workspaceSync.enabled && workspaceSync.phase !== 'local')) return 'Account storage changed. Reopen Accounts.';
    if (preview.cloud) {
      const {revision,sessionId,current: previewSessionCurrent} = preview.cloud, provider = providerSessionRef.current;
      if (!provider) return 'Your session changed. Reopen Accounts.';
      const current = () => previewSessionCurrent() && isImportPrincipalCurrent(preview.principal || null,boundLedgerPrincipal()) && workspaceIdentityCurrent() &&
        providerSessionRef.current === provider && validatedAccessTokenRef.current === provider.access_token &&
        getSupabaseAuthSessionId(provider.access_token) === sessionId && getSessionOwner().currentRevision(provider);
      const unchanged = () => prepareAccountRemoval(owner,preview.account,tradesRef.current,[preview.account])?.fingerprint === preview.fingerprint;
      const error = await workspaceSync.removeCloudAccount(owner,preview,revision,provider.access_token,current,unchanged,commitLocal);
      if (error) return error;
    } else {
      const grant=cleanupAccess();if(!grant)return 'Your session changed. Reopen Accounts.';
      const current=()=>grant.current() && workspaceSync.canEditNow() && deviceCleanupMode(owner);
      try {
        await withCleanupLock(owner,async()=>{
          const p=await stageAccount(preview,grant.login,grant.key,current);
          if(!current()){forgetCleanup(p);throw Error('Your storage mode changed.');}
          const error=commitLocal();if(error){if(!localStorage.getItem('cova-account-removal-recovery-v1:'+encodeURIComponent(owner)))forgetCleanup(p);throw Error(error);}
          advanceCleanup(p,'committed');await finishCleanup(p,current);
        });
      } catch(err){const message=err instanceof Error?err.message:cleanupFailed;if(grant.current())setCleanupWarning({owner,message});return message;}
    }
    setCleanupWarning(null);
    announce(preview.cloud ? "Account history removed from your saved workspace and this device." : "Account history removed from this device only.", "success");
    return null;
  }
  function addManualTrade(draft: ManualTradeDraft, account: string) {
    const result = appendManualTrade(tradesRef.current,draft,account,planEntitlements[authSessionRef.current?.plan ?? "free"].maxStoredTrades,manualTradePrincipal.current,getCurrentImportPrincipal(),dashboardSelectionCurrent(),tradeAccounts);
    if (result.error) return result.error;
    const key = ledgerKeyNow(); if (!key) return "Account changed. Reopen the trade.";
    try { localStorage.setItem(key,JSON.stringify({trades:result.trades,rules,tradeAccount:account})); }
    catch { return "Could not save on this browser. Free storage and try again."; }
    tradesRef.current=result.trades;setTrades(result.trades);selectTradeAccount(account);
    announce("Manual trade saved. Broker records are unchanged.","success");return null;
  }
  function confirmManualNetRows(expectedRows: readonly Trade[], account: string) {
    if (account !== tradeAccount) return "Account changed. Reopen the recap.";
    const result = confirmManualNet(tradesRef.current, expectedRows, account, dashboardPrincipal, getCurrentImportPrincipal(), dashboardSelectionCurrent());
    if (result.error) return result.error;
    const key = ledgerKeyNow(); if (!key) return "Account changed. Reopen the recap.";
    const error = persistManualNetConfirmation(dashboardPrincipal?.identity || "", account, expectedRows, key);
    if (error) return error;
    announce("Selected manual amounts confirmed as net. Amounts are unchanged.", "success");
    return null;
  }
  function deleteManualTrade(id: string) {
    const next=removeManualTrade(tradesRef.current,id,dashboardPrincipal,getCurrentImportPrincipal(),dashboardSelectionCurrent());
    if (!next) return false;
    const key = ledgerKeyNow(); if (!key) return false;
    try { localStorage.setItem(key,JSON.stringify({trades:next,rules,tradeAccount})); } catch { return false; }
    const deleted = tradesRef.current.find(t=>t.id===id);
    tradesRef.current=next;setTrades(next);
    if (deleted && dashboardPrincipal) void deleteLocalTradeReviews(dashboardPrincipal.identity,tradeAccountKey(deleted),id).catch(() => {
      if (ledgerKeyNow()) announce('Trade removed, but device review cleanup failed. Clear this site’s storage to remove remaining device copies.', 'warning');
    });
    announce("Manual entry removed.","success");return true;
  }

  // The dashboard captures this callback when the trade opens. Compare its
  // complete ledger with storage under the same lock used for workspace changes.
  async function saveTradeNote(id: string, notes: string, account: string, editorCurrent: () => boolean) {
    const owner = dashboardPrincipal?.identity, key = ledgerKeyNow();
    if (!owner || !key) return false;
    try {
      return await withCleanupLock(owner, async () => {
        const current = () => editorCurrent() && ledgerKeyNow() === key && workspaceIdentityCurrent() &&
          workspaceSync.canEditNow() && dashboardSelectionCurrent() && tradesRef.current === trades &&
          currentLedgerFields.current.rules === rules && currentLedgerFields.current.tradeAccount === tradeAccount &&
          !hasPending(owner) && localStorage.getItem(recoveryKeyFor(owner)) === null;
        if (!current()) return false;
        const raw = localStorage.getItem(key);
        if (!raw) return false;
        const saved = JSON.parse(raw);
        if (JSON.stringify(saved.trades) !== JSON.stringify(trades) || JSON.stringify(saved.rules) !== JSON.stringify(rules) ||
            saved.tradeAccount !== tradeAccount) return false;
        const nextTrades = saveDashboardTradeNote(trades, id, notes, dashboardPrincipal, getCurrentImportPrincipal(), account);
        if (!nextTrades) return false;
        const ledger = JSON.stringify({ ...saved, trades: nextTrades });
        if (!persistTradingLedger(key, ledger, () => current() && localStorage.getItem(key) === raw) ||
            !current() || localStorage.getItem(key) !== ledger) return false;
        assignedLedger.current = { key, trades: nextTrades, rules, tradeAccount };
        tradesRef.current = nextTrades;
        setTrades(nextTrades);
        announce("Trade note saved to this account on this browser.", "success");
        return true;
      });
    } catch { return false; } // Busy, unavailable or unreadable storage: keep the draft open.
  }

  function prepareImportCsv() {
    const principalAtStart = getCurrentImportPrincipal();
    if (!principalAtStart) return null;
    const selectionCurrent = historySelection.current.capture();
    const isCurrent = () => selectionCurrent() && isImportPrincipalCurrent(principalAtStart, getCurrentImportPrincipal());
    return {
      isCurrent,
      commit: (text: string, mode: ImportMode = "append") => {
        if (!isCurrent()) {
          announce("Import canceled because the active Cova account changed.", "warning");
          return null;
        }
        return importCsv(text, mode);
      },
      commitBroker: (text: string) => {
        if (!isCurrent()) return null;
        return importCsv(text, "merge", "broker");
      },
      scopeKey: principalAtStart.identity,
      commitHistory: (text: string, accountId: string, coverage: string) => {
        if (!isCurrent() || authSessionRef.current?.plan !== "pro") return null;
        const receipt = importCsv(text, "merge", "broker");
        if (receipt) {
          selectTradeAccount(`Tradovate:${accountId}`);
          setStatus(`${receipt.added} new, ${receipt.corrected} corrected, ${receipt.unchanged} unchanged. ${coverage}`);
        }
        return receipt;
      },
    };
  }

  async function replaceHistory(key:string,next:Trade[],nextRules:RiskRule[],account:string,publish:()=>void) {
    const grant=cleanupAccess(), owner=dashboardPrincipal?.identity;
    if(!owner || !grant)return false;
    const browserMode=()=>localStorage.getItem('cova-workspace-mode-v2:'+encodeURIComponent(owner))==='local';
    const saved=workspaceSync.enabled && workspaceSync.phase==='saved';
    const current=()=>grant.current() && workspaceSync.canEditNow() && (workspaceSync.enabled
      ? workspaceSync.owner===owner && (saved ? !browserMode() : workspaceSync.phase==='local' && browserMode())
      : authSession?.source!=='supabase' || browserMode() || !readWorkspaceCache(owner));
    try {
      await withCleanupLock(owner,async()=>{
        const recoveryKey=recoveryKeyFor(owner);
        if(!current() || hasPending(owner) || localStorage.getItem(recoveryKey)!==null)throw Error('Reload to review the previous change before replacing history.');
        const raw=localStorage.getItem(key), before:Trade[]=raw===null?tradesRef.current:JSON.parse(raw).trades;
        if(!Array.isArray(before))throw Error('Could not verify the current trade history.');
        const unchanged=()=>current() && localStorage.getItem(key)===raw;
        const p=saved?null:await stageReplacement(owner,grant.login,before,next,unchanged);
        const value=JSON.stringify({trades:next,rules:nextRules,tradeAccount:account,...(p && {cleanupCommit:p.id})});
        let change: ReturnType<typeof replacementJournalChange> = null, undo: string | null = null;
        try {
          change=replacementJournalChange(owner,before,next);
          // Reuse account removal's verified undo record and reload recovery.
          // Never expose a replacement ledger with an old ID-only link.
          if(change){
            // Recovery runs in entry order: restore the ledger before its link.
            const record=JSON.stringify({owner,entries:[{key,before:raw,after:value},change]});
            if(!unchanged() || localStorage.getItem(change.key)!==change.before)throw Error();
            localStorage.setItem(recoveryKey,record);
            undo=record;
            if(localStorage.getItem(recoveryKey)!==record || !unchanged() || localStorage.getItem(change.key)!==change.before)throw Error();
            localStorage.setItem(change.key,change.after);
          }
          const journalReady=()=>!change || (localStorage.getItem(change.key)===change.after && localStorage.getItem(recoveryKey)===undo);
          if(!persistTradingLedger(key,value,()=>unchanged() && journalReady()) || localStorage.getItem(key)!==value || !journalReady())throw Error();
          if(change){
            localStorage.removeItem(recoveryKey);
            if(localStorage.getItem(recoveryKey)!==null)throw Error();
          }
        } catch {
          if(undo && change && localStorage.getItem(recoveryKey)===undo){
            // A denied key can stay unwritable. Don't rewrite it to roll back a
            // write that never happened; only restore our own detached link.
            if(unchanged()){
              if(localStorage.getItem(change.key)===change.after)localStorage.setItem(change.key,change.before);
              if(localStorage.getItem(change.key)===change.before)localStorage.removeItem(recoveryKey);
            } else recoverAccountRemoval(owner);
          }
          if(p && localStorage.getItem(recoveryKey)===null)forgetCleanup(p);
          throw Error('Trade history was not saved. Existing history is unchanged.');
        }
        if(p)advanceCleanup(p,'committed');
        publish();
        if(undo)window.dispatchEvent(new Event(WORKSPACE_LOCAL_EVENT));
        if(p)await finishCleanup(p,current);
      });
      if(!grant.current())return false;
      setCleanupWarning(null);return true;
    } catch(err){
      if(grant.current()){
        const message=err instanceof Error?err.message:'Trade history was not saved.';
        setStatus(message);announce(message,'warning');if(hasPending(owner))setCleanupWarning({owner,message});
      }
      return false;
    }
  }
  type CsvReceipt={added:number;corrected:number;unchanged:number};
  function importCsv(text:string,mode?:'merge'|'append',origin?:'csv'|'broker'):CsvReceipt|null;
  function importCsv(text:string,mode?:ImportMode,origin?:'csv'|'broker'):CsvReceipt|null|Promise<CsvReceipt|null>;
  function importCsv(text: string, mode: ImportMode = "append", origin: "csv" | "broker" = "csv") {
    if (!isSignedIn) {
      openAuth("login");
      announce("Sign in before importing trades.", "warning");
      return null;
    }
    const imported = parseCsv(text);
    if (!imported.length) {
      setStatus("No valid trade rows found.");
      announce("No valid trade rows found.", "warning");
      return null;
    }
    const currentTrades = tradesRef.current;
    const existingCount = mode === "replace" ? 0 : currentTrades.length;
    const slots = Number.isFinite(entitlements.maxStoredTrades) ? Math.max(0, entitlements.maxStoredTrades - existingCount) : imported.length;
    const importLimit = Number.isFinite(entitlements.maxTradesPerImport) ? entitlements.maxTradesPerImport : imported.length;
    const allowedCount = Math.min(imported.length, slots, importLimit);

    if (allowedCount <= 0) {
      announce(`Free accounts hold ${entitlements.maxStoredTrades} trades. Upgrade to keep adding history.`, "warning");
      setStatus("Free trade limit reached.");
      return null;
    }

    const acceptedTrades = imported.slice(0, allowedCount);
    const mergeResult = mode === "merge" ? mergeTradeLedger(currentTrades, acceptedTrades) : null;
    const nextTrades = mode === "replace" ? acceptedTrades : mergeResult?.trades ?? [...currentTrades, ...acceptedTrades];
    const sources = [...new Set(acceptedTrades.map(tradeAccountKey))];
    const nextAccount = sources.length === 1 ? sources[0] : "all";
    // Commit the ledger before optional provenance or any in-memory success state.
    const key = ledgerKeyNow();
    if (!key || !workspaceSync.canEditNow()) return null;
    const publish=()=>{tradesRef.current=nextTrades;setTrades(nextTrades);};
    if(mode==='replace')return replaceHistory(key,nextTrades,rules,nextAccount,publish).then(ok=>ok?completeImport():null);
    if (!persistTradingLedger(key, JSON.stringify({ trades: nextTrades, rules, tradeAccount: nextAccount }), () => ledgerKeyNow() === key)) {
      setStatus("Import was not saved: browser storage is full or unavailable. Existing trade history is unchanged.");
      announce("Import could not be saved. Free browser storage and try again.", "warning");
      return null;
    }
    publish();return completeImport();
    function completeImport(){
    recordRecapIngestion(toImportPrincipalIdentity(authSessionRef.current), acceptedTrades, origin);
    selectTradeAccount(nextAccount);
    if (mode === "replace" && brokerStatus?.mode === "ephemeral") {
      clearBrokerStatus();
      setBrokerStatus(null);
    }

    const limited = acceptedTrades.length < imported.length;
    const receipt = mergeResult?.receipt ?? { added: acceptedTrades.length, corrected: 0, unchanged: 0 };
    const resultLabel = mode === "merge"
      ? `${receipt.added} new, ${receipt.corrected} corrected, ${receipt.unchanged} unchanged`
      : `${acceptedTrades.length} trade${acceptedTrades.length === 1 ? "" : "s"}${limited ? " for the free preview" : ""}`;
    setStatus(`${mode === "replace" ? "Replaced trade history with" : mode === "merge" ? "Synced" : "Imported"} ${resultLabel}.`);
    announce(limited ? `Free preview imported ${acceptedTrades.length}/${imported.length} rows.` : mode === "merge" ? `History sync: ${resultLabel}.` : `${mode === "replace" ? "Trade history replaced" : "Trades imported"}: ${acceptedTrades.length} row${acceptedTrades.length === 1 ? "" : "s"}.`, limited ? "warning" : "success");
    go("dashboard");
    return receipt;
    }
  }


  const fullCovee = section === 'ask-cova';
  const showCovee = askCovaEnabled && workspaceSync.hasWorkspace && coveeRoute('#' + section);
  const inlineSave = fullCovee && showCovee && workspaceSync.phase === 'saved' && !workspaceSync.error && !workspaceSync.issues.length;
  const coveeControls = <>
    <div data-account-switcher><TradeAccountSelect key={toImportPrincipalIdentity(authSession)} owner={toImportPrincipalIdentity(authSession)}
      accounts={accountMenuAccounts} value={tradeAccount} onChange={selectTradeAccount} /></div>
    <select aria-label="Review range" value={reviewRange.value} onChange={event => {
      const value = event.currentTarget.value;
      if (value === 'today' || value === 'week' || value === 'all') reviewRange.change(value);
    }}><option value="today">Latest session</option><option value="week">Last 7 days</option><option value="all">All trades</option></select>
  </>;
  const coveeWorkspace = coveeDock && {
    dock: coveeDock, fullHost: coveeHost, section, openFull: () => go('ask-cova'),
    controls: coveeControls,
    saved: inlineSave && <WorkspaceSyncPanel sync={workspaceSync} savedLabel="Trading data saved" />,
    editable: workspaceSync.allowEdit,
  };
  const covee = showCovee && authSession?.userId && coveeWorkspace && (
    <CoveeVisit key={JSON.stringify([authSession.userId, acceptedAskGeneration, tradeAccount])} full={fullCovee}>
      <AskCova ownerId={authSession.userId} colorRepository={accountCoveeColors} account={tradeAccount} accountLabel={accountDisplayName(tradeAccount, accountNames)}
        range={reviewRange.value} trades={analysis.trades} ready={workspaceSync.enabled && workspaceSync.phase === 'saved' && workspaceSync.allowEdit}
        authorityKey={workspaceSync.askCovaAuthorityKey} captureAuthority={captureAskScope}
        workspace={coveeWorkspace} interactionCurrent={askScopeCurrent} />
    </CoveeVisit>
  );

  return (
    <BillingProvider enabled={isBillingEnabled()} key={authSession?.userId || "signed-out"} ownerId={authSession?.source === "supabase" ? authSession.userId : undefined} onPlan={(owner, plan) => { if(authSessionRef.current?.userId === owner) setAuthSession(current => current?.userId === owner ? {...current, plan, subscriptionStatus:plan === "pro" ? "active" : "none"} : current); }}>
    <UserProfileProvider userId={isSignedIn && authSession?.source === "supabase" ? authSession.userId : undefined} email={authSession?.email}>
    <div className={`min-h-screen bg-black text-white ${isProtectedSection(section) ? "oa-dashboard-app" : ""}`}>
      <div className="pointer-events-none fixed inset-0 z-0 bg-[radial-gradient(circle_at_70%_20%,rgba(255,255,255,0.055),transparent_30%),linear-gradient(180deg,#000,rgba(1,9,6,0.94))]" />
      <div className="pointer-events-none fixed inset-0 z-0 bg-grid opacity-70" />

      <Navbar
        askCovaEnabled={askCovaEnabled}
        section={section}
        go={go}
        openAuth={openAuth}
        workspaceMenuHost={workspaceSync.hasWorkspace && workspaceSync.allowEdit ? mobileMenuHost : null}
        mobileOpen={mobileOpen}
        setMobileOpen={setMobileOpen}
        authSession={authSession}
        riskScore={visibleRiskScore}
        signOut={signOut}
        deleteAccount={deleteAccount}
      />
      <AuthSheet
        authIntentKey={AUTH_INTENT_KEY}
        mode={authMode === "pricing-pro" ? "signup" : authMode}
        pricingProSignup={authMode === "pricing-pro"}
        setMode={openAuth}
        close={() => { void closeAuthSheet(); }}
        onAuthenticated={completeAuth}
        onAuthAttemptAborted={abortProviderAuthAttempt}
        onAuthSessionIsCurrent={acceptPasswordResponse}
        onAuthAttemptStarted={startProviderAuthAttempt}
        onDeleteRestrictedAccount={deletePendingAccount}
        onDevPreview={signInAsDevPreview}
        onDisconnectProviders={disconnectPendingProviders}
        onInspectProviders={inspectPendingProviders}
        onSignOutRestricted={signOutRestricted}
        onPasswordRecovered={finishPasswordRecovery}
        onPolicyAccepted={acceptPendingPolicies}
        onUpdatePassword={updatePendingPassword}
        passwordRecovery={Boolean(passwordRecoverySession)}
        pendingPolicyConfirmation={Boolean(pendingSupabaseSession)}
      />
      <Toast toast={toast} />
      {deleteDecision && <AccountDeleteConfirmation demo={deleteDecision.demo} returnFocusTo={deleteDecision.opener}
        onCancel={() => deleteDecision.settle(false)} onConfirm={() => deleteDecision.settle(true)} />}
      <HomeScreenInstall owner={authSession?.source === 'supabase' ? authSession.userId : undefined} eligible={workspaceSync.enabled && workspaceSync.phase === 'saved' && workspaceSync.hasWorkspace && workspaceSync.allowEdit && section === 'dashboard' && !mobileOpen && !authMode && !passwordRecoverySession && !pendingSupabaseSession && !toast} />

      <main className="relative z-10">
        {isProtectedSection(section) ? (
          isSignedIn ? (
            <WorkspaceShell covee={covee} setCoveeDock={setCoveeDock} setMobileMenuHost={setMobileMenuHost} closeMobileMenu={() => setMobileOpen(false)} searchRef={workspaceSearchRef} searchSource={workspaceSearchSource} brokerLabel={brokerLabel} deleteAccount={deleteAccount} email={authSession?.email} go={go} riskScore={visibleRiskScore} section={section} signOut={signOut}>
              {!inlineSave && <WorkspaceSyncPanel sync={workspaceSync} CompactStatus={CompactStatus} />}
              {cleanupOwner && cleanupWarning?.owner===cleanupOwner && <p role="alert" className="workspace-sync-panel">{cleanupWarning.message} <button type="button" className="button quiet" onClick={()=>location.reload()}>Reload this page</button></p>}
              {cleanupOwner && (workspaceSync.error===earlierLogin || cleanupWarning?.owner===cleanupOwner && cleanupWarning.message===earlierLogin) &&
                <button type="button" className="button quiet" onClick={()=>void reviewUnfinishedCleanup()}>Review unfinished cleanup</button>}
              {cleanupOwner && workspaceSync.error===changedDeviceData && <button type="button" className="button quiet" onClick={()=>void keepChangedBrowserData()}>Keep changed browser data</button>}
              {workspaceSync.hasWorkspace && <div {...(!workspaceSync.allowEdit ? { inert: '' } as any : {})} aria-busy={!workspaceSync.allowEdit}>
              {section === "dashboard" && <Dashboard reviewRange={reviewRange} askCovaEnabled={askCovaEnabled} noteDraftOwner={dashboardPrincipal?.identity} key={`${authSession?.userId || authSession?.email}:${tradeAccount}`} analysis={analysis} rules={rules} go={go} accountControl={ <div data-account-switcher><TradeAccountSelect key={toImportPrincipalIdentity(authSession)} owner={toImportPrincipalIdentity(authSession)} accounts={accountMenuAccounts} value={tradeAccount} onChange={selectTradeAccount} /></div>} onSaveTradeNote={saveTradeNote} journalActions={journalActions} onConfirmManualNet={confirmManualNetRows} onAddManualTrade={addManualTrade} onDeleteManualTrade={deleteManualTrade} manualAccounts={[...new Set([...tradeAccounts,"local"])]} selectedAccount={tradeAccount} rithmicSyncAvailable={brokerStatus?.provider === "Rithmic" && brokerStatus.status === "imported"} />}
              <Suspense key={section} fallback={<p role="status">Opening workspace…</p>}>
              {section === "journal" && <JournalPage key={journalActions.draftKey} trades={analysis.trades} actions={journalActions} accountControl={<div data-account-switcher><TradeAccountSelect key={toImportPrincipalIdentity(authSession)} owner={toImportPrincipalIdentity(authSession)} accounts={accountMenuAccounts} value={tradeAccount} onChange={selectTradeAccount} /></div>} />}
              {section === "import" && <ImportDesk accountManager={<ManualAccountManager accounts={accountMenuAccounts} names={accountNames} onCreate={createManualAccount} onRename={renameManualAccount} onPrepareRemove={prepareRemoveAccount} onRemove={removeTradingAccount} onOpen={account => { selectTradeAccount(account); go("dashboard"); }} />} key={authSession?.userId || authSession?.email} owner={toImportPrincipalIdentity(authSession)} accounts={tradeAccounts} trades={trades} selectedAccount={tradeAccount} selectStopHistoryAccount={selectTradeAccount} entitlements={entitlements} importCsv={importCsv} prepareImportCsv={prepareImportCsv} openFirmOAuth={openFirmOAuth} status={status} reset={async () => {
                const key = ledgerKeyNow(); if (!key) return;
                if (workspaceSync.enabled) { announce("Keep sample trades separate from your saved account workspace.", "info"); return; }
                const demoTrades = entitlements.plan === "free" ? sampleTrades.slice(0, entitlements.maxStoredTrades) : sampleTrades;
                const complete=await replaceHistory(key,demoTrades,defaultRules,'local',()=>{
                  tradesRef.current=demoTrades;setTrades(demoTrades);selectTradeAccount('local');setRules(defaultRules);
                });
                if(!complete)return;
                clearBrokerStatus(); window.dispatchEvent(new CustomEvent("cova:broker-status"));
                setStatus("Demo trades restored."); announce("Demo trades restored.", "success");
              }} upgradeToPro={upgradeToPro} />}
              {section === "oauth" && <OAuthConnectPage firmId={oauthFirmId} onApprove={completeFirmOAuth} onCancel={cancelFirmOAuth} />}
              {section === "rules" && <RulesEngine analysis={analysis} entitlements={entitlements} rules={rules} setRules={next => { if (ledgerKeyNow() && workspaceSync.canEditNow()) setRules(next); }} go={go} upgradeToPro={upgradeToPro} accountControl={tradeAccounts.some(account => account !== "local") ? <div data-account-switcher><TradeAccountSelect key={toImportPrincipalIdentity(authSession)} owner={toImportPrincipalIdentity(authSession)} accounts={accountMenuAccounts} value={tradeAccount} onChange={selectTradeAccount} /></div> : undefined} />}
              {section === "coach" && <Coach analysis={analysis} entitlements={entitlements} go={go} upgradeToPro={upgradeToPro} accountControl={tradeAccounts.some(account => account !== "local") ? <div data-account-switcher><TradeAccountSelect key={toImportPrincipalIdentity(authSession)} owner={toImportPrincipalIdentity(authSession)} accounts={accountMenuAccounts} value={tradeAccount} onChange={selectTradeAccount} /></div> : undefined} />}
              </Suspense>
              {section === "ask-cova" && (askCovaEnabled && authSession?.userId ? (
                <section className="ask-cova-workspace" aria-label="Covee workspace" ref={setCoveeHost}>
                  <p className="covee-loading" role="status">Loading Covee…</p>
                </section>
              ) : (
                <section className="workspace-storage-required">
                  <div className="workspace-page-title"><h1>Workspace</h1><WorkspaceMenuButton /></div>
                  <p>This page is unavailable for this session.</p>
                  <button type="button" onClick={() => go("dashboard")}>Back to Risk Desk</button>
                </section>
              ))}
              </div>}
            </WorkspaceShell>
          ) : <AuthGate devPreviewEmail={DEV_PREVIEW_EMAIL} openAuth={openAuth} onDevPreview={signInAsDevPreview} />
        ) : (
          <AnimatePresence mode="wait">
          {section === "overview" && (
            <RouteFrame key="overview">
              <HomeLanding go={go}>
                            <Hero go={go} openAuth={openAuth} isSignedIn={isSignedIn} />
              <PlanStrip currentPlan={authSession?.plan ?? null} go={go} openAuth={openAuth} proCheckoutAvailable={proCheckoutAvailable} upgradeToPro={upgradeToPro} />
              <ProviderResources compact />
              <CtaFooter go={go} isSignedIn={isSignedIn} openAuth={openAuth} />
              </HomeLanding>
            </RouteFrame>
          )}
          {section === "features" && (
            <RouteFrame key="features" sky>
              <FeaturesPage go={go} openAuth={openAuth} isSignedIn={isSignedIn} />
            </RouteFrame>
          )}
          {section === "pricing" && (
            <RouteFrame key="pricing" sky>
              <PricingPage currentPlan={authSession?.plan ?? null} go={go} openAuth={openAuth} proCheckoutAvailable={proCheckoutAvailable} upgradeToPro={upgradeToPro} />
            </RouteFrame>
          )}
          {section === "resources" && (
            <RouteFrame key="resources" sky>
              <ResourcesPage go={go} openAuth={openAuth} />
              <ProviderResources />
            </RouteFrame>
          )}
          {section === "community" && (
            <RouteFrame key="community" sky>
              <CommunityPage go={go} />
            </RouteFrame>
          )}
          {section === "privacy" && (
            <RouteFrame key="privacy">
              <PrivacyPage go={go} />
            </RouteFrame>
          )}
          {section === "terms" && (
            <RouteFrame key="terms">
              <TermsPage go={go} />
            </RouteFrame>
          )}
          {section === "security" && (
            <RouteFrame key="security">
              <SecurityPage go={go} />
            </RouteFrame>
          )}
          {section === "disclosures" && (
            <RouteFrame key="disclosures">
              <RiskDisclosuresPage />
            </RouteFrame>
          )}
          </AnimatePresence>
        )}
        {!(isProtectedSection(section) && isSignedIn) && (section === "disclosures" ? <RiskDisclosureFooter /> : <SiteFooter go={go} />)}
      </main>
    </div>
    </UserProfileProvider>
    </BillingProvider>
  );
}

type PolicyAcceptanceStatus = {
  accepted: boolean;
  privacyVersion: string;
  termsVersion: string;
};

async function fetchPolicyAcceptance(accessToken: string, method: "GET" | "POST"): Promise<PolicyAcceptanceStatus> {
  const response = await fetch("/api/auth/consent", {
    method,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(method === "POST" ? { "Content-Type": "application/json" } : {}),
    },
    body: method === "POST" ? JSON.stringify({ termsVersion: CURRENT_TERMS_VERSION, privacyVersion: CURRENT_PRIVACY_VERSION }) : undefined,
    credentials: "include",
  });
  const payload = await response.json().catch(() => ({})) as Partial<PolicyAcceptanceStatus> & { error?: string };
  if (!response.ok || typeof payload.accepted !== "boolean") {
    throw new Error(payload.error || "Cova could not verify policy acceptance.");
  }
  return {
    accepted: currentPolicyAcceptance(payload),
    privacyVersion: String(payload.privacyVersion || ""),
    termsVersion: String(payload.termsVersion || ""),
  };
}

async function settleWithin<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return Promise.race([
    promise,
    new Promise<T>((_resolve, reject) => {
      window.setTimeout(() => reject(new Error("Operation timed out.")), timeoutMs);
    }),
  ]);
}

function isBillingEnabled() {
  const env = ((import.meta as unknown as { env?: Record<string, string | undefined> }).env ?? {});
  return env.VITE_COVA_BILLING_ENABLED === "true";
}

function getProCheckoutUrl() {
  const env = ((import.meta as unknown as { env?: Record<string, string | undefined> }).env ?? {});
  return env.VITE_STRIPE_PRO_PAYMENT_LINK || env.VITE_STRIPE_CHECKOUT_URL || "";
}

function initialTradesForSession(savedTrades: Trade[] | undefined, source: AuthSession["source"]) {
  return savedTrades ?? (source === "local-preview" ? sampleTrades : []);
}

function loadAuthSession(): AuthSession | null {
  try {
    const parsed = JSON.parse(localStorage.getItem(sessionStorageKey(AUTH_SESSION_KEY)) ?? "null");
    if (typeof parsed?.email === "string" && typeof parsed?.signedInAt === "string") {
      const source = parsed.source === "supabase" ? "supabase" : parsed.source === "hosted" ? "hosted" : "local-preview";
      if (source !== "local-preview" || !isDemoPreviewEnabled()) {
        return null;
      }
      const userId = typeof parsed.userId === "string" ? parsed.userId : undefined;
      setActiveStorageIdentity(userId || parsed.email);
      return {
        email: parsed.email,
        mode: parsed.mode === "signup" ? "signup" : "login",
        plan: normalizePlan(parsed.plan),
        signedInAt: parsed.signedInAt,
        source,
        subscriptionStatus: parsed.subscriptionStatus === "active" || parsed.subscriptionStatus === "preview" ? parsed.subscriptionStatus : "none",
        userId,
        providerSessionId: typeof parsed.providerSessionId === "string" ? parsed.providerSessionId : undefined,
      };
    }
  } catch {
    return null;
  }
  return null;
}

function readOAuthFirmId(): PropFirmId | null {
  try {
    const saved = localStorage.getItem(sessionStorageKey(OAUTH_FIRM_KEY));
    return saved === "tradovate" ? "tradovate" : null;
  } catch {
    return null;
  }
}

function normalizePlan(value: unknown): PlanTier {
  return value === "pro" ? "pro" : "free";
}

function readAuthIntent(): { email?: string; mode?: AuthMode; returnSection?: Section } | null {
  try {
    const parsed = JSON.parse(sessionStorage.getItem(AUTH_INTENT_KEY) ?? "null");
    const savedAt = typeof parsed?.savedAt === "string" ? Date.parse(parsed.savedAt) : 0;
    if (savedAt && Date.now() - savedAt > 1000 * 60 * 30) {
      sessionStorage.removeItem(AUTH_INTENT_KEY);
      return null;
    }
    const returnTo = typeof parsed?.returnTo === "string" ? parsed.returnTo : "";
    const returnHash = returnTo.includes("#") ? returnTo.slice(returnTo.lastIndexOf("#") + 1) : "";
    const returnSection = sections.includes(returnHash as Section) ? returnHash as Section : undefined;
    return {
      email: typeof parsed?.email === "string" ? parsed.email : "",
      mode: parsed?.mode === "signup" ? "signup" : "login",
      returnSection,
    };
  } catch {
    return null;
  }
}

function ledgerAccessFor(session: AuthSession | null, installed: SupabaseSession | null) {
  if (!session) return null;
  const owner = toImportPrincipalIdentity(session);
  const login = installed ? getSessionOwner().loginOf(installed) : '';
  return captureOwnedStorageKey(STORAGE_KEY, owner, () => {
    const receipt = JSON.parse(localStorage.getItem(sessionStorageKey(AUTH_SESSION_KEY)) || 'null');
    if (receipt?.source !== session.source || toImportPrincipalIdentity(receipt) !== owner) return false;
    if (session.source !== 'supabase') return receipt.signedInAt === session.signedInAt;
    const coordinator = getSessionOwner(), current = coordinator.peek();
    return !!current && !requiresFreshSignIn() && current.user.id === owner && coordinator.loginOf(current) === login
      && receipt.providerSessionId === session.providerSessionId && hasCurrentLoginPolicy(login);
  });
}

function loadState(session: AuthSession | null, key: string | null): { trades: Trade[]; rules: RiskRule[]; tradeAccount?: string } | null {
  try {
    if (!key || !session) return null;
    if(!localStorage.getItem(cleanupKey(toImportPrincipalIdentity(session)))) recoverAccountRemoval(toImportPrincipalIdentity(session));
    const parsed = JSON.parse(localStorage.getItem(key) ?? "null");
    if (parsed?.trades && parsed?.rules) {
      return {
        trades: parsed.trades,
        rules: normalizeSavedRules(parsed.rules),
        tradeAccount: typeof parsed.tradeAccount === "string" ? parsed.tradeAccount : "all",
      };
    }
  } catch {
    return null;
  }
  return null;
}


function normalizeSavedRules(rules: RiskRule[]) {
  const legacyDefaultLimits = new Map([
    ["daily-loss", 1500],
    ["trade-loss", 650],
    ["size", 5],
    ["streak", 3],
    ["profit-factor", 1.25],
    ["average-r", 0.2],
  ]);
  const isLegacyDefault = rules.every((rule) => legacyDefaultLimits.get(rule.id) === rule.limit);
  if (isLegacyDefault) {
    return defaultRules;
  }
  const currentRules = new Map(defaultRules.map((rule) => [rule.id, rule]));
  return rules.map((rule) => {
    const current = currentRules.get(rule.id);
    return current ? { ...current, limit: rule.limit, enabled: rule.enabled } : rule;
  });
}
