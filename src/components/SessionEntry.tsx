import { useDailyDraftProtection, useJournalDraftEpoch } from './useJournalDraftEpoch';
import { useEffect, useRef, useState } from 'react';
import { Paperclip, PencilLine } from 'lucide-react';
import type { JournalActions } from './MiniJournal';
import {
  journalDraftEditable,
  journalDraftCurrent,
  clearJournalDraft,
  dailyDraftConflicts,
  readDailyDraft,
  type DailyJournalDraft as Draft,
  saveJournalDraft,
} from '../lib/journalDrafts';

const conflictMessage =
  'This entry changed elsewhere. Your draft is still here. Copy it before reopening the saved entry.';
// Blank IDs are not valid trades. Keep '' for unlinking and the real ID for reselection.
const unavailableChoice = ' ';
type Choice = { id: string; account: string; label: string };
type Props = {
  prompt?: string;
  day: string;
  actions: JournalActions;
  choices: Choice[];
  draftChoice?: (id: string, account: string) => Choice | undefined;
  onSaved: () => void;
};
export function SessionEntry(props: Props) {
  const scope = props.actions.draftKey
    ? JSON.stringify(['daily', props.actions.draftKey, props.day])
    : undefined;
  const epoch = useJournalDraftEpoch(scope);
  return <SessionEntryEditor key={epoch} {...props} scope={scope} epoch={epoch} />;
}
function SessionEntryEditor({
  prompt,
  day,
  actions,
  choices: dayChoices,
  draftChoice,
  onSaved,
  scope,
  epoch,
}: Props & { scope?: string; epoch: string }) {
  const read = () => actions.readEntry?.(day) ?? { note: actions.read(day), tradeId: null };
  const entry = read();
  const { note: saved, tradeId: link } = entry;
  const [draft, setDraft] = useState(() => readDailyDraft(scope));
  const [editing, setEditing] = useState(false),
    [status, setStatus] = useState('');
  const area = useRef<HTMLTextAreaElement>(null);
  const writing = !!draft || editing || !saved.trim();
  const unsafe = useDailyDraftProtection();
  useEffect(() => {
    const guard = (ev: Event) => {
      if (unsafe.current && !window.confirm('Leave without keeping this draft?')) ev.preventDefault();
    };
    window.addEventListener('cova:before-account-change', guard);
    return () => window.removeEventListener('cova:before-account-change', guard);
  }, [unsafe]);
  useEffect(() => {
    if (editing) area.current?.focus();
  }, [editing]);
  const extra = draft?.tradeId && draft.tradeAccount && !dayChoices.some((c) => c.id === draft.tradeId)
    ? draftChoice?.(draft.tradeId, draft.tradeAccount)
    : undefined;
  const choices = extra ? [extra, ...dayChoices] : dayChoices;
  const accountFor = (id: string | null) => choices.find((c) => c.id === id)?.account;
  const current = draft ?? { ...entry, base: saved, baseLink: link, tradeAccount: accountFor(link) };
  const unavailable = !!current.tradeId &&
    (!current.tradeAccount || current.tradeAccount !== accountFor(current.tradeId));
  const edit = (values: Partial<Pick<Draft, 'tradeId' | 'note'>>) => {
    if (!journalDraftEditable(scope, epoch)) return;
    const next = { ...current, ...values };
    if (values.tradeId !== undefined) next.tradeAccount = accountFor(values.tradeId);
    setDraft(next);
    unsafe.current = !saveJournalDraft(scope, next, epoch);
    setStatus(
      unsafe.current
        ? 'Draft not backed up. Keep this page open.'
        : 'Unsaved · draft kept on this device',
    );
  };
  const cancel = () => {
    if (!journalDraftCurrent(scope, epoch)) return;
    if (draft && !window.confirm('Discard the unsaved changes to this entry?')) return;
    clearJournalDraft(scope, epoch);
    unsafe.current = false;
    setDraft(null);
    setStatus('');
    setEditing(false);
  };
  const save = () => {
    if (!draft || !journalDraftCurrent(scope, epoch)) return;
    if (dailyDraftConflicts(draft, read())) {
      setStatus(conflictMessage);
      return;
    }
    const changed = draft.tradeId !== draft.baseLink;
    if (unavailable) {
      setStatus('That trade is no longer available. Choose another trade or leave it unlinked.');
      return;
    }
    if (!actions.save(day, draft.note, changed ? draft.tradeId : undefined, draft.tradeAccount)) {
      setStatus('Could not save. Your words are still here.');
      return;
    }
    clearJournalDraft(scope, epoch);
    unsafe.current = false;
    setDraft(null);
    setEditing(false);
    setStatus(
      actions.accountStorage
        ? 'Entry saved here. Check account storage for sync status.'
        : 'Entry saved on this device.',
    );
    onSaved();
  };
  return (
    <section className="jw-entry" data-writing={writing} aria-label="Daily reflection">
      <h3 className="sr-only">Your entry</h3>
      {writing ? (
        <>
          <label className="jw-write">
            {prompt&&<span className="jw-prompt">{prompt}</span>}
            <textarea
              ref={area}
              aria-label="Your entry"
              maxLength={2000}
              rows={3}
              placeholder="Write what you noticed in this session…"
              value={draft?.note ?? saved}
              onChange={(e) => edit({ note: e.target.value })}
            />
          </label>
          {choices.length > 0 || current.tradeId || link ? (
            <label className="jw-entry-link">
              <span>
                <Paperclip size={14} aria-hidden="true" />
                Trade for this entry
              </span>
              <select
                value={unavailable ? unavailableChoice : current.tradeId ?? ''}
                onChange={(e) => edit({ tradeId: e.target.value || null })}
              >
                <option value="">No linked trade</option>
                {unavailable && (
                  <option value={unavailableChoice} disabled>
                    Previously linked trade unavailable
                  </option>
                )}
                {choices.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          <div className="jw-write-foot">
            <span role="status">
              {status || (draft && dailyDraftConflicts(draft, entry) ? conflictMessage : '')}
            </span>
            <small className="jw-counter">{current.note.length.toLocaleString('en-US')} / 2,000</small>
            {(editing || draft) && (
              <button type="button" data-tj-action="quiet" onClick={cancel}>
                Cancel
              </button>
            )}
            <button
              type="button"
              data-tj-action="commit"
              disabled={
                !draft ||
                (draft.note === saved && draft.tradeId === link) ||
                (!draft.note.trim() && !saved && !draft.tradeId && !link)
              }
              onClick={save}
            >
              Save entry
            </button>
          </div>
        </>
      ) : (
        <>
          <div className="jw-entry-text">
            <p>{saved}</p>
          </div>
          <div className="jw-reader-actions">
            <button type="button" data-tj-action="task" onClick={() => setEditing(true)}>
              <span className="tj-task-icon">
                <PencilLine aria-hidden="true" />
              </span>
              Edit entry
            </button>
            {status && <small role="status">{status}</small>}
          </div>
        </>
      )}
    </section>
  );
}
