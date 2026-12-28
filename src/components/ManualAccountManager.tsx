import { useEffect, useRef, useState } from 'react';
import { ArrowRight, Layers3, Plus, X } from 'lucide-react';
import { useMemo } from 'react';
import type { Trade } from '../lib/risk';
import { filterTradeAccount } from '../lib/tradovateHistory';
import { SessionWave } from './SessionWave';
import { accountDisplayName, type AccountNames } from '../lib/accountNames';
import { isManualAccountKey } from '../lib/manualAccountKeys';
import type { AccountRemovalPreview } from '../lib/accountRemoval';
import '../styles/manualAccounts.css';
type Props = { activeAccount?: string; trades?: readonly Trade[]; accounts: string[]; names: AccountNames; onCreate: (name: string) => string | null; onRename: (key: string, name: string) => string | null; onOpen: (key: string) => void; onPrepareRemove: (key: string) => AccountRemovalPreview | null; onRemove: (preview: AccountRemovalPreview) => Promise<string | null> };
export function ManualAccountManager({ accounts, activeAccount, trades, names, onCreate, onRename, onOpen, onPrepareRemove, onRemove }: Props) {
  const [editing, setEditing] = useState<string | null>(null);
  const [removing, setRemoving] = useState<{ preview: AccountRemovalPreview; name: string } | null>(null);
  const [error, setError] = useState('');
  const remove = (key: string, name: string) => {
    try { const preview = onPrepareRemove(key); if (!preview) { setError('Account storage is busy or your account changed. Try again after saving finishes.'); return; } setError(''); setRemoving({ preview, name }); }
    catch { setError('Saved account data needs review before removal.'); }
  };
  const row = (key: string, manual: boolean) => {
    const name = accountDisplayName(key, names);
    return <article className="manual-account-row" key={key}><div className="manual-account-copy"><h4>{name}</h4><span>{manual ? 'No connection required' : 'Saved trade history'}</span></div><div className="manual-account-actions"><button type="button" className="accounts-button" onClick={() => onOpen(key)}>Open account</button>{manual && <button type="button" className="accounts-button" aria-label={`Rename ${name}`} onClick={() => setEditing(key)}>Rename</button>}<button type="button" className="accounts-button account-remove-button" aria-label={`Remove ${name}`} onClick={() => remove(key, name)}>Remove</button></div></article>;
  };
  const featured=activeAccount&&accounts.includes(activeAccount)?activeAccount:accounts[0];
  const manual=featured==='local'||(featured&&isManualAccountKey(featured));
  const name=featured?accountDisplayName(featured,names):'';
  const summary=useMemo(()=>{
    if(!trades||!featured)return null;
    const rows=filterTradeAccount([...trades],featured);
    const last=rows.reduce((date,row)=>row.date>date?row.date:date,'');
    return {
      count:rows.length,
      instrument:rows.every(t=>t.market===rows[0].market)?rows[0]?.market:'',
      date:last&&Number.isFinite(Date.parse(last))?new Date(last+'T12:00:00Z').toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'}):null
    };
  },[trades,featured]);
  const others=accounts.filter(key=>key!==featured);
  const imported=others.filter(key => key !== 'local' && !isManualAccountKey(key));
  const manuals=others.filter(key=>key==='local'||isManualAccountKey(key));
  return <section className="manual-accounts" aria-labelledby="manual-accounts-title">
    <div className="manual-accounts-heading"><h3 id="manual-accounts-title" tabIndex={-1}>Trade history</h3>{featured && <button type="button" className="accounts-button accounts-button-primary" onClick={() => setEditing('new')}><Plus size={16}/>Add manual account</button>}</div>
    {error && <p role="alert">{error}</p>}
    <article className="ac-highlight">
      <SessionWave seed={3} count={42}/>
      <span className="ac-kind">{!featured?'Getting started':manual?'Manual account':'Imported account'}</span>
      <div className="ac-identity">
        <span aria-hidden="true"><Layers3 size={24}/></span>
        <div><h4>{featured?name:"Your first account"}</h4>
          <p>{!featured?"Create an account to start logging trades.":summary?.count?
            <>{summary.count.toLocaleString('en-US')} {summary.instrument} trade{summary.count===1?'':'s'}</>:"No trades yet"}</p>
        </div>
      </div>
      <div className="ac-actions">
        <span>{summary?.date?"Last session · "+summary.date:manual?"No connection required":""}</span>
        {featured?<button type="button" className="accounts-button" onClick={()=>onOpen(featured)}>Open Risk Desk <ArrowRight size={16}/></button>:
          <button type="button" className="accounts-button" onClick={()=>setEditing("new")}>Add manual account <Plus size={16}/></button>}
      </div>
      {featured&&<div className="ac-manage">
        {manual&&<button type="button" aria-label={`Rename ${name}`} onClick={()=>setEditing(featured)}>Rename</button>}
        <button type="button" aria-label={`Remove ${name}`} onClick={()=>remove(featured,name)}>Remove</button>
      </div>}
    </article>
    {manuals.length>0&&<div className="manual-account-list"><h3>Manual accounts</h3>{manuals.map(key => row(key, true))}</div>}
    {imported.length > 0 && <div className="imported-account-history"><h3>Imported accounts</h3><div className="manual-account-list">{imported.map(key => row(key, false))}</div></div>}
    {editing && <AccountNameEditor key={editing} title={editing === 'new' ? 'Add manual account' : 'Rename account'} initial={editing === 'new' ? '' : names[editing] || ''} submitLabel={editing === 'new' ? 'Create account' : 'Save name'} onSave={name => editing === 'new' ? onCreate(name) : onRename(editing, name)} onClose={() => setEditing(null)} />}
    {removing && <AccountRemovalDialog name={removing.name} preview={removing.preview} onRemove={onRemove} onClose={() => setRemoving(null)} />}
  </section>;
}
function AccountRemovalDialog({ name, preview, onRemove, onClose }: { name: string; preview: AccountRemovalPreview; onRemove: (preview: AccountRemovalPreview) => Promise<string | null>; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null), pending = useRef(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { const opener = document.activeElement as HTMLElement | null; const d = dialog.current!; d.showModal(); return () => { d.close(); if (opener?.isConnected) opener.focus(); else document.getElementById('manual-accounts-title')?.focus(); }; }, []);
  return <dialog ref={dialog} className="utility-dialog manual-account-dialog account-removal-dialog" aria-labelledby="account-removal-title" aria-describedby="account-removal-description" onCancel={e => { e.preventDefault(); if (!pending.current) onClose(); }}>
    <div className="utility-dialog-heading"><h2 id="account-removal-title">Remove account</h2><button type="button" aria-label="Close account removal" disabled={saving} onClick={onClose}><X aria-hidden="true" /></button></div>
    <p id="account-removal-description">Remove <strong>{name}</strong> and its {preview.tradeCount} {preview.tradeCount === 1 ? 'trade' : 'trades'} and {preview.noteCount} {preview.noteCount === 1 ? 'journal entry' : 'journal entries'} {preview.cloud ? 'from your saved workspace and this device' : 'from this device only'}?</p>
    <p>{preview.cloud ? 'Its saved setups and trade reviews will also be removed.' : 'Its setups and trade reviews on this device will also be removed. Your saved workspace won’t change.'} Other accounts and your broker account stay unchanged. Notes in All accounts are kept, with links to removed trades cleared. This cannot be undone.</p>
    {error && <p role="alert">{error}</p>}
    <div className="account-removal-actions"><button type="button" className="accounts-button" autoFocus disabled={saving} onClick={onClose}>Cancel</button><button type="button" className="accounts-button account-remove-confirm" disabled={saving} onClick={async () => {
      if (pending.current) return; pending.current = true; setSaving(true);
      try { const result = await onRemove(preview); if (result) setError(result); else onClose(); }
      catch { setError('Could not confirm account removal. Reload account storage before trying again.'); }
      finally { pending.current = false; setSaving(false); }
    }}>Remove account</button></div>
  </dialog>;
}
function AccountNameEditor({ title, initial, submitLabel, onSave, onClose }: {title:string; initial:string; submitLabel:string; onSave:(name:string)=>string|null; onClose:()=>void}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState(initial), [error, setError] = useState('');
  useEffect(() => { const opener = document.activeElement as HTMLElement | null; const d = dialog.current!; d.showModal(); return () => { d.close(); if(opener?.isConnected) opener.focus(); }; }, []);
  return <dialog ref={dialog} className="utility-dialog manual-account-dialog" aria-labelledby="manual-account-editor-title" onCancel={e => { e.preventDefault(); onClose(); }}><div className="utility-dialog-heading"><h2 id="manual-account-editor-title">{title}</h2><button type="button" aria-label="Close account editor" onClick={onClose}><X aria-hidden="true" /></button></div>
    <form onSubmit={e => { e.preventDefault(); const result = onSave(name); if(result) setError(result); else onClose(); }}><label>Account name<input name="accountName" value={name} onChange={e => {setName(e.target.value);setError('');}} maxLength={128} placeholder="My perps account" required autoFocus /></label>{error && <p role="alert">{error}</p>}<button type="submit" className="accounts-button accounts-button-primary">{submitLabel}</button></form>
  </dialog>;
}
