import './styles/askCovaWorkspace.css';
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
  COVA_SUPABASE_STORAGE_KEY,
  consumeSupabasePasswordRecoveryCallback,
  consumeSupabasePasswordRecoveryEvent,
  getSupabaseAuthSessionId,
  readLegacyLoginState,
  getSupabaseClient,
  getSupabaseUserPlan,
  hasMismatchedSupabasePasswordRecoveryCallback,
  hasSupabasePasswordRecoveryCallbackMarker,
  isSupabaseAuthCallback,
  lockSupabaseLocally,
  signOutSupabase,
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

import { LimitsEditor as RulesEngine } from "./components/LimitsEditor";
import { InsightsView as Coach } from "./components/InsightsView";
import { Dashboard } from "./components/DashboardView";
import { ImportDesk } from "./components/ImportDesk";
import { Navbar } from "./components/Navbar";
import { OAuthConnectPage } from "./components/OAuthConnectPage";
import { Toast } from "./components/Toast";
import { WorkspaceShell, WorkspaceMenuButton } from "./components/WorkspaceShell";
import type { WorkspaceSearchHandle } from "./components/WorkspaceSearch";
import { BillingProvider, openBilling } from "./components/Billing";
import { UserProfileProvider } from "./components/UserProfile";
import { HomeScreenInstall } from "./components/HomeScreenInstall";
import { getHostedLogoutUrl, isDemoPreviewEnabled } from "./lib/authEnvironment";
import { CURRENT_PRIVACY_VERSION, CURRENT_TERMS_VERSION } from "./lib/legal";
import { isImportPrincipalCurrent, toImportPrincipalIdentity, type ImportPrincipal } from "./lib/importGuard";
import { saveDashboardTradeNote } from "./lib/dashboardTradeNotes";
import { persistManualNetConfirmation } from "./lib/manualNetConfirmation";
import { appendManualTrade, confirmManualNet, removeManualTrade, type ManualTradeDraft } from "./lib/manualTrades";
import { ManualTradeAuth } from "./lib/manualTradeAuth";
import { readDailyJournal, readDailyJournalEntry, saveDailyJournal, canAttachJournalTrade } from "./lib/dailyJournal";
import { listDailyJournalEntries } from "./lib/journalNavigation";
import { BROKER_STATUS_KEY, brokerMessageForStatus, clearBrokerStatus, readBrokerStatus, writeBrokerStatus, type BrokerStatus } from "./lib/brokerStatus";

import { buildFirmConnectUrl, canRedirectToFirmProvider, csvExportGuides, getFirmProviderHost, getPropFirm, type PropFirmId } from "./lib/propFirms";
import { isProtectedSection, sections, useHashSection, type Section } from "./lib/appRoutes";
import { clearActiveStorageIdentity, getActiveStorageIdentity, removeCurrentIdentityStorage, scopedStorageKey, setActiveStorageIdentity } from "./lib/storageScope";
import { getAccountSourceLabel } from "./lib/tradeSourceLabel";
import { filterTradeAccount, HistorySelectionEpoch, tradeAccountKey } from "./lib/tradovateHistory";

const AskCova = lazy(() => import("./components/AskCova").then(module => ({default: module.AskCova})));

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

export default function App() {
  const [readOnly, setReadOnly] = useState(() => window.location.hash === "#stop-history");
  useLayoutEffect(() => {
    // Run before normal hash listeners can render an intermediate workspace
    // section and mount account/persistence effects during this transition.
    const navigate = () => flushSync(() => setReadOnly(window.location.hash === "#stop-history"));
    window.addEventListener("hashchange", navigate, true);
    window.addEventListener("popstate", navigate, true);
    return () => { window.removeEventListener("hashchange", navigate, true); window.removeEventListener("popstate", navigate, true); };
  }, []);
  // Decide before the normal App mounts any importer or persistence effects.
  return readOnly ? <TradovateStopHistoryPage /> : <TradingApp />;
}

