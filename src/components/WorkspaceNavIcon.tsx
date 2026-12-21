import type { Section } from '../lib/appRoutes';
export function WorkspaceNavIcon({section}:{section:Section}) {
 return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
  {section==='dashboard'?<><rect x="3.5" y="4.5" width="17" height="15" rx="2"/><path d="M3.5 9h17M8.5 9v10.5M11.5 16l2-2 2 1 2.5-3"/></>:section==='journal'?<><path d="M4 4.5h6c1 0 2 .7 2 1.5 0-.8 1-1.5 2-1.5h6v14h-6c-1 0-2 .6-2 1.5 0-.9-1-1.5-2-1.5H4zM12 6v14"/></>:section==='rules'?<path d="M4 5.5h16M4 18.5h16M7 9v6M12 8v8M17 10v4"/>:section==='coach'?<><path d="M4 18.5h16M5 15l4-4 4 2 6-7M15.5 6H19v3.5"/><circle cx="9" cy="11" r="1.5" fill="#080d14"/></>:section==='ask-cova'?<path d="M20.5 11a8.5 8.5 0 0 1-8.5 8.5c-1.5 0-2.9-.4-4-1L3.5 20l1.4-4.5A8.5 8.5 0 1 1 20.5 11Z"/>:<><path d="M7 4.5h11.5a2 2 0 0 1 2 2v9"/><rect x="3.5" y="8" width="13.5" height="11.5" rx="2"/><path d="M7 12h6.5M7 15.5h3.5"/></>}
 </svg>;
}