import { useEffect, useRef, useState } from 'react';
import { useEvidenceAuth } from '../context/AuthContext';
import { evidenceApi } from '../services/evidenceApi';
import AppCloseDiscovery from './AppCloseDiscovery';
import loadEvidence from './loadEvidence';

export function PdfOriginal({ source }) {
  const { getAccessToken } = useEvidenceAuth();
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const pending = useRef(null);
  useEffect(() => () => pending.current?.abort(), []);
  async function open() {
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setError(false);
    const timer = setTimeout(() => controller.abort(), 30000);
    try {
      const token = await getAccessToken();
      const { blob } = await evidenceApi.integrationOriginal(source.caseId, source.file, { token, signal: controller.signal });
      if (!blob?.size || controller.signal.aborted) throw new Error();
      const url = URL.createObjectURL(new Blob([blob], { type: 'application/pdf' }));
      const link = document.createElement('a');
      link.href = url + '#page=' + source.page;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch {
      setError(true);
    } finally {
      clearTimeout(timer);
      setBusy(false);
    }
  }
  return <div><button className="underline" disabled={busy} onClick={open}>
    {busy ? 'Checking PDF…' : 'Open AppClose PDF on page ' + source.page}</button>
    {error && <p role="alert">Could not verify this original. Try again.</p>}</div>;
}

const labels = {
  account: 'Correct account', undo_account: 'Undo account correction',
  direct: 'Just these two people', group: 'Group conversation', other: 'Different conversation or participants',
  defer: 'I’m not sure', undo: 'Undo last decision', reuse: 'Use saved decision',
};
const states = { unknown: 'Membership unverified', direct: 'Two-person conversation', group: 'Group conversation',
  other: 'Different conversation or participants', defer: 'Decision deferred' };
const status = { added: 'Added', removed: 'Removed', retained: 'Unchanged', excluded: 'Held out' };
const button = 'rounded-md border px-3 py-2 text-sm font-medium disabled:opacity-50 hover:bg-sky-100 dark:hover:bg-sky-900 focus-visible:ring-2';
const primary = 'rounded-md bg-sky-800 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50';
const field = 'w-full min-w-0 rounded border bg-white px-2 py-2 text-sm text-slate-900';

export function HealthReview({ caseId, file, getAccessToken }) {
  const [counts, setCounts] = useState(null);
  const [key, setKey] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const pending = useRef();
  useEffect(() => () => pending.current?.(), []);
  function find() {
    setKey('');
    setCounts(null);
    setBusy(true);
    setError('');
    pending.current = loadEvidence(getAccessToken, opts => evidenceApi.linkedReviews(caseId, file, opts), data => {
      setCounts(data.counts);
      setBusy(false);
    }, msg => { setBusy(false); setError(msg); });
  }
  if (!counts) return <div>
    {error && <p role="alert">{error}</p>}
    <button className={button} disabled={busy} onClick={find}>{busy ? 'Finding counts…' : 'Review a saved count'}</button>
  </div>;
  if (key) return <div className="space-y-2">
    <button className="underline" onClick={find}>Refresh saved counts</button>
    <ConversationReview caseId={caseId} collectionId={key} file={file} />
  </div>;
  return <div className="space-y-2">
    <p>{counts.length ? 'Choose a saved count for this export.' : 'No current saved count links to this version.'}</p>
    <button className="underline" onClick={find}>Refresh saved counts</button>
    {counts.map(c => <button className={button} key={c.collection_id} onClick={() => setKey(c.collection_id)}>
      {c.actor} → {c.recipient} · {c.start_date} to {c.end_date} · {c.total} records
    </button>)}
  </div>;
}

function Impact({ data, caseId }) {
  const { selected, preview } = data;
  const [filter, setFilter] = useState('');
  const [expanded, setExpanded] = useState(false);
  const rows = preview.rows.filter(r => !filter || filter === r.status);
  return <div className="space-y-2 border-t pt-3">
    <p className="font-semibold" role="status">{preview.previous} → {preview.current} records · {preview.added} added · {preview.removed} removed</p>
    <p>{preview.previous - preview.removed} records stay in the count. The list below covers this export only.</p>
    <details onToggle={e => setExpanded(e.currentTarget.open)}>
      <summary className="cursor-pointer font-semibold">Inspect {preview.rows.length} source records</summary>
      <label>Show records
        <select className={field} value={filter} onChange={e => setFilter(e.target.value)}>
          <option value="">All</option>
          {Object.entries(status).map(([k, name]) => <option key={k} value={k}>
            {name} ({preview.rows.filter(r => r.status === k).length})
          </option>)}
        </select>
      </label>
      <div className="max-h-80 overflow-y-auto" tabIndex={0}>
        {!rows.length && <p>No matching records.</p>}
        {expanded && rows.map((r, i) => <div key={i} className="space-y-1 border-t py-3">
          <strong>{status[r.status]} · {r.kind === 'text' ? 'Message' : r.kind}</strong>
          <p>{r.sender} → {r.recipient || 'Recipient unverified'}</p>
          <p>{r.stamp.replace('T', ' ')} {r.zone || '(zone unknown)'}</p>
          <p>{r.status === 'removed' ? 'This source would no longer support the count.' :
            r.status === 'retained' ? 'Already in the saved count.' :
            r.status === 'added' ? 'The proposed conversation supports this direction.' :
            'Excluded from this count.'} {r.reasons.join(' · ')}</p>
          {r.viewers.length > 0 && <p>Viewed by {r.viewers.join(', ')}</p>}
          {r.kind === 'call' && <p>Call outcome · {r.outcome}</p>}
          {r.references.map(ref => <div key={ref.page + '-' + ref.entry}>Entry {ref.entry}
            <PdfOriginal source={{ caseId, file: selected, page: ref.page }} /></div>)}
        </div>)}
      </div>
    </details>
  </div>;
}

function Correction({ account, data, caseId, close, submit }) {
  const [value, setValue] = useState('');
  const name = value.trim();
  const counts = data.discovery?.perspective.counts;
  const normalized = value => value.trim().toLowerCase();
  const people = new Set(name.split(',').map(normalized).filter(Boolean));
  const roster = name.split(',').map(part => part.trim()).filter(Boolean);
  const includesAll = data.selected.names.every(person => roster.includes(person));
  const decision = !includesAll ? 'other' : roster.length > 2 ? 'group' : 'direct';
  const valid = account ? name && name !== data.selected.confirmed_account && data.choices.includes('account')
    : roster.length >= 2 && roster.length === people.size && data.choices.includes(decision);
  const conflicts = name ? data.preview.rows.filter(r => {
    if (account) {
      if (!r.call_direction) return false;
      return (normalized(r.sender) === normalized(name)) !== (r.call_direction === 'outgoing');
    }
    return [r.sender, r.recipient, ...r.viewers].some(person => person && !people.has(normalized(person)));
  }) : [];
  return <div className="space-y-2 rounded-lg border p-3">
    <label>{account ? 'Whose AppClose account was this?' : 'Who was in this conversation?'}
      <input className={field} maxLength={160} value={value} onChange={e => setValue(e.target.value)}
        placeholder={account ? 'Account owner' : 'Enter the corrected names'} />
    </label>
    <div aria-live="polite">
      {name && (account ? <p>For this export, {counts?.outgoing || 0} outgoing labels would mean calls from {name}.
        {' '}{counts?.incoming || 0} incoming labels would mean calls to that account. A conflicting caller would need review.
        This does not establish who answered or change the participants.</p> :
        <p>Proposed participants · {name}. Names alone cannot establish who received each message.
          Separate each name with a comma. Changing the people can remove records from the count.</p>)}
    </div>
    {name && <details>
      <summary className="cursor-pointer">{conflicts.length} entries to check against the proposed {account ? 'account' : 'names'}</summary>
      <p>Compared by the names printed in this export. Spelling differences may need identity review.</p>
      <div className="max-h-64 overflow-y-auto">
        {conflicts.map((r,i) => <div key={i} className="border-t py-2">
          <p>{r.sender} · {r.call_direction || r.kind} · {r.stamp.replace('T',' ')}</p>
          {r.references.map(ref => <PdfOriginal key={ref.page + '-' + ref.entry}
            source={{ caseId, file: data.selected, page: ref.page }} />)}
        </div>)}
      </div>
    </details>}
    <p>This applies only to this conversation in this version of the export. A changed export needs a new review.</p>
    {account && !data.choices.includes('account') && <p>Saving account corrections is unavailable.</p>}
    <button className={primary} disabled={!valid} onClick={() => submit(account
      ? { choice: 'account', account: name } : { choice: decision, participants: roster })}>Preview correction</button>
    <button className={button} onClick={close}>Cancel correction</button>
  </div>;
}

export default function ConversationReview({ caseId, collectionId, onSaved, file }) {
  const { getAccessToken } = useEvidenceAuth();
  const [data, setData] = useState(null);
  const lastFile = useRef(null);
  const [choice, setChoice] = useState('');
  const [mode, setMode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const pending = useRef(null);
  useEffect(() => () => pending.current?.(), []);
  function request(body = {}) {
    pending.current?.();
    setError('');
    setBusy(true);
    setMode('');
    pending.current = loadEvidence(getAccessToken,
      options => file ? evidenceApi.conversationPreview(caseId, collectionId, file, body, options)
        : evidenceApi.conversationReview(caseId, collectionId, body, options),
      result => {
        lastFile.current = result.selected?.upload_id || body.upload_id;
        setChoice(body.choice || '');
        setData(result);
        setBusy(false);
      }, message => { setBusy(false); setData(null); setError(message); }, 45000);
  }
  const { selected, preview, choices = [], discovery } = data || {};
  const target = data?.conversation_id || data?.latest_chat;
  const select = value => request({ upload_id: selected.upload_id, choice: value });
  const action = value => choices.includes(value) && <button disabled={busy} className={button}
    key={value} onClick={() => select(value)}>{labels[value]}</button>;
  const ask = data?.ask_membership && !choice && !mode;
  const askAccount = !ask && !mode && !choice && !selected?.confirmed_account && discovery
    && discovery.perspective.state !== 'inferred'
    && preview.rows.some(r => r.call_direction && r.direction === 'forward' && r.status !== 'excluded');
  return <section aria-label="Conversation review" className="min-w-0 space-y-3 break-words text-sm">
    {target ? <div className="space-y-2">
      <p role="status">{data.latest_chat ? 'A newer answer is available.' : 'Recount saved. This answer is unchanged.'}</p>
      {onSaved && <button className={button} onClick={() => onSaved(target)}>Open updated answer</button>}
    </div> : <button className={button} disabled={busy} onClick={() => selected ? setData(null) : request({ upload_id: lastFile.current })}>
      {busy ? 'Checking conversation…' : selected ? 'Close conversation review' : error ? 'Retry review' : 'Review conversation participants'}
    </button>}
    {error && <p role="alert">{error} {file && "Refresh saved counts to check for a newer answer."}</p>}
    {data?.saved && !target && <p role="status">{data.account_saved ? 'Account review saved' : 'Decision saved · ' + states[data.state]}. The count is unchanged.</p>}
    {data?.options?.length === 0 && <p>No eligible conversation needs review for these dates.</p>}
    {selected && <div className="min-w-0 space-y-4 rounded-lg border bg-white p-3 text-slate-800 dark:bg-slate-950 dark:text-slate-100 sm:p-5">
      <header>
        <h4 className="text-base font-semibold">{data.actor} → {data.recipient}</h4>
        <p>Count period · {data.start} through {data.end} UTC</p>
      </header>
      <div>
        {data.options.length > 1 ? <label>Conversation export
          <select className={field} disabled={busy} value={selected.upload_id}
            onChange={e => request({ upload_id: e.target.value })}>
            {data.options.map(f => <option key={f.upload_id} value={f.upload_id}>{f.name} · {states[f.state]} · {f.digest.slice(0,8)}</option>)}
          </select></label> : <p className="break-all">{selected.name} · {selected.digest.slice(0,8)}</p>}
        <p>Export dates · {selected.start.slice(0,10)} through {selected.end.slice(0,10)}</p>
      </div>
      <div>
        <h5 className="font-semibold">People named in the export</h5>
        <p>{selected.names.join(' · ')}</p>
        <p>{selected.version || selected.effective_state !== 'unknown' ? 'Saved review · ' : ''}{states[selected.state]}</p>
        {selected.state === 'defer' && selected.effective_state !== 'unknown' && <p>Still applied · {states[selected.effective_state]}</p>}
        {selected.confirmed_account && <p>Confirmed account · {selected.confirmed_account}</p>}
        {selected.participants && <p>Participants you saved · {selected.participants.join(' · ')}</p>}
        {data.proposed_account && discovery?.perspective.name && data.proposed_account !== discovery.perspective.name &&
          <p role="alert">This account differs from the call labels. Check the original before relying on direction.</p>}
      </div>
      <AppCloseDiscovery key={selected.digest} data={discovery}
        source={n => <PdfOriginal source={{ caseId, file: selected, page: n }} />} />
      {selected.conflict && <p role="alert">This evidence does not support a two-person conversation.</p>}
      {data.needs_name && <p>The names need a separate identity review before records can be added.</p>}
      {file && <p>Preview only. Open the saved answer in chat to save a conversation decision.</p>}
      {choice ? <>
        <p className="font-semibold">Preview · {labels[choice]}</p>
        {['account','undo_account'].includes(choice) && <p>Account after saving · {data.proposed_account || 'Unconfirmed'}.
          Only your account note changes. Call labels, recipients and the count stay the same.</p>}
        {data.correction?.participants && <p>Participants · {data.correction.participants.join(' · ')}</p>}
        {choice === 'defer' && <p>This leaves your count and any earlier decision in place. Return here when you know more.</p>}
        {['group', 'other'].includes(choice) && <p>This export would no longer support the direct count. Other originals remain available.</p>}
      </> : mode === 'account' || mode === 'people' ?
        <Correction submit={values => request({ upload_id: selected.upload_id, ...values })} caseId={caseId} account={mode === 'account'} data={data} close={() => setMode('')} /> :
        <div className="space-y-2">
          {ask && <><h5 className="text-base font-semibold">Was anyone else in this conversation?</h5>
            <p>These two names appear in the export. Other people could have been present without speaking.</p>
            <div className="flex flex-wrap gap-2">{action('direct')}
              <button className={button} onClick={() => setMode('others')}>Yes, review others</button>{action('defer')}</div></>}
          {askAccount && <p>{discovery.perspective.state === 'conflict' ? 'The call labels conflict with the account evidence.' :
            'The labels do not establish whose account this is.'} Review the account before relying on direction.</p>}
          {mode === 'others' && <p>Choose a group if anyone else could see the conversation, even if they never spoke.</p>}
          {mode && <div className="flex flex-wrap gap-2">
            {mode !== 'others' && action('direct')}{action('group')}{action('other')}{action('defer')}
            {action('reuse')}{action('undo')}{action('undo_account')}
            <button className={button} onClick={() => setMode('')}>Back</button>
          </div>}
          <div className="flex flex-wrap gap-3">
            {!mode && <button className="underline" onClick={() => setMode('edit')}>
              {selected.state === 'defer' ? 'Resume review' : 'Review or change decision'}</button>}
            <button className="underline" onClick={() => setMode('account')}>Correct account</button>
            <button className="underline" onClick={() => setMode('people')}>Correct names</button>
          </div>
        </div>}
      <Impact key={'impact-' + selected.digest + choice} data={data} caseId={caseId} />
      {choice && <div className="flex flex-wrap gap-2">
        {!file && data.token && <button disabled={busy} className={primary}
          onClick={() => request({ ...data.correction, choice, upload_id: selected.upload_id, token: data.token })}>
          {preview.added || preview.removed ? 'Save decision and recount' : 'Save decision'}
        </button>}
        <button disabled={busy} className={button} onClick={() => request({ upload_id: selected.upload_id })}>Cancel preview</button>
      </div>}
    </div>}
  </section>;
}
