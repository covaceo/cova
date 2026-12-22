import { createPortal } from "react-dom";
import { COVA_SCORE_NAME, covaScoreReading } from '../lib/covaScorePresentation';
import { LayoutGrid, ChartNoAxesColumn, WalletCards, Sparkles, Activity, BarChart3, BookOpen, ChevronDown, ChevronRight, Gauge, MessageCircle, ArrowLeft, ArrowRight, Menu, Search, X } from "lucide-react";
import { WorkspaceNavIcon } from "./WorkspaceNavIcon";

import { WorkspaceSearch, type WorkspaceSearchSource, type WorkspaceSearchHandle } from "./WorkspaceSearch";
import { GooeyNavSurface, gooeyTransition } from "./ui/GooeyNavSurface";
import { ProfileMenu } from "./UserProfile";
import { motion, useReducedMotion } from "motion/react";
import { createContext, useContext, useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { isWorkspaceNavActive, type Section } from "../lib/appRoutes";
import { SiteFooter } from "./PlanSections";

type WorkspaceNavItem = {
  icon: typeof BarChart3;
  id: Section;
  label: string;
};

const workspaceNavGroups = [
  {
    label: "Review",
    items: [
      { id: "dashboard", label: "Risk Desk", icon: BarChart3 },
      { id: "journal", label: "Journal", icon: BookOpen },
      { id: "ask-cova", label: "Covee", icon: MessageCircle },

    ],
  },
  {
    label: "Discipline",
    items: [
      { id: "coach", label: "Insights", icon: Activity },
      { id: "rules", label: "Limits", icon: Gauge },
    ],
  },
] satisfies { items: WorkspaceNavItem[]; label: string }[];

type WorkspaceShellProps = {
  setMobileMenuHost?: (host: HTMLSpanElement | null) => void;
  setCoveeDock?: (host: HTMLSpanElement | null) => void;
  covee?: ReactNode;
  closeMobileMenu?: () => void;
  brokerLabel: string;
  children: ReactNode;
  deleteAccount: () => void;
  email?: string;
  go: (section: Section) => void;
  riskScore: number | null;
  section: Section;
  signOut: () => void;
  searchSource?: WorkspaceSearchSource;
  searchRef?: RefObject<WorkspaceSearchHandle>;
};

const DeskStorageContext = createContext<{host:HTMLDivElement|null, register:(node:HTMLDivElement|null)=>void}|null>(null);
export function DeskStorageSlot(){
  const slot=useContext(DeskStorageContext);
  return <div className="qd-storage" ref={slot?.register} />;
}
export function CompactStatus({children}:{children:ReactNode}){
  const slot=useContext(DeskStorageContext);
  return slot?.host?createPortal(children,slot.host):children;
}
const WorkspaceMenuContext = createContext<ReactNode>(null);
export function WorkspaceMenuButton() { return useContext(WorkspaceMenuContext); }

export function WorkspaceShell({ setMobileMenuHost, setCoveeDock, covee, closeMobileMenu, brokerLabel, children, deleteAccount, email, go: navigate, riskScore, section, signOut, searchSource, searchRef }: WorkspaceShellProps) {
  const [statusSlot,setStatusSlot]=useState<HTMLDivElement|null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuDialog = useRef<HTMLDialogElement>(null);
  const menuTrigger = useRef<HTMLButtonElement>(null);
  const compactNavigation = true;
  const go = (target: Section) => { setMenuOpen(false); closeMobileMenu?.(); navigate(target); };
  useEffect(() => {
    if (!menuOpen || !compactNavigation) return;
    const dialog = menuDialog.current;
    if (!dialog) return;
    const overflow = document.body.style.overflow;
    dialog.inert = false;
    dialog.showModal(); document.body.style.overflow = 'hidden';
    const media = window.matchMedia('(max-width: 850px)');
    const resize = () => { if (media.matches && !dialog.querySelector('dialog:modal')) setMenuOpen(false); };
    media.addEventListener('change', resize);
    return () => {
      // The native close releases modality immediately; the CSS exit is paint-only.
      dialog.inert = true;
      dialog.close(); document.body.style.overflow = overflow;
      media.removeEventListener('change', resize);
      const target = menuTrigger.current?.checkVisibility() ? menuTrigger.current : document.querySelector<HTMLButtonElement>('.operator-mobile-menu-toggle');
      if (target?.checkVisibility() && !document.querySelector('dialog[open]')) target.focus({ preventScroll: true });
    };
  }, [menuOpen, compactNavigation]);
  useEffect(() => { if (!compactNavigation) setMenuOpen(false); }, [compactNavigation]);
  const reducedMotion = useReducedMotion();
  const [collapsed, setCollapsed] = useState(() => {
    try { return window.localStorage.getItem("cova-workspace-sidebar-collapsed-v1") === "true"; }
    catch { return false; }
  });
  useEffect(() => {
    try { window.localStorage.setItem("cova-workspace-sidebar-collapsed-v1", String(collapsed)); }
    catch { /* The rail still works when browser storage is unavailable. */ }
  }, [collapsed]);
  const fallbackSearchRef = useRef<WorkspaceSearchHandle>(null);
  const searchController = searchRef || fallbackSearchRef;
  const closeMenus = () => { setMenuOpen(false); closeMobileMenu?.(); };
  const searchButton = (desktop: boolean) => <button type="button" className={`workspace-search-trigger ${desktop ? 'workspace-search-trigger-desktop' : 'workspace-search-trigger-drawer'}`} data-workspace-find={desktop ? 'header' : 'inline'} aria-label="Search workspace" title="Search workspace (Ctrl/⌘ + K)" aria-keyshortcuts="Control+K Meta+K" aria-haspopup="listbox" aria-expanded={false}
    onClick={event => searchController.current?.open('first', event.currentTarget)} onKeyDown={event => { if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {event.preventDefault();searchController.current?.open(event.key === 'ArrowUp' ? 'last' : 'first', event.currentTarget);} }}>
      <Search aria-hidden="true" />{!desktop && <><span>Search workspace</span><ChevronDown aria-hidden="true" className="workspace-search-chevron" /></>}
    </button>;
  const [focusSource, setFocusSource] = useState<"pointer" | "keyboard">("keyboard");
  useEffect(() => {
    // Listen outside the shell too, so the first Tab into the workspace is visible.
    const keyboard = (event: KeyboardEvent) => {
      if (["Tab", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) setFocusSource("keyboard");
    };
    document.addEventListener("keydown", keyboard, true);
    return () => document.removeEventListener("keydown", keyboard, true);
  }, []);

  const primary = [
    ['dashboard','Risk Desk', LayoutGrid],['journal','Journal',BookOpen],['coach','Insights',ChartNoAxesColumn],['rules','Limits',Gauge],['import','Accounts',WalletCards]
  ] as const;
  const scoreReading = covaScoreReading(riskScore);

  const navigation = <aside className="workspace-sidebar workspace-sidebar-motion" id="cova-workspace-sidebar" aria-label="Cova workspace navigation">
        <div className="workspace-sidebar-brand">
          <button className="workspace-brand-button" onClick={() => go("overview")} type="button" aria-label="Go to Cova home">
            <img className="workspace-brand-wordmark" src="/media/wordmark-options/cova-wordmark-option-3-sleek-cropped.png" alt="Cova" />
            <img className="workspace-brand-mark" src="/cm-folio.svg" alt="" aria-hidden="true" />
          </button>
        </div>
        <button className="workspace-sidebar-toggle" hidden={compactNavigation} type="button" aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"} aria-expanded={!collapsed} aria-controls="cova-workspace-sidebar" title={collapsed ? "Expand sidebar" : "Collapse sidebar"} onClick={() => setCollapsed(value => !value)}>
          {collapsed ? <ArrowRight aria-hidden="true" /> : <ArrowLeft aria-hidden="true" />}
        </button>
        {searchButton(false)}<div data-workspace-finder-slot="" />

        <button className="astra-rail-account" aria-label="Accounts" title={`Accounts: ${brokerLabel}`} aria-current={isWorkspaceNavActive(section, "import") ? "page" : undefined} onClick={() => go("import")} type="button"><WorkspaceNavIcon section="import" /><span className="astra-rail-account-copy"><strong>Accounts</strong><small>{brokerLabel}</small></span><ChevronRight aria-hidden="true" /></button>

        <nav className="workspace-sidebar-nav">
          <GooeyNavSurface active={section === "oauth" ? "import" : section} className="cova-gooey-sidebar">
          {workspaceNavGroups.map((group) => (
            <div className="workspace-sidebar-group" key={group.label}>
              <p className="workspace-sidebar-group-label">{(group.label === "Review" ? "Workspace" : group.label)}</p>
              <div className="workspace-sidebar-group-links">
                {group.items.filter(item => item.id !== "ask-cova" || searchSource?.askCovaEnabled).map((item) => {
                  // Route identity is unchanged by the new presentation.
                  const active = isWorkspaceNavActive(section, item.id);
                  return (
                    <button
                      className={`workspace-sidebar-link ${active ? "workspace-sidebar-link-active" : ""}`}
                      key={item.id}
                      data-gooey-key={item.id}
                      onClick={() => go(item.id)}
                      type="button"
                      aria-label={item.label}
                      title={item.label}
                      aria-current={active ? "page" : undefined}
                    >
                      <span className="workspace-sidebar-icon"><WorkspaceNavIcon section={item.id} /></span>
                      <span className="workspace-sidebar-copy">{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
          </GooeyNavSurface>
        </nav>


        <div className="workspace-risk-status" aria-label={scoreReading.label}>
          <span className="workspace-risk-status-copy"><Activity aria-hidden="true" className="h-4 w-4" /><span>{COVA_SCORE_NAME}</span></span>
          <strong>{scoreReading.value}</strong>
        </div>

        <div className="workspace-account-menu">
          <ProfileMenu email={email} signOut={signOut} deleteAccount={deleteAccount} manageAccounts={() => go("import")} />

        </div>
      </aside>;
  return (
    <motion.div className="workspace-shell operator-workspace oa-dashboard-shell cm-workspace" data-sidebar-state={compactNavigation ? 'expanded' : collapsed ? "collapsed" : "expanded"} data-compact-navigation={compactNavigation || undefined} initial={false} animate={{ "--sidebar-progress": compactNavigation ? 1 : collapsed ? 0 : 1 }} transition={reducedMotion ? { duration: 0 } : gooeyTransition} data-workspace-section={section} data-focus-source={focusSource} onPointerDownCapture={() => setFocusSource("pointer")}>
      {compactNavigation ? <dialog ref={menuDialog} className="workspace-menu-dialog" aria-label="Workspace menu" id="cova-workspace-menu" onKeyDownCapture={event => { if(event.key === 'Escape' && !event.currentTarget.querySelector('dialog:modal') && event.currentTarget.querySelector('.cova-profile-popup:not([hidden])')) event.preventDefault(); }} onCancel={event => { if (event.target === event.currentTarget) { event.preventDefault(); setMenuOpen(false); } }} onClick={event => { if (event.target === event.currentTarget) { const r = event.currentTarget.getBoundingClientRect(); if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) setMenuOpen(false); } }}>
        <button className="workspace-menu-close" type="button" aria-label="Close workspace menu" onClick={() => setMenuOpen(false)}><X aria-hidden="true" /></button>
        {navigation}
      </dialog> : navigation}
      <header className="cm-top"><div className="cm-inner">
        <div className="cm-brand-block">
          <span className="workspace-mobile-menu-host" ref={setMobileMenuHost} />
          <span data-covee-dock ref={setCoveeDock}><span className="cm-mark" aria-hidden="true"/></span>
          <button ref={menuTrigger} type="button" className="workspace-menu-trigger cm-brand" title="Open workspace menu" aria-label="Open workspace menu" aria-haspopup="dialog" aria-controls="cova-workspace-menu" aria-expanded={menuOpen} onClick={() => { if (!document.querySelector('dialog:modal')) setMenuOpen(true); }}>
            <img alt="Cova" src="/cm-wordmark.png"/><ChevronDown aria-hidden="true"/>
          </button>
          <button className="cm-mobile-home" type="button" aria-label="Cova Risk Desk" onClick={()=>go('dashboard')}><img alt="Cova" src="/cm-wordmark.png"/></button>
        </div>
        <nav aria-label="Workspace pages">{primary.map(([id,label,Icon])=>{
          const selected=isWorkspaceNavActive(section,id)||(id==='import'&&section==='stop-history');
          return <button type="button" key={id} aria-current={selected?'page':undefined} onClick={()=>go(id)}><Icon aria-hidden="true" />{label}{selected&&<motion.i aria-hidden="true" layoutId="cm-route" transition={reducedMotion?{duration:0}:{duration:.24,ease:[.22,.76,.16,1]}}/>}</button>;
        })}</nav>
        <div className="cm-utilities">
          {searchSource?.askCovaEnabled && <button type="button" className="cm-ask" onClick={()=>go('ask-cova')} aria-current={section==='ask-cova'?'page':undefined}><Sparkles aria-hidden="true"/>Covee</button>}
          <i className="cm-line" aria-hidden="true" />{searchSource&&searchButton(true)}
          <div className="cm-person"><ProfileMenu key={section} top email={email} signOut={signOut} deleteAccount={deleteAccount} manageAccounts={()=>go('import')} /></div>
        </div>
      </div></header>
      <WorkspaceSearch ref={searchController} source={searchSource} section={section} go={go} closeMenus={closeMenus} />
      {/* Keep the chat mounted when the page below is replaced. */}
      {covee}
      <motion.div
        className="workspace-content"
        key={section}
        initial={reducedMotion ? false : { opacity: .35, y: 5 }}
        animate={{ y: 0,opacity:1 }}
        transition={{ duration: reducedMotion ? 0 : 0.19, ease: [.22,.7,.19,1] }}
      >
        <WorkspaceMenuContext.Provider value={null}>
        {section === "dashboard" ? <DeskStorageContext.Provider value={{host:statusSlot,register:setStatusSlot}}>{children}</DeskStorageContext.Provider> : (
          <div className="astra-workspace-page" data-astra-route={section}>

            {children}
          </div>
        )}
        </WorkspaceMenuContext.Provider>
        <SiteFooter go={go} />
      </motion.div>
    </motion.div>
  );
}
