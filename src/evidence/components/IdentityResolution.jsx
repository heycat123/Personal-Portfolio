import { useCallback, useEffect, useRef, useState } from 'react';
import { useEvidenceAuth } from '../context/AuthContext';
import { evidenceApi } from '../services/evidenceApi';
import IdentityImpact from './IdentityImpact';

const button = 'rounded-md border px-3 py-1.5 text-sm hover:underline disabled:opacity-50';
const pending = ['review', 'conflict'];

function Period({ group, data, decide, inbox }) {
  const [editing, setEditing] = useState(inbox && group.state === 'defer');
  const [other, setOther] = useState(false);
  const [person, setPerson] = useState('');
  const { state, impact } = group;
  const included = ['auto', 'same'].includes(state);
  const review = pending.includes(state) || editing;
  const pair = data.candidate + ' and ' + data.original_name;
  const summary = {
    auto: 'Automatically matched ' + pair + '.',
    same: 'Confirmed as the same person.',
    different: 'Kept as different people.',
    other: 'Assigned to ' + group.assigned + ' for this period.',
    undo: 'Match undone. Automatic matching is on hold.',
    defer: 'Review saved for later in Evidence Health.',
    conflict: 'The evidence conflicts or has changed. The earlier decision is on hold.',
  };
  return <div className="space-y-2 border-t pt-2">
    <p>{group.start} – {group.end} UTC · {impact.calls} calls and {impact.messages} messages {included ? 'included' : 'excluded'}</p>
    {summary[state] && <p>{summary[state]}</p>}
    {review && <>
      <p className="font-semibold">Are {pair} the same person?</p>
      <p>Same person {included ? 'keeps' : 'adds'} {impact.records} records. Different people or Someone else
        {included ? ' removes them from this count.' : ' leaves them out of this count.'} This applies to this AppClose participant and period only.</p>
      <div className="flex flex-wrap gap-2">
        {group.disputed && <p>Ownership evidence conflicts. Resolve that conflict before linking these records.</p>}
        <button className={button} disabled={group.disputed} onClick={() => decide('same')}>Same person</button>
        <button className={button} onClick={() => decide('different')}>Different people</button>
        <button className={button} onClick={() => setOther(!other)}>Someone else</button>
        {pending.includes(state) && <button className={button} onClick={() => decide('defer')}>Not now</button>}
        {editing && <button className={button} onClick={() => setEditing(false)}>Cancel</button>}
      </div>
      {other && (data.people.length ? <div className="flex flex-wrap gap-2">
        <select aria-label="Case person" value={person} onChange={e => setPerson(e.target.value)}>
          <option value="">Choose a case person</option>
          {data.people.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <button className={button} disabled={!person} onClick={() => decide('other', person)}>Assign person</button>
      </div> : <p>No other unambiguous case people available.</p>)}
    </>}
    {!review && <button className={button} onClick={() => setEditing(true)}>{state === 'defer' ? 'Resume review' : 'Correct'}</button>}
    {editing && !['undo', 'defer'].includes(state) && <button className={button} onClick={() => decide('undo')}>Undo</button>}
    <details><summary className="cursor-pointer underline">Why this match?</summary>
      <p>{state === 'auto' ? 'Independent verified identifiers agree for these dates in the local test. ' + group.reasons.join(' and ')
        : 'The case lists a shared name. That alone cannot establish identity. Repeated exports add no independent support.'}</p>
      {['same','different','other'].includes(state) && <p>A case reviewer made this decision. The originals retain their recorded names.</p>}
    </details>
  </div>;
}

function useReview(caseId, collectionId) {
  const { getAccessToken } = useEvidenceAuth();
  const [view, setView] = useState({});
  const current = useRef(null);
  const load = useCallback(async (body, original, apply) => {
    current.current?.abort();
    const controller = new AbortController();
    current.current = controller;
    const { signal } = controller;
    const timer = setTimeout(() => {
      controller.abort();
      setView({ error: 'Review timed out. Refresh to check the latest decision.' });
    }, 30000);
    signal.addEventListener('abort', () => clearTimeout(timer));
    setView({ busy: true });
    try {
      const token = await getAccessToken();
      if (signal.aborted) return;
      const options = { token, signal };
      if (apply) {
        const { data } = await evidenceApi.rerunChangedAnswer(caseId, collectionId, apply, options, true);
        if (!signal.aborted) setView({ saved: data.conversation_id });
        return;
      }
      const response = original ? await evidenceApi.getSavedCount(caseId, collectionId, { original }, options)
        : collectionId ? await evidenceApi.resolveIdentity(caseId, collectionId, body, options)
          : await evidenceApi.deferredIdentities(caseId, options);
      if (!signal.aborted) setView(original ? { original: response.data.source.text } : { data: response.data });
    } catch (error) {
      if (!signal.aborted) setView({ error: error.status === 409 ? 'This review changed. Refresh before deciding.'
        : 'Could not verify this review. Check your access and refresh.' });
    } finally {
      clearTimeout(timer);
    }
  }, [caseId, collectionId, getAccessToken]);
  useEffect(() => {
    load();
    return () => current.current?.abort();
  }, [load]);
  return [view, load];
}

export default function IdentityResolution({ caseId, collectionId, inbox = false, onSaved }) {
  const [{ data, original, error, busy, saved }, load] = useReview(caseId, collectionId);
  if (saved) return <button className={button} onClick={() => onSaved(saved)}>Open corrected answer</button>;
  if (busy) return <p role="status">Checking AppClose evidence…</p>;
  if (error || original) return <div>
    {error ? <p role="alert">{error}</p> : <pre className="whitespace-pre-wrap">{original}</pre>}
    <button className={button} onClick={() => load()}>Refresh review</button>
  </div>;
  if (!data?.groups.length) return data?.limited ? <p>Possible matches are on hold for identity review.</p> : null;
  return <section aria-label="Current count" className="mb-3 space-y-3 rounded-lg border border-sky-400 p-4">
    <h3 className="font-semibold">Current count · {data.active.records} outgoing records</h3>
    <p>{data.evidence.actor} → {data.evidence.recipient} · {data.active.calls} calls and {data.active.messages} messages
      on {data.active.days} active days. Several records can belong to one conversation.</p>
    <p>Original count {data.evidence.baseline.records} plus {data.added.records} from AppClose. The saved answer stays unchanged.</p>
    {data.evidence.partial && <p>The saved count has exclusions. Those limits still apply.</p>}
    {data.groups.map(g => <Period key={g.token} group={g} data={data} inbox={inbox}
      decide={(choice, person) => load({ token: g.token, choice, person })} />)}
    {data.delta?.token && onSaved && <div className="space-y-2">
      <p>{data.delta.added} added · {data.delta.removed} removed. Save a new answer with its own citations.</p>
      <button className={button} onClick={() => load(undefined, undefined, data.delta.token)}>Apply and recount</button>
    </div>}
    <IdentityImpact caseId={caseId} collectionId={collectionId} label="Review evidence"
      openSaved={ref => load(undefined, ref)} button={button} />
  </section>;
}

export function DeferredIdentities({ caseId }) {
  const [{ data, error }, load] = useReview(caseId);
  const [key, setKey] = useState(null);
  if (error) return <button className={button} onClick={() => load()}>Refresh deferred reviews</button>;
  if (!data?.collections.length) return null;
  return <section aria-label="Evidence Health · Deferred reviews" className="mb-4 space-y-2 rounded-lg border p-4">
    <h2 className="font-semibold">Evidence Health · Deferred identity reviews</h2>
    {data.collections.map((id, i) => <button key={id} className={button}
      onClick={() => { if (key === id) load(); setKey(key === id ? null : id); }}>
      {key === id ? 'Close review' : 'Review AppClose match ' + (i + 1)}</button>)}
    {key && <IdentityResolution key={key} caseId={caseId} collectionId={key} inbox />}
  </section>;
}
