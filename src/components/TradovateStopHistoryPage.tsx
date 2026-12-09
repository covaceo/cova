import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { stopHistoryLogin } from "../lib/stopHistoryLogin";
import { isSessionSlot } from "../lib/storageScope";
import { getSessionOwner, getSupabaseClient, observeSessionChanges } from "../lib/supabaseClient";
import { authorizedFetch } from "../lib/apiClient";
import { fetchHistoryJson } from "../lib/tradovateHistory";
import { stopHistorySelection } from "../lib/tradovateStopHistory";
import type { Trade } from "../lib/risk";
import { SectionShell } from "./LayoutShell";
import { TradovateStopHistoryCheck } from "./TradovateStopHistoryCheck";

type Snapshot = { owner: string; connectionId: string; trades: Trade[]; account: string };
const unverified = "Cova could not verify your Tradovate connection status. Reopen this read-only check to try again.";

function verifiedConnectionId(value: unknown): string {
  if (!value || typeof value !== "object") throw Error(unverified);
  const { provider, available, linked, connected, status, connectionId } = value as Record<string, unknown>;
  if (provider !== "Tradovate") throw Error(unverified);
  // Configuration can be unavailable even when a link needs reconnection.
  if (available === false) throw Error("Tradovate is unavailable in this Cova environment. Try this read-only check again later.");
  if (available !== true) throw Error(unverified);
  if (status === "not-connected" && linked === false && connected === false && connectionId === undefined) {
    throw Error("No Tradovate account is connected. Connect Tradovate Simulation from Accounts with Cova Pro, then reopen this check.");
  }
  if (linked === true && typeof connectionId === "string" && connectionId && connectionId.trim() === connectionId) {
    if (status === "connected" && connected === true) return connectionId;
    if (status === "reconnect-required" && connected === false) {
      throw Error("Reconnect Tradovate Simulation from Accounts, then reopen this read-only check.");
    }
  }
  throw Error(unverified);
}

