import { useRef, useState } from 'react';
import type { ReviewRange } from './dashboardRangePresentation';

const key = 'cova-dashboard-range-v1';
export function useReviewRange() {
  const [value, setValue] = useState<ReviewRange>(() => {
    try { const saved = localStorage.getItem(key); if (saved === 'week' || saved === 'today') return saved; } catch { /* Browser storage is optional. */ }
    return 'all';
  });
  const epoch = useRef(0);
  const change = (next: ReviewRange) => {
    epoch.current++;
    setValue(next);
    try { localStorage.setItem(key, next); } catch { /* Keep the selection in this workspace. */ }
  };
  const generation = epoch.current;
  return {value, change, current: () => epoch.current === generation};
}