function TradingApp() {
  const [section, setSection] = useHashSection();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [mobileMenuHost, setMobileMenuHost] = useState<HTMLSpanElement | null>(null);
  const [authMode, setAuthMode] = useState<AuthMode | "pricing-pro" | null>(null);
  const [authSession, setAuthSession] = useState<AuthSession | null>(() => loadAuthSession());
  const authSessionRef = useRef(authSession);
  const workspaceSearchRef = useRef<WorkspaceSearchHandle>(null);
  const [oauthFirmId, setOauthFirmId] = useState<PropFirmId>(() => readOAuthFirmId() ?? "tradovate");
  const [toast, setToast] = useState<ToastState>(null);
  const [status, setStatus] = useState("Trade history ready.");
  const [brokerStatus, setBrokerStatus] = useState<BrokerStatus | null>(() => readBrokerStatus());
  const [trades, setTrades] = useState<Trade[]>(() => {
    const savedSession = loadAuthSession();
    return savedSession ? initialTradesForSession(loadState()?.trades, savedSession.source) : [];
  });
  const tradesRef = useRef(trades);
  const searchLedgerOwnerRef = useRef(toImportPrincipalIdentity(authSession));
  const [tradeAccount, setTradeAccount] = useState(() => loadState()?.tradeAccount || "all");
  const historySelection = useRef(new HistorySelectionEpoch());
  function selectTradeAccount(account: string) {
    if (!window.dispatchEvent(new Event('cova:before-account-change', { cancelable: true }))) return;
    historySelection.current.change();
    setTradeAccount(account);
    window.dispatchEvent(new Event("cova:history-selection"));
  }
  const [rules, setRules] = useState<RiskRule[]>(() => loadAuthSession() ? loadState()?.rules ?? defaultRules : defaultRules);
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
  const providerSessionsBlockedRef = useRef(false);
  const authCeremonyActiveRef = useRef(false);
  const providerAuthAttemptIdRef = useRef(0);
  const validatedAccessTokenRef = useRef("");
  const { enabled: askCovaEnabled, revoke: revokeAskCovaAccess } = useAskCovaAccess(
    (import.meta as ImportMeta & { env?: Record<string, string> }).env?.VITE_ASK_COVA_ENABLED === 'true',
    authSession?.source === 'supabase' ? authSession.userId : undefined,
    authGenerationRef.current,
    activeProviderUserIdRef.current === authSession?.userId ? providerSessionRef.current?.access_token : undefined,
    authority => !providerSessionsBlockedRef.current && !authCeremonyActiveRef.current
      && !pendingPolicyUserIdRef.current && !passwordRecoveryUserIdRef.current
      && activeProviderUserIdRef.current === authority.owner
      && authGenerationRef.current === authority.generation
      && providerSessionRef.current?.user.id === authority.owner
      && providerSessionRef.current?.access_token === authority.token,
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
    searchLedgerOwnerRef.current = toImportPrincipalIdentity(authSession);
    tradesRef.current = nextTrades;
    setTrades(nextTrades);
    setRules(nextRules);
  });

  const currentLedgerFields = useRef({ rules, tradeAccount });
  currentLedgerFields.current = { rules, tradeAccount };

  useEffect(() => {
    if (isSignedIn && workspaceSync.allowEdit) {
      if (!persistTradingLedger(scopedStorageKey(STORAGE_KEY), JSON.stringify({ trades, rules, tradeAccount }))) {
        setStatus("Browser storage is full or unavailable. Recent changes could not be saved. Export your trades before leaving.");
      }
    }
  }, [authSession?.email, authSession?.userId, isSignedIn, trades, rules, tradeAccount, workspaceSync.allowEdit]);

  useEffect(() => {
    const refreshBrokerStatus = () => setBrokerStatus(readBrokerStatus());
    window.addEventListener("cova:broker-status", refreshBrokerStatus);
    window.addEventListener("storage", refreshBrokerStatus);
    refreshBrokerStatus();
    return () => {
      window.removeEventListener("cova:broker-status", refreshBrokerStatus);
      window.removeEventListener("storage", refreshBrokerStatus);
    };
  }, []);

  useEffect(() => {
    const client = getSupabaseClient();
    if (!client) {
      return;
    }

    let mounted = true;
    // A hint is not an SDK auth event. Only this tab's bound login may be
    // dismissed; no shared receipt, pointer, ledger or SDK operation is ours.
    const reconcileRetirement = () => {
      const held = providerSessionRef.current;
      if (!mounted || !held?.user.id || !getSupabaseAuthSessionId(held.access_token)) return;
      const state = readLegacyLoginState(localStorage, held);
      if (state === 'empty' || state === 'different') flushSync(() => dismissWorkspace(false));
    };
    let hints: BroadcastChannel | undefined;
    try {
      hints = new BroadcastChannel('cova.legacy-retirement.v1');
      hints.onmessage = ({data}) => { if (data === 'check') reconcileRetirement(); };
    } catch { /* Native storage removal remains available. */ }
    const legacyRemoved = (event: StorageEvent) => {
      if (event.storageArea === localStorage && event.key === COVA_SUPABASE_STORAGE_KEY && event.newValue === null) reconcileRetirement();
    };
    const resume = () => { if (!document.hidden) reconcileRetirement(); };
    window.addEventListener('storage', legacyRemoved);
    window.addEventListener('pageshow', resume);
    document.addEventListener('visibilitychange', resume);
    // A delayed null SDK observation has no identity. Never remove shared
    // records on its authority or cancel a new password ceremony in progress.
    const observedEmpty = (announceChange: boolean) => {
      if (!mounted || (authCeremonyActiveRef.current && !providerSessionRef.current)) return;
      if (readLegacyLoginState(localStorage, providerSessionRef.current) === 'empty') dismissWorkspace(announceChange);
    };
    const initialAuthGeneration = authGenerationRef.current;
    client.auth.getSession().then(({ data }) => {
      const session = data.session;
      if (!mounted || initialAuthGeneration !== authGenerationRef.current || providerSessionsBlockedRef.current) {
        return;
      }
      if (!session?.user?.email) {
        observedEmpty(false);
        return;
      }
      if (
        passwordRecoveryUserIdRef.current === session.user.id
        && passwordRecoverySessionIdRef.current === getSupabaseAuthSessionId(session.access_token)
      ) {
        advanceAuthGeneration();
        providerSessionRef.current = session;
        validatedAccessTokenRef.current = "";
        setPasswordRecoverySession(session);
        return;
      }
      if (rejectMismatchedPasswordRecoverySession(session)) {
        return;
      }

      if (consumeSupabasePasswordRecoveryCallback(session.access_token)) {
        beginPasswordRecovery(session);
        return;
      }
      if (rejectUnprovenSupabaseSession(session)) {
        return;
      }
      startSupabaseValidation(session);
    }).catch(() => {
      if (!mounted || initialAuthGeneration !== authGenerationRef.current || providerSessionsBlockedRef.current) return;
      invalidateProviderSession();
      handleSupabaseAuthFailure();
    });

    const { data } = client.auth.onAuthStateChange((event, session) => {
      if (!session?.user?.email) {
        observedEmpty(event === "SIGNED_OUT");
        return;
      }
      if (providerSessionsBlockedRef.current) {
        return;
      }
      if (
        passwordRecoveryUserIdRef.current === session.user.id
        && passwordRecoverySessionIdRef.current === getSupabaseAuthSessionId(session.access_token)
      ) {
        advanceAuthGeneration();
        providerSessionRef.current = session;
        validatedAccessTokenRef.current = "";
        setPasswordRecoverySession(session);
        return;
      }
      if (rejectMismatchedPasswordRecoverySession(session)) {
        return;
      }

      if (consumeSupabasePasswordRecoveryEvent(event, session.access_token)) {
        beginPasswordRecovery(session);
        return;
      }
      const sameKnownUser = activeProviderUserIdRef.current === session.user.id || pendingPolicyUserIdRef.current === session.user.id;
      if ((event === "TOKEN_REFRESHED" || event === "USER_UPDATED" || event === "SIGNED_IN") && sameKnownUser) {
        adoptSupabaseSession(session);
        return;
      }
      if (rejectUnprovenSupabaseSession(session)) {
        return;
      }
      prepareSupabaseIdentity(session);
      window.setTimeout(() => {
        if (mounted) {
          startSupabaseValidation(session);
        }
      }, 0);
    });

    return () => {
      mounted = false;
      hints?.close();
      window.removeEventListener('storage', legacyRemoved);
      window.removeEventListener('pageshow', resume);
      document.removeEventListener('visibilitychange', resume);
      // Leaving the normal App for the read-only entry must revoke already
      // pending auth/import continuations before they can persist or redirect.
      authGenerationRef.current += 1;
      identitySwitchGenerationRef.current += 1;
      historySelection.current.change();
      providerSessionRef.current = null;
      data.subscription.unsubscribe();
    };
  }, []);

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

  function startProviderAuthAttempt() {
    invalidateProviderSession();
    providerSessionsBlockedRef.current = false;
    authCeremonyActiveRef.current = true;
    providerAuthAttemptIdRef.current += 1;
    return providerAuthAttemptIdRef.current;
  }

  function abortProviderAuthAttempt(attemptId: number) {
    if (attemptId !== providerAuthAttemptIdRef.current) return;
    providerAuthAttemptIdRef.current += 1;
    authCeremonyActiveRef.current = false;
    providerSessionsBlockedRef.current = true;
    invalidateProviderSession();
  }

  function isProviderAuthSessionCurrent(session: SupabaseSession, attemptId: number) {
    const accepted = providerSessionRef.current;
    return (
      attemptId === providerAuthAttemptIdRef.current &&
      !providerSessionsBlockedRef.current &&
      (authCeremonyActiveRef.current || accepted?.access_token === session.access_token)
    );
  }

  async function discardResolvedAuthSession(session: SupabaseSession) {
    const client = getSupabaseClient();
    if (!client) {
      lockSupabaseLocally();
      return;
    }

    let matchesLateSession = false;
    try {
      const { data } = await client.auth.getSession();
      if (data.session?.access_token !== session.access_token) return;
      matchesLateSession = true;
      authCeremonyActiveRef.current = false;
      providerSessionsBlockedRef.current = true;
      invalidateProviderSession();
      lockSupabaseLocally();
      await Promise.race([
        client.auth.signOut({ scope: "local" }),
        new Promise((resolve) => window.setTimeout(resolve, 3_000)),
      ]);
    } finally {
      if (matchesLateSession) lockSupabaseLocally();
    }
  }

  function completeAuth(email: string, mode: AuthMode, source: AuthSession["source"] = "local-preview", planOverride?: PlanTier, userId?: string) {
    const savedSession = loadAuthSession();
    const authIntent = readAuthIntent();
    const emailAddress = email.trim() || "preview@cova.local";
    const plan = planOverride ?? savedSession?.plan ?? "free";
    const session: AuthSession = {
      email: emailAddress,
      mode,
      plan,
      source,
      signedInAt: new Date().toISOString(),
      subscriptionStatus: plan === "pro" ? "active" : "none",
      userId,
      providerSessionId: source === "supabase" ? getSupabaseAuthSessionId(providerSessionRef.current?.access_token || "") || undefined : undefined,
    };
    setActiveStorageIdentity(userId || emailAddress);
    const saved = loadState();
    authCeremonyActiveRef.current = false;
    activeProviderUserIdRef.current = source === "supabase" ? userId || null : null;
    pendingPolicyUserIdRef.current = null;
    passwordRecoveryUserIdRef.current = null;
    passwordRecoverySessionIdRef.current = null;
    setAuthSession(session);
    setPendingSupabaseSession(null);
    setPasswordRecoverySession(null);
    setBrokerStatus(readBrokerStatus());
    localStorage.setItem(AUTH_SESSION_KEY, JSON.stringify(session));
    localStorage.removeItem(AUTH_INTENT_KEY);
    searchLedgerOwnerRef.current = toImportPrincipalIdentity(session);
    setTrades(initialTradesForSession(saved?.trades, source));
    setTradeAccount(saved?.tradeAccount || "all");
    setRules(saved?.rules ?? defaultRules);
    setStatus("Signed in. Account stats are unlocked.");
    setAuthMode(null);
    announce("Signed in. Account stats are unlocked.", "success");
    const returnSection = authIntent?.returnSection;
    if (returnSection && isProtectedSection(returnSection)) {
      setSection(returnSection);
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
      current?.user.id === session.user.id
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
    if (authCeremonyActiveRef.current) return true;
    if (isSupabaseAuthCallback(session.access_token)) return true;
    try {
      const saved = JSON.parse(localStorage.getItem(AUTH_SESSION_KEY) || "null") as Partial<AuthSession> | null;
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

  function clearOrdinarySupabaseAuthAuthority() {
    if (typeof localStorage === "undefined") return false;
    try {
      localStorage.removeItem(AUTH_SESSION_KEY);
      localStorage.removeItem(AUTH_INTENT_KEY);
      return localStorage.getItem(AUTH_SESSION_KEY) === null && localStorage.getItem(AUTH_INTENT_KEY) === null;
    } catch {
      return false;
    }
  }

  function rejectUnprovenSupabaseSession(session: SupabaseSession) {
    if (hasOrdinarySupabaseAuthAuthority(session)) return false;
    lockSupabaseLocally();
    lockWorkspace(false);
    window.history.replaceState(null, "", window.location.pathname);
    window.setTimeout(() => {
      void discardResolvedAuthSession(session).catch(() => lockSupabaseLocally());
    }, 0);
    return true;
  }

  function rejectMismatchedPasswordRecoverySession(session: SupabaseSession) {
    const callbackMismatch = hasMismatchedSupabasePasswordRecoveryCallback(session.access_token);
    const sessionId = getSupabaseAuthSessionId(session.access_token);
    const activeRecoveryMismatch = Boolean(
      passwordRecoveryUserIdRef.current
      && (
        passwordRecoveryUserIdRef.current !== session.user.id
        || !sessionId
        || passwordRecoverySessionIdRef.current !== sessionId
      )
    );
    if (!callbackMismatch && !activeRecoveryMismatch) {
      return false;
    }
    lockSupabaseLocally();
    lockWorkspace(false);
    window.history.replaceState(null, "", window.location.pathname);
    announce("This password reset session changed. Request a new reset link.", "warning");
    window.setTimeout(() => {
      void discardResolvedAuthSession(session).catch(() => lockSupabaseLocally());
    }, 0);
    return true;
  }

  function beginPasswordRecovery(session: SupabaseSession) {
    if (!clearOrdinarySupabaseAuthAuthority()) {
      lockSupabaseLocally();
      lockWorkspace(false);
      window.history.replaceState(null, "", window.location.pathname);
      announce("This password reset session could not be secured. Request a new reset link.", "warning");
      window.setTimeout(() => {
        void discardResolvedAuthSession(session).catch(() => lockSupabaseLocally());
      }, 0);
      return;
    }
    const recoverySessionId = getSupabaseAuthSessionId(session.access_token);
    if (!recoverySessionId) {
      lockSupabaseLocally();
      lockWorkspace(false);
      window.history.replaceState(null, "", window.location.pathname);
      announce("This password reset session could not be secured. Request a new reset link.", "warning");
      window.setTimeout(() => {
        void discardResolvedAuthSession(session).catch(() => lockSupabaseLocally());
      }, 0);
      return;
    }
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
      current.access_token === session.access_token
    );
  }

  async function updatePendingPassword(password: string) {
    const session = providerSessionRef.current;
    if (!session?.access_token || !session.user.email || passwordRecoveryUserIdRef.current !== session.user.id) {
      throw new Error("This password reset session expired. Request a new reset link.");
    }
    const generation = authGenerationRef.current;
    const identityGeneration = identitySwitchGenerationRef.current;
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
    const session = providerSessionRef.current || passwordRecoverySession;
    if (!session?.user?.email || passwordRecoveryUserIdRef.current !== session.user.id) {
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
      if (!consent.accepted) {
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
      completeAuth(user.email, authIntent?.mode ?? "login", "supabase", normalizePlan(getSupabaseUserPlan(user)), user.id);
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
    completeAuth(session.user.email, authIntent?.mode ?? "signup", "supabase", normalizePlan(getSupabaseUserPlan(session.user)), session.user.id);
  }

  async function closeAuthSheet() {
    if (pendingSupabaseSession || passwordRecoverySession || authCeremonyActiveRef.current || hasSupabasePasswordRecoveryCallbackMarker()) {
      passwordRecoveryUserIdRef.current = null;
      setPasswordRecoverySession(null);
      lockSupabaseLocally();
      lockWorkspace(false);
      const result = await signOutSupabase();
      if (result.error) {
        announce("Signed out on this device. Server session revocation could not be confirmed.", "warning");
      }
      return;
    }
    setAuthMode(null);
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

  // Compare session identity, not the timestamp at which another tab verified it.
  // A pending first sign-in may not have ordinary workspace storage yet.
  function deletionDeviceBinding(session: SupabaseSession, pending: boolean): string | null {
    try {
      const id = session.user.id, sid = getSupabaseAuthSessionId(session.access_token);
      if (!id || !sid) return null;
      const active = getActiveStorageIdentity();
      if ((active || !pending) && active !== encodeURIComponent(id.trim().toLowerCase())) return null;
      const raw = localStorage.getItem(AUTH_SESSION_KEY);
      if (raw !== null || !pending) {
        const saved = raw === null ? null : JSON.parse(raw) as AuthSession | null;
        if (saved?.source !== 'supabase' || saved.userId !== id || saved.providerSessionId !== sid) return null;
      }
      const provider = localStorage.getItem(COVA_SUPABASE_STORAGE_KEY);
      if (provider !== null) {
        const value = JSON.parse(provider);
        if (value?.user?.id !== id || typeof value.access_token !== 'string' || getSupabaseAuthSessionId(value.access_token) !== sid) return null;
      }
      return JSON.stringify([id, sid, active, raw !== null, provider !== null]);
    } catch { return null; }
  }

  async function deletePendingAccount() {
    const session = pendingSupabaseSession;
    if (!session?.access_token || !session.user.id) {
      throw new Error("The verified member session expired. Sign in again.");
    }
    const generation = authGenerationRef.current;
    const readDeviceBinding = () => deletionDeviceBinding(session, true);
    const deviceBinding = readDeviceBinding();
    if (deviceBinding === null) throw new Error('The browser account changed. Reload before trying again.');
    const current = () => deviceBinding !== null && readDeviceBinding() === deviceBinding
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
      if (!hasDeletionIdentityContinuity(session.user.id, deletionIdentityGeneration) || readDeviceBinding() !== deviceBinding) {
        announce("Account deleted. The browser identity changed, so its local data was left untouched.", "warning");
        return;
      }
      setActiveStorageIdentity(session.user.id);
      const deviceCleanupConfirmed = tryPurgeCurrentAccountDeviceData();
      lockSupabaseLocally();
      lockWorkspace(false);
      // The server deleted this identity. Do not start an unscoped SDK sign-out
      // whose delayed completion could clear a different tab's newer login.
      announce(deviceCleanupConfirmed ? "Your Cova account and connector records were deleted." : "Account deleted. Browser storage cleanup could not be fully confirmed.", deviceCleanupConfirmed ? "success" : "warning");
    });
  }

  function handleSupabaseAuthFailure() {
    hideWorkspaceForAuthCheck();
    announce("Account verification is temporarily unavailable. Reload to retry.", "warning");
  }

  function hideWorkspaceForAuthCheck() {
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

  function purgeCurrentAccountDeviceData() {
    removeCurrentIdentityStorage();
    localStorage.removeItem("cova-dashboard-focus-v1");
    localStorage.removeItem("cova-dashboard-range-v1");
  }

  function tryPurgeCurrentAccountDeviceData() {
    try {
      purgeCurrentAccountDeviceData();
      return true;
    } catch {
      return false;
    }
  }

  function lockWorkspace(announceChange = true) {
    dismissWorkspace(announceChange);
    try {
      localStorage.removeItem(AUTH_SESSION_KEY);
      localStorage.removeItem(AUTH_INTENT_KEY);
      localStorage.removeItem(OAUTH_FIRM_KEY);
      clearActiveStorageIdentity();
    } catch {
      // This tab is already locked if browser storage is unavailable.
    }
  }

  // View-only. Remote invalidation must never run the explicit local cleanup above.
  function dismissWorkspace(announceChange: boolean) {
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

  async function signOut() {
    const source = authSession?.source;
    const accessToken = providerSessionRef.current?.access_token || pendingSupabaseSession?.access_token || "";
    lockSupabaseLocally();
    lockWorkspace(true);

    let cleanupFailed = false;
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

    const signOutResult = await settleWithin(signOutSupabase(), 5_000).catch(() => ({ error: new Error("Sign-out timed out.") }));
    cleanupFailed ||= Boolean(signOutResult.error);
    const logoutUrl = getHostedLogoutUrl();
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
        const saved: AuthSession | null = JSON.parse(localStorage.getItem(AUTH_SESSION_KEY) || "null");
        const owner = toImportPrincipalIdentity(authSession);
        if (!owner || getActiveStorageIdentity() !== encodeURIComponent(owner.toLowerCase())
          || saved?.source !== authSession.source
          || toImportPrincipalIdentity(saved) !== owner) return false;
        if (demo) return !providerSessionRef.current && !localStorage.getItem(COVA_SUPABASE_STORAGE_KEY) && saved.signedInAt === authSession.signedInAt;
        return !!deletionSession && !providerSessionsBlockedRef.current && activeProviderUserIdRef.current === deletingUserId
          && isCurrentSupabaseTask(deletionSession, generation) && deviceBinding !== null && readDeviceBinding() === deviceBinding;
      } catch { return false; }
    };
    if (!current()) { warn('The browser account changed. Reload before trying again.'); return failure; }
    await withDeleteConfirmation(demo, current, async () => {
      if (authSession.source === "local-preview") {
        const deviceCleanupConfirmed = tryPurgeCurrentAccountDeviceData();
        lockWorkspace(false);
        announce(deviceCleanupConfirmed ? "Demo account data was removed from this device." : "Demo account closed. Browser storage cleanup could not be fully confirmed.", deviceCleanupConfirmed ? "success" : "warning");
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
        if (!hasDeletionIdentityContinuity(deletingUserId, deletionIdentityGeneration) || deviceBinding === null || readDeviceBinding() !== deviceBinding) {
          announce("Account deleted. The browser identity changed, so its local data was left untouched.", "warning");
          return;
        }
        setActiveStorageIdentity(deletingUserId);
        const deviceCleanupConfirmed = tryPurgeCurrentAccountDeviceData();
        lockSupabaseLocally();
        lockWorkspace(false);
        announce(deviceCleanupConfirmed ? "Your Cova account and connector records were deleted." : "Account deleted. Browser storage cleanup could not be fully confirmed.", deviceCleanupConfirmed ? "success" : "warning");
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
      localStorage.setItem(AUTH_SESSION_KEY, JSON.stringify(nextSession));
      announce("Pro preview unlocked locally.", "success");
      return;
    }

    announce("Pro checkout is not configured yet. Keep using the free preview for now.", "warning");
  }

  function openFirmOAuth(firmId: PropFirmId) {
    if (firmId === "topstepx") {
      localStorage.removeItem(OAUTH_FIRM_KEY);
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
    localStorage.setItem(OAUTH_FIRM_KEY, firm.id);
    setStatus(`Opening ${firm.name} read-only sign-in.`);
    announce(`Opening ${firm.name} read-only sign-in.`, "info");
    go("oauth");
  }

  function completeFirmOAuth(firmId: PropFirmId) {
    if (firmId === "topstepx") {
      localStorage.removeItem(OAUTH_FIRM_KEY);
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
    if (!workspaceSync.canEditNow()) return null;
    const session = authSessionRef.current;
    const identity = toImportPrincipalIdentity(session);
    if (!identity) return null;
    return {
      authGeneration: authGenerationRef.current,
      identity,
      identityGeneration: identitySwitchGenerationRef.current,
    };
  }

  const workspaceSearchSource = {
    askCovaEnabled,
    owner: searchLedgerOwnerRef.current,
    scopeKey: JSON.stringify(dashboardPrincipal),
    trades,
    names: accountNames,
    isCurrent: () => {
      if (!dashboardPrincipal || searchLedgerOwnerRef.current !== dashboardPrincipal.identity
        || !isImportPrincipalCurrent(dashboardPrincipal, getCurrentImportPrincipal())
        || providerSessionsBlockedRef.current || authCeremonyActiveRef.current
        || pendingPolicyUserIdRef.current || passwordRecoveryUserIdRef.current) return false;
      if (authSessionRef.current?.source !== 'supabase') return true;
      try {
        const saved = JSON.parse(localStorage.getItem(AUTH_SESSION_KEY) || 'null');
        return activeProviderUserIdRef.current === dashboardPrincipal.identity
          && providerSessionRef.current?.user.id === dashboardPrincipal.identity
          && !!validatedAccessTokenRef.current
          && validatedAccessTokenRef.current === providerSessionRef.current?.access_token
          && saved?.userId === dashboardPrincipal.identity
          && saved?.providerSessionId === getSupabaseAuthSessionId(providerSessionRef.current?.access_token || '');
      } catch { return false; }
    },
  };
  const dashboardSelectionCurrent = historySelection.current.capture();
  const askScopeCurrent = () => window.location.hash === '#ask-cova' && dashboardSelectionCurrent() && reviewRange.current();
  async function captureAskScope() {
    if (!askScopeCurrent()) return null;
    const savedCurrent = await workspaceSync.captureAskCovaAuthority();
    return savedCurrent && askScopeCurrent() ? () => askScopeCurrent() && savedCurrent() : null;
  }
  const manualTradePrincipal = manualTradeAuth.current.capture(dashboardPrincipal);
  const journalActions = {
    accountStorage: workspaceSync.enabled && workspaceSync.phase !== "local",
    draftKey: dashboardPrincipal ? JSON.stringify([dashboardPrincipal.identity, tradeAccount]) : undefined,
    read: (date: string) => dashboardPrincipal && dashboardSelectionCurrent() && isImportPrincipalCurrent(dashboardPrincipal,getCurrentImportPrincipal()) ? readDailyJournal(dashboardPrincipal.identity,tradeAccount,date) : "",
    readEntry: (date: string) => dashboardPrincipal && dashboardSelectionCurrent() && isImportPrincipalCurrent(dashboardPrincipal,getCurrentImportPrincipal()) ? readDailyJournalEntry(dashboardPrincipal.identity,tradeAccount,date) : {note:"",tradeId:null},
    list: () => dashboardPrincipal && dashboardSelectionCurrent() && isImportPrincipalCurrent(dashboardPrincipal,getCurrentImportPrincipal()) ? listDailyJournalEntries(dashboardPrincipal.identity,tradeAccount) : [],
    save: (date: string, note: string, tradeId?: string | null) => Boolean(dashboardPrincipal && dashboardSelectionCurrent() && isImportPrincipalCurrent(dashboardPrincipal,getCurrentImportPrincipal()) && canAttachJournalTrade(tradesRef.current,tradeAccount,tradeId) && saveDailyJournal(dashboardPrincipal.identity,tradeAccount,date,note,tradeId)),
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
    return preview ? { ...preview, principal: principal! } : null;
  }
  function removeTradingAccount(preview: AccountRemovalPreview) {
    const principal = getCurrentImportPrincipal();
    if (!isImportPrincipalCurrent(preview.principal || null, principal)) return "Your account changed or storage is busy. Reopen Accounts after saving finishes.";
    if (!window.dispatchEvent(new Event('cova:before-account-change', { cancelable: true }))) return "Keep or discard your open draft first.";
    const result = commitAccountRemoval(principal!.identity, preview, tradesRef.current, rules, tradeAccount);
    if (result.error) return result.error;
    historySelection.current.change();
    window.dispatchEvent(new Event('cova:history-selection'));
    tradesRef.current = result.trades; setTrades(result.trades); setTradeAccount(result.selection);
    announce("Account history removed from Cova.", "success");
    return null;
  }
  function addManualTrade(draft: ManualTradeDraft, account: string) {
    const result = appendManualTrade(tradesRef.current,draft,account,planEntitlements[authSessionRef.current?.plan ?? "free"].maxStoredTrades,manualTradePrincipal.current,getCurrentImportPrincipal(),dashboardSelectionCurrent(),tradeAccounts);
    if (result.error) return result.error;
    try { localStorage.setItem(scopedStorageKey(STORAGE_KEY),JSON.stringify({trades:result.trades,rules,tradeAccount:account})); }
    catch { return "Could not save on this browser. Free storage and try again."; }
    tradesRef.current=result.trades;setTrades(result.trades);selectTradeAccount(account);
    announce("Manual trade saved. Broker records are unchanged.","success");return null;
  }
  function confirmManualNetRows(expectedRows: readonly Trade[], account: string) {
    if (account !== tradeAccount) return "Account changed. Reopen the recap.";
    const result = confirmManualNet(tradesRef.current, expectedRows, account, dashboardPrincipal, getCurrentImportPrincipal(), dashboardSelectionCurrent());
    if (result.error) return result.error;
    const error = persistManualNetConfirmation(dashboardPrincipal?.identity || "", account, expectedRows, scopedStorageKey(STORAGE_KEY));
    if (error) return error;
    announce("Selected manual amounts confirmed as net. Amounts are unchanged.", "success");
    return null;
  }
  function deleteManualTrade(id: string) {
    const next=removeManualTrade(tradesRef.current,id,dashboardPrincipal,getCurrentImportPrincipal(),dashboardSelectionCurrent());
    if (!next) return false;
    try { localStorage.setItem(scopedStorageKey(STORAGE_KEY),JSON.stringify({trades:next,rules,tradeAccount})); } catch { return false; }
    tradesRef.current=next;setTrades(next);announce("Manual entry removed.","success");return true;
  }

  function saveTradeNote(id: string, notes: string) {
    const nextTrades = saveDashboardTradeNote(tradesRef.current, id, notes, dashboardPrincipal, getCurrentImportPrincipal());
    if (!nextTrades) return false;
    const key = scopedStorageKey(STORAGE_KEY);
    const ledger = JSON.stringify({ trades: nextTrades, ...currentLedgerFields.current });
    let persisted = false;
    try { persisted = persistTradingLedger(key, ledger) && localStorage.getItem(key) === ledger; } catch { /* Draft remains recoverable. */ }
    if (!persisted) {
      announce("Trade note not saved. Keep the draft and free browser storage.", "warning");
      return false;
    }
    tradesRef.current = nextTrades;
    setTrades(nextTrades);
    announce("Trade note saved to this account on this browser.", "success");
    return true;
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
    if (!persistTradingLedger(scopedStorageKey(STORAGE_KEY), JSON.stringify({ trades: nextTrades, rules, tradeAccount: nextAccount }))) {
      setStatus("Import was not saved: browser storage is full or unavailable. Existing trade history is unchanged.");
      announce("Import could not be saved. Free browser storage and try again.", "warning");
      return null;
    }
    tradesRef.current = nextTrades;
    setTrades(nextTrades);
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
        onAuthSessionIsCurrent={isProviderAuthSessionCurrent}
        onAuthAttemptStarted={startProviderAuthAttempt}
        onDeleteRestrictedAccount={deletePendingAccount}
        onDevPreview={signInAsDevPreview}
        onDiscardAuthSession={discardResolvedAuthSession}
        onDisconnectProviders={disconnectPendingProviders}
        onInspectProviders={inspectPendingProviders}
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
            <WorkspaceShell setMobileMenuHost={setMobileMenuHost} closeMobileMenu={() => setMobileOpen(false)} searchRef={workspaceSearchRef} searchSource={workspaceSearchSource} brokerLabel={brokerLabel} deleteAccount={deleteAccount} email={authSession?.email} go={go} riskScore={visibleRiskScore} section={section} signOut={signOut}>
              <WorkspaceSyncPanel sync={workspaceSync} />
              {workspaceSync.hasWorkspace && <div {...(!workspaceSync.allowEdit ? { inert: '' } as any : {})} aria-busy={!workspaceSync.allowEdit}>
              {section === "dashboard" && <Dashboard reviewRange={reviewRange} askCovaEnabled={askCovaEnabled} noteDraftOwner={dashboardPrincipal?.identity} key={`${authSession?.userId || authSession?.email}:${tradeAccount}`} analysis={analysis} rules={rules} go={go} accountControl={ <div data-account-switcher><TradeAccountSelect key={toImportPrincipalIdentity(authSession)} owner={toImportPrincipalIdentity(authSession)} accounts={accountMenuAccounts} value={tradeAccount} onChange={selectTradeAccount} /></div>} onSaveTradeNote={saveTradeNote} journalActions={journalActions} onConfirmManualNet={confirmManualNetRows} onAddManualTrade={addManualTrade} onDeleteManualTrade={deleteManualTrade} manualAccounts={[...new Set([...tradeAccounts,"local"])]} selectedAccount={tradeAccount} rithmicSyncAvailable={brokerStatus?.provider === "Rithmic" && brokerStatus.status === "imported"} />}
              {section === "import" && <ImportDesk accountManager={<ManualAccountManager accounts={accountMenuAccounts} names={accountNames} onCreate={createManualAccount} onRename={renameManualAccount} onPrepareRemove={prepareRemoveAccount} onRemove={removeTradingAccount} onOpen={account => { selectTradeAccount(account); go("dashboard"); }} />} key={authSession?.userId || authSession?.email} owner={toImportPrincipalIdentity(authSession)} accounts={tradeAccounts} trades={trades} selectedAccount={tradeAccount} selectStopHistoryAccount={selectTradeAccount} entitlements={entitlements} importCsv={importCsv} prepareImportCsv={prepareImportCsv} openFirmOAuth={openFirmOAuth} status={status} reset={() => { if (workspaceSync.enabled) { announce("Keep sample trades separate from your saved account workspace.", "info"); return; } const demoTrades = entitlements.plan === "free" ? sampleTrades.slice(0, entitlements.maxStoredTrades) : sampleTrades; tradesRef.current = demoTrades; setTrades(demoTrades); selectTradeAccount("local"); setRules(defaultRules); clearBrokerStatus(); window.dispatchEvent(new CustomEvent("cova:broker-status")); setStatus("Demo trades restored."); announce("Demo trades restored.", "success"); }} upgradeToPro={upgradeToPro} />}
              {section === "oauth" && <OAuthConnectPage firmId={oauthFirmId} onApprove={completeFirmOAuth} onCancel={cancelFirmOAuth} />}
              {section === "rules" && <RulesEngine analysis={analysis} entitlements={entitlements} rules={rules} setRules={setRules} go={go} upgradeToPro={upgradeToPro} accountControl={tradeAccounts.some(account => account !== "local") ? <div data-account-switcher><TradeAccountSelect key={toImportPrincipalIdentity(authSession)} owner={toImportPrincipalIdentity(authSession)} accounts={accountMenuAccounts} value={tradeAccount} onChange={selectTradeAccount} /></div> : undefined} />}
              {section === "coach" && <Coach analysis={analysis} entitlements={entitlements} go={go} upgradeToPro={upgradeToPro} accountControl={tradeAccounts.some(account => account !== "local") ? <div data-account-switcher><TradeAccountSelect key={toImportPrincipalIdentity(authSession)} owner={toImportPrincipalIdentity(authSession)} accounts={accountMenuAccounts} value={tradeAccount} onChange={selectTradeAccount} /></div> : undefined} />}
              {section === "ask-cova" && (askCovaEnabled && authSession?.userId ? (
                <section className="ask-cova-workspace" aria-label="Ask Cova workspace">
                  <header className="workspace-page-title ask-cova-workspace-header">
                    <WorkspaceMenuButton />
                    <div data-account-switcher><TradeAccountSelect key={toImportPrincipalIdentity(authSession)} owner={toImportPrincipalIdentity(authSession)} accounts={accountMenuAccounts} value={tradeAccount} onChange={selectTradeAccount} /></div>
                    <label className="ask-cova-range-label"><span className="sr-only">Review range</span><select aria-label="Review range" value={reviewRange.value} onChange={event => {
                      const value = event.currentTarget.value;
                      if (value === 'today' || value === 'week' || value === 'all') reviewRange.change(value);
                    }}><option value="today">Latest session</option><option value="week">Last 7 days</option><option value="all">All trades</option></select></label>
                  </header>
                  <Suspense fallback={<p role="status">Loading Ask Cova…</p>}>
                    <AskCova ownerId={authSession.userId} account={tradeAccount} accountLabel={accountDisplayName(tradeAccount, accountNames)}
                      range={reviewRange.value} trades={analysis.trades} ready={workspaceSync.enabled && workspaceSync.phase === 'saved' && workspaceSync.allowEdit}
                      authorityKey={workspaceSync.askCovaAuthorityKey} captureAuthority={captureAskScope}
                      interactionCurrent={askScopeCurrent} />
                  </Suspense>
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
    accepted: payload.accepted,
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
    const parsed = JSON.parse(localStorage.getItem(AUTH_SESSION_KEY) ?? "null");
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
    const saved = localStorage.getItem(OAUTH_FIRM_KEY);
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
    const parsed = JSON.parse(localStorage.getItem(AUTH_INTENT_KEY) ?? "null");
    const savedAt = typeof parsed?.savedAt === "string" ? Date.parse(parsed.savedAt) : 0;
    if (savedAt && Date.now() - savedAt > 1000 * 60 * 30) {
      localStorage.removeItem(AUTH_INTENT_KEY);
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

function loadState(): { trades: Trade[]; rules: RiskRule[]; tradeAccount?: string } | null {
  try {
    const owner = toImportPrincipalIdentity(loadAuthSession());
    if (owner) recoverAccountRemoval(owner);
    const parsed = JSON.parse(localStorage.getItem(scopedStorageKey(STORAGE_KEY)) ?? "null");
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
