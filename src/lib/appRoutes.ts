import { useEffect, useLayoutEffect, useRef, useState } from "react";

export const sections = ["overview", "features", "covee", "pricing", "resources", "community", "privacy", "terms", "security", "disclosures", "dashboard", "journal", "import", "oauth", "rules", "coach", "ask-cova", "stop-history"] as const;
const protectedSections = ["dashboard", "journal", "import", "oauth", "rules", "coach", "ask-cova", "stop-history"] as const satisfies readonly Section[];
export type Section = (typeof sections)[number];
export function isWorkspaceNavActive(section: Section, itemId: Section) {
  return section === itemId || (section === "oauth" && itemId === "import");
}
export function isProtectedSection(section: Section) {
  return protectedSections.includes(section as (typeof protectedSections)[number]);
}

type HashSection = {
  section: Section;
  documentAnchor: string | null;
};

// Legacy private bookmark versus the original public, self-contained share link.
// Never decode, store, display or forward a visitor's old shared-card payload.
export function retiredPassportDestination(hash: string): Section | null {
  if (hash === '#passport') return 'ask-cova';
  return hash.startsWith('#passport=') ? 'overview' : null;
}

function readHashSection(): HashSection {
  const retired = retiredPassportDestination(window.location.hash);
  if (retired) return { section: retired, documentAnchor: null };
  const raw = window.location.hash.replace("#", "");
  if (sections.includes(raw as Section)) {
    return { section: raw as Section, documentAnchor: null };
  }
  if (raw === "plans" || raw === "guide") {
    return {section:raw === "plans" ? "pricing" : "resources",documentAnchor:null};
  }
  if (/^(reviews|example|chapters|review-(journal|limits|insights))$/.test(raw)) {
    return {section:"overview",documentAnchor:raw.startsWith("review-") ? "chapters" : raw};
  }
  const legalAnchor = raw.match(/^legal-(privacy|terms|security|disclosures)-\d+$/);
  if (legalAnchor) {
    return { section: legalAnchor[1] as Section, documentAnchor: raw };
  }
  return { section: "overview", documentAnchor: null };
}

const positionKey = "__covaRoutePosition";
type HistoryPosition = { chain: "browser" | number; index: number };

export function historyPosition(): HistoryPosition | null {
  const index = (window as Window & { navigation?: { currentEntry?: { index: number } } }).navigation?.currentEntry?.index;
  if (index != null && index >= 0) return { chain: "browser", index };
  const marker = window.history.state?.[positionKey];
  return Number.isFinite(marker?.chain) && Number.isSafeInteger(marker.index) && marker.index >= 0 ? marker : null;
}

function pushSection(next: Section) {
  const current = historyPosition();
  let nextState = null;
  if (current?.chain !== "browser") {
    // Only compare offsets within a contiguous run of router pushes. An unmarked
    // entry (for example a direct hash change) starts a new run, not a guessed offset.
    const position = current ?? { chain: Math.random(), index: 0 };
    const state = window.history.state;
    if (!current && (state == null || Object.getPrototypeOf(state) === Object.prototype)) {
      window.history.replaceState({ ...state, [positionKey]: position }, "");
    }
    nextState = { [positionKey]: { chain: position.chain, index: position.index + 1 } };
  }
  window.history.pushState(nextState, "", `#${next}`);
}

export function useHashSection(): [Section, (section: Section) => void] {
  const [section, setSectionState] = useState<Section>(() => readHashSection().section);
  // A daily draft and a trade dialog can coexist. Restore at most once per
  // traversal, even when the browser sends both popstate and hashchange.
  useLayoutEffect(() => {
    if (section !== 'dashboard' && section !== 'journal') return;
    const start = location.hash;
    let state = history.state, original = historyPosition();
    let restoring = false, leaving = false;
    const onNavigate = (event: Event) => {
      if (location.hash === start) {
        state = history.state;
        original = historyPosition();
        restoring = false;
        leaving = false;
        return;
      }
      if (leaving) return;
      if (restoring) { event.preventDefault(); return; }
      if (window.dispatchEvent(new Event('cova:before-history-leave', {cancelable:true}))) {
        leaving = true;
        return;
      }
      event.preventDefault();
      const current = historyPosition();
      if (original && current && current.chain === original.chain && current.index !== original.index) {
        restoring = true;
        history.go(original.index - current.index);
      } else {
        history.pushState(state, '', start);
      }
    };
    window.addEventListener('cova:history-navigation', onNavigate);
    return () => window.removeEventListener('cova:history-navigation', onNavigate);
  }, [section]);
  const scrollFrame = useRef<number | null>(null);
  const scheduleScroll = (action: () => void) => {
    if (scrollFrame.current !== null) window.cancelAnimationFrame(scrollFrame.current);
    scrollFrame.current = window.requestAnimationFrame(() => {
      scrollFrame.current = null;
      action();
    });
  };
  // Runs after the destination commit; no smooth transit over the outgoing page.
  const scrollToTop = () => scheduleScroll(() => window.scrollTo({ top: 0, behavior: "instant" }));
  const scrollToDocumentAnchor = (documentAnchor: string) => scheduleScroll(() => {
    document.getElementById(documentAnchor)?.scrollIntoView({ block: "start", behavior: "instant" });
  });

  useEffect(() => {
    const replaceRetiredHash = () => {
      const retired = retiredPassportDestination(window.location.hash);
      if (retired) window.history.replaceState(window.history.state, "", `#${retired}`);
    };
    const syncHash = () => {
      replaceRetiredHash();
      const next = readHashSection();
      setSectionState(next.section);
      if (next.documentAnchor) {
        scrollToDocumentAnchor(next.documentAnchor);
      } else {
        scrollToTop();
      }
    };
    replaceRetiredHash();
    const initial = readHashSection();
    if (initial.documentAnchor) {
      scrollToDocumentAnchor(initial.documentAnchor);
    }
    window.addEventListener("hashchange", syncHash);
    window.addEventListener("popstate", syncHash);
    return () => {
      window.removeEventListener("hashchange", syncHash);
      window.removeEventListener("popstate", syncHash);
      if (scrollFrame.current !== null) window.cancelAnimationFrame(scrollFrame.current);
    };
  }, []);

  const setSection = (next: Section) => {
    const current = readHashSection();
    if (current.section === next && !current.documentAnchor) {
      scrollToTop();
      return;
    }
    pushSection(next);
    setSectionState(next);
    scrollToTop();
  };
  return [section, setSection];
}