// A distinct App entry: no ImportDesk, workspace synchronization, hydration,
// automatic account persistence or publishing components are mounted here.
export function TradovateStopHistoryPage({login}: {login: string}) {
  const attached = useRef(false);
  const allowed = () => !!login && stopHistoryLogin() === login;
  const scopedFetch: typeof fetch = (input,init) => {
    const version = epoch.current;
    const current = () => attached.current && epoch.current === version && !init?.signal?.aborted && allowed();
    if (!current()) throw Error("Cova account changed. Reopen this read-only check.");
    return authorizedFetch(input,init,{current, permits:session => getSessionOwner().owns(session)});
  };
  const [snapshot,setSnapshot]=useState<Snapshot|null>(null);
  const [message,setMessage]=useState("Verifying the current connection…");
  const epoch=useRef(0), live=useRef<Snapshot|null>(null);
  useEffect(()=>{
    const client=allowed() ? getSupabaseClient() : null;
    attached.current=true;
    let mounted=true,controller:AbortController|null=null;
    let unsubscribe: (() => void) | undefined;
    const events=["cova:broker-status","storage","hashchange","popstate"];
    const revoke=()=>{epoch.current++;live.current=null;controller?.abort();};
    function detach() {
      attached.current=false;
      unsubscribe?.(); unsubscribe=undefined;
      for (const event of events) window.removeEventListener(event,changed);
    }
    async function refresh() {
      revoke();setSnapshot(null);
      const version=epoch.current;
      if(!client || !allowed()){detach();setMessage("Sign in to Cova before opening this read-only check.");return;}
      controller=new AbortController();const signal=controller.signal;
      const permitted=()=>mounted && attached.current && epoch.current===version && !signal.aborted && allowed();
      const current=()=>{
        if(!mounted||epoch.current!==version||signal.aborted)return false;
        if(allowed())return true;
        detach();revoke();setSnapshot(null);setMessage("Sign in to Cova before opening this read-only check.");return false;
      };
      try {
        const {data}=await client.auth.getSessionWhile(permitted);if(!current())return;
        const owner=data.session?.user.id;
        if(!owner)throw Error("Sign in to Cova before opening this read-only check.");
        const status=await fetchHistoryJson(scopedFetch,"/api/tradovate/status",signal,5000,16384).catch(()=>null);
        if(!current())return;
        // Reconfirm the same session after authenticated status, before reading
        // any saved ledger. Auth callbacks revoke this generation synchronously.
        const latest=await client.auth.getSessionWhile(permitted);if(!current())return;
        if(latest.data.session?.user.id!==owner||latest.data.session?.access_token!==data.session?.access_token)throw Error("Cova account changed. Reopen the read-only check.");
        const connectionId=verifiedConnectionId(status);
        const raw=JSON.parse(localStorage.getItem("cova-react-risk-os-v2:"+encodeURIComponent(owner))||"null");
        const trades:Trade[]=Array.isArray(raw?.trades)?raw.trades.filter((t:Trade)=>{try{return !!stopHistorySelection(t,`Tradovate:${t.source?.accountId}`);}catch{return false;}}):[];
        const accounts=[...new Set(trades.map(t=>`Tradovate:${t.source?.accountId}`))];
        const next={owner,connectionId,trades,account:accounts.includes(raw?.tradeAccount)?raw.tradeAccount:accounts[0]||""};
        live.current=next;setSnapshot(next);setMessage("");
      }catch(error){if(current())setMessage(error instanceof Error?error.message:"Evidence unavailable. Saved trades are unchanged.");}
    }
    function changed(event?: Event | string) {
      if (!mounted || !attached.current) return;
      // Slot changes have their own passive notification. Coordination bookkeeping
      // is not itself a change to the login or to the selected ledger.
      if (event instanceof StorageEvent && event.storageArea === localStorage &&
        (!event.key || isSessionSlot(event.key.replace(/-(refresh|retired)$/, '')))) return;
      if(event instanceof Event && ["hashchange","popstate"].includes(event.type) && window.location.hash==="#stop-history")return;
      revoke();
      // This callback is an external authority boundary, not a React effect.
      // Revoke actions first, then remove previously visible evidence now.
      flushSync(()=>{setSnapshot(null);setMessage("Connection or account changed. Reopen the read-only check to verify it again.");});
      // A session hint can revalidate status, never history. Dropping the
      // captured login ends this observer; a new login must reopen the page.
      if (!allowed()) { detach(); return; }
      const version=epoch.current;
      if(typeof event==="string")queueMicrotask(()=>{
        if(!mounted || !attached.current || epoch.current!==version)return;
        if(!allowed()){detach();return;}
        void refresh();
      });
    }
    if (client && allowed()) unsubscribe=observeSessionChanges(()=>changed('session'));
    for(const event of events)window.addEventListener(event,changed);
    void refresh();
    return()=>{mounted=false;detach();revoke();};
  },[login]);
  const accounts=[...new Set(snapshot?.trades.map(t=>`Tradovate:${t.source?.accountId}`)||[])];
  return <main className="oa-dashboard-app"><SectionShell eyebrow="Accounts" title="Read-only stop-history" variant="workspace">
    <div className="accounts-page">
      <p><a href="#dashboard">Return to Dashboard</a> · <a href="#import">Open Accounts (normal import)</a></p>
      {message&&<p role="status">{message}</p>}
      {snapshot&&allowed()&&<TradovateStopHistoryCheck fetcher={scopedFetch} owner={snapshot.owner} connectionId={snapshot.connectionId} enabled={true} selectedAccount={snapshot.account} trades={snapshot.trades}
        captureCurrent={()=>{const version=epoch.current,captured=live.current;return()=>attached.current&&!!captured&&version===epoch.current&&captured===live.current&&allowed();}}
        accountControl={<label className="grid min-w-0 max-w-full gap-1 text-sm">Account<select aria-label="Stop-history account" value={snapshot.account} onChange={event=>{
          if(!accounts.includes(event.target.value)||!live.current)return;
          epoch.current++;window.dispatchEvent(new Event("cova:history-selection"));
          const next={...live.current,account:event.target.value};live.current=next;setSnapshot(next);
        }}>{accounts.map(account=><option key={account} value={account}>{account}</option>)}</select></label>}/>}
    </div>
  </SectionShell></main>;
}
