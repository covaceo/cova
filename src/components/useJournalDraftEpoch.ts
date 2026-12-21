import { useLayoutEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import { JOURNAL_DRAFT_REMOVAL, journalDraftEpoch, UNKNOWN_DRAFT_EPOCH } from '../lib/journalDrafts';

const subscribe = (changed: () => void) => {
  window.addEventListener(JOURNAL_DRAFT_REMOVAL, changed);
  window.addEventListener('pageshow', changed);
  return () => {
    window.removeEventListener(JOURNAL_DRAFT_REMOVAL, changed);
    window.removeEventListener('pageshow', changed);
  };
};
// Key the editor state by its committed incarnation; ordinary account switches do not rotate it.
export function useJournalDraftEpoch(scope?: string) {
  const snapshot = useMemo(() => {
    let last = UNKNOWN_DRAFT_EPOCH;
    return () => {
      const epoch = journalDraftEpoch(scope);
      if (epoch !== UNKNOWN_DRAFT_EPOCH) last = epoch;
      return last;
    };
  }, [scope]);
  return useSyncExternalStore(subscribe, snapshot, () => '');
}

export function useDailyDraftProtection() {
  const unsafe = useRef(false);
  useLayoutEffect(() => {
    const guard = (event: Event) => {
      if (unsafe.current && !event.defaultPrevented && !window.confirm('Leave without keeping this draft?')) event.preventDefault();
    };
    const unload = (event: BeforeUnloadEvent) => {
      if (unsafe.current) { event.preventDefault(); event.returnValue = ''; }
    };
    // Ask before the review dialog can retire its own pending work.
    window.addEventListener('cova:before-history-leave', guard, true);
    window.addEventListener('beforeunload', unload);
    return () => {
      window.removeEventListener('cova:before-history-leave', guard, true);
      window.removeEventListener('beforeunload', unload);
    };
  }, []);
  return unsafe;
}
