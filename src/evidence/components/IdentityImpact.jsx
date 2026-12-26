import ConversationRoles from './ConversationRoles';
import { useEffect, useRef, useState } from 'react';
import { useEvidenceAuth } from '../context/AuthContext';
import { evidenceApi } from '../services/evidenceApi';

function Totals({ label, value }) {
  return <div className="rounded-lg border p-3">
    <h5 className="font-medium">{label}</h5>
    <strong className="text-xl">{value.records} records</strong>
    <p>{value.calls} calls · {value.messages} messages · {value.days} active days</p>
  </div>;
}

function Match({ data, match, openSaved, openFile, button }) {
  const [filter, setFilter] = useState('forward');
  const [limit, setLimit] = useState(15);
  const before = match.side === 'sender' ? data.actor : data.recipient;
  const from = match.side === 'sender' ? match.candidate : data.actor;
  const to = match.side === 'recipient' ? match.candidate : data.recipient;
  const excluded = match.entries.filter(e => e.excluded_call);
  const groups = [
    ...(excluded.length ? [['calls', 'Excluded calls', e => e.excluded_call]] : []),
    ['forward', match.confirmed_calls ? 'Included' : 'Would add', e => !e.reasons.length && e.direction === 'forward'],
    ['reverse', 'Reverse direction', e => !e.reasons.length && e.direction === 'reverse'],
    ['held', 'Needs review', e => e.reasons.length],
    ['overlap', 'Overlap', e => e.copies > 0 || e.reasons.includes('possible repeated record')],
  ];
  const rows = match.entries.filter(groups.find(g => g[0] === filter)[2]);
  return <div className="space-y-3 border-t pt-3">
    <h4 className="font-semibold">{before} and {match.candidate}</h4>
    {excluded.length > 0 && <div className="space-y-1 rounded-lg border p-3">
      <button className={button} onClick={() => { setFilter('calls'); setLimit(15); }}>
        Review {excluded.length} excluded call {excluded.length === 1 ? 'entry' : 'entries'}
      </button>
      <p>The export does not name the recipient for these calls by {from}.
        Ring time measures waiting. A duration alone cannot tell us who answered.</p>
      {excluded.some(e => !e.zone) && <p>For entries without a time zone, request a detailed AppClose export with UTC call history.</p>}
    </div>}
    <p>Both person records list “{match.shared.join('”, “')}”. A shared name alone cannot establish identity.
      The case lists them separately. Repeated exports add no independent support.</p>
    <div className="grid gap-2 sm:grid-cols-2">
      <div><strong>Saved answer</strong><p>{data.actor} → {data.recipient}</p>
        <button className={button} onClick={() => openSaved(data.original)}>Open saved original</button></div>
      <div><strong>AppClose</strong><p>{from} → {to}</p>
        <p>See PDF pages below. The name index itself has no verified page here.</p></div>
    </div>
    {match.blocked && <p role="alert">An existing decision or ambiguous participant needs review. Additions are on hold.</p>}
    <div className="grid gap-2 sm:grid-cols-2">
      <Totals label="Original count" value={data.baseline} />
      <Totals label={match.confirmed_calls ? 'Saved recount' : 'If linked'} value={match.projected} />
    </div>
    <p>Saved sources · {data.channels.map(c =>
      `${c.platform === 'sms' ? 'Phone' : c.platform === 'whatsapp' ? 'WhatsApp' : c.platform} · ${c.records} ${c.kind === 'call' ? 'calls' : 'messages'}`).join(' / ')}</p>
    <p><strong>{match.confirmed_calls ? 'AppClose contributed' : 'AppClose would add'} {match.added.records} records</strong> · {match.added.calls} calls and {match.added.messages} messages
      on {match.added.days} verified activity days. {match.projected.days - data.baseline.days} new verified days.
      {match.uncertain_included > 0 && <> {match.uncertain_included} included records have an uncertain UTC day.</>}</p>
    <p>Other direction, excluded · {match.reverse.calls} calls and {match.reverse.messages} messages on {match.reverse.days} active days.</p>
    <p>Held out for {from} · {match.uncertain_time} records without a verified time zone and {match.missing_peer} without a verified recipient.</p>
    <p>{match.overlap} likely repeat copies grouped after checking the conversation, time and original evidence.
      Missing time zones remain unverified. Calls with an unconfirmed recipient stay out of the count.</p>
    <div className="flex flex-wrap gap-1">{groups.map(([id, label, test]) =>
      <button key={id} className={button + ' aria-pressed:font-bold'} aria-pressed={filter === id}
        onClick={() => { setFilter(id); setLimit(15); }}>{label} ({match.entries.filter(test).length})</button>)}</div>
    {!rows.length && <p>No records in this group for the selected period.</p>}
    {rows.slice(0, limit).map((entry, i) => <div key={i} className="space-y-1 border-t py-2">
      <p>{entry.date} {entry.time} {entry.zone || '(zone unknown)'} · {entry.kind} · {entry.sender} → {entry.recipient || 'Unknown recipient'}</p>
      <ConversationRoles roles={entry.roles} digest={data.files[entry.references[0].file]?.digest} />
      {entry.kind === 'call' && entry.reported_outcome && <p>Reported status · {entry.reported_outcome}</p>}
      {entry.excluded_call && <p className="font-medium">{entry.excluded_call}</p>}
      {entry.call_review && match.confirmed_calls && <p>Recipient confirmed by reviewer</p>}
      {entry.reasons.length > 0 && <p>Excluded · {entry.reasons.join(', ')}</p>}
      {entry.copies > 0 && <p>Likely overlap · kept once with all sources</p>}
      {entry.references.map((ref, j) => <button key={j} className="block break-all text-left underline"
        onClick={() => openFile(data.files[ref.file], ref.page)}>
        {data.files[ref.file].name} · p. {ref.page}{ref.end !== ref.page && '–' + ref.end} · entry {ref.entry}
      </button>)}
    </div>)}
    {rows.length > limit && <button className={button} onClick={() => setLimit(limit + 15)}>Show more records</button>}
  </div>;
}

export default function IdentityImpact({ caseId, collectionId, openSaved, button, label, onSaved }) {
  const [review, setReview] = useState(null);
  const group = review?.groups?.[0];
  const delta = review?.delta;
  const preview = review?.call_preview;
  const first = preview?.calls?.[0];
  const proposal = group?.state === 'same' && preview?.delta?.token && preview.delta.call_outcomes
    && first?.recipient && first.sender && Array.isArray(preview.calls)
    && preview.calls.every(call => call?.recipient === first.recipient && call.sender === first.sender
      && call.call_review?.peer === first.recipient && Number.isInteger(call.call_review.ring_seconds)
      && Array.isArray(call.references) && call.references.length === 2
      && call.references.every(ref => review.evidence?.files?.[ref?.file])) ? preview : null;
  const decide = choice => request(null, null, { choice, token: choice === 'apply' ? delta.token : group.token });
  const { getAccessToken } = useEvidenceAuth();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const pending = useRef(null);
  useEffect(() => () => pending.current?.abort(), []);

  async function request(file, page, action) {
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setError('');
    const timer = setTimeout(() => {
      if (controller.signal.aborted) return;
      controller.abort();
      setBusy(false);
      setData(null);
      setError('The check timed out. Please try again.');
    }, 30000);
    try {
      const token = await getAccessToken();
      const options = { token, signal: controller.signal };
      if (controller.signal.aborted) return;
      if (file) {
        const { blob } = await evidenceApi.integrationOriginal(caseId, file, options);
        if (controller.signal.aborted) return;
        if (!blob || !blob.size) throw new Error('No original');
        const url = URL.createObjectURL(new Blob([blob], { type: 'application/pdf' }));
        const link = document.createElement('a');
        link.href = url + '#page=' + page;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 60000);
      } else if (onSaved) {
        const response = await evidenceApi.manualIdentity(caseId, collectionId, action, options);
        if (controller.signal.aborted) return;
        if (action?.choice === 'confirm_calls' && !response.data?.conversation_id) {
          throw new Error('Missing recount receipt');
        }
        setReview(response.data);
        setData(response.data.evidence || null);
      } else {
        const response = await evidenceApi.getIdentityImpact(caseId, collectionId, options);
        if (!controller.signal.aborted) setData(response.data);
      }
    } catch (err) {
      if (!controller.signal.aborted) {
        setData(null);
        setError(err.status === 409 ? 'This count or source needs further review before comparison.'
          : 'Preview unavailable. Check access and try again.');
      }
    } finally {
      clearTimeout(timer);
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  if (review?.latest_chat) return <div role="status" className="space-y-2 rounded-lg border p-3">
    <p>A newer answer exists for this question. Review the names there.</p>
    <button className={button} onClick={() => onSaved(review.latest_chat)}>Open latest answer</button>
  </div>;

  if (review?.conversation_id) return <div role="status" className="space-y-2 rounded-lg border p-3">
    <p>Recount saved in a new chat. This answer is unchanged.</p>
    <button className={button} onClick={() => onSaved(review.conversation_id)}>Open corrected answer</button>
  </div>;

  return <section aria-label="Identity impact" className="space-y-2 rounded-lg border p-3">
    <button className={button} disabled={busy} onClick={() => data ? setData(null) : request()}>
      {busy ? 'Checking evidence…' : data ? 'Close preview' : label || 'Preview possible AppClose matches'}
    </button>
    {error && <p role="alert">{error}</p>}
    {data && (!data.matches.length ? <p>No comparable names in the available AppClose originals.</p> : <>
      <p>{data.start} – {data.end} (UTC) · {group
        ? 'Your decision applies only to this pair of participants, period and these exports. Saved answers stay unchanged.'
        : 'Preview only. No identity or count changes.'}</p>
      {group && <div className="space-y-2 rounded-lg border p-3">
        <h4 className="font-semibold">Are {review.original_name} and {review.candidate} the same person?</h4>
        <p>Choose to save your decision. You can undo it here.</p>
        <div className="flex flex-wrap gap-2">
          <button className={button} disabled={busy || group.state === 'same'} onClick={() => decide('same')}>Same person</button>
          <button className={button} disabled={busy || group.state === 'different'} onClick={() => decide('different')}>Different people</button>
          {['same', 'different'].includes(group.state) &&
            <button className={button} disabled={busy} onClick={() => decide('undo')}>Undo decision</button>}
        </div>
        <p role="status">{{ same: 'Saved as the same person.', different: 'Saved as different people.', undo: 'Decision withdrawn.' }[group.state]}</p>
        {proposal && <div className="space-y-2 rounded-lg border p-3">
          <h5 className="font-semibold">Were these {proposal.calls.length} unanswered calls from {proposal.calls[0].sender} to {proposal.calls[0].recipient}?</h5>
          <p>AppClose omits the recipient. Chat and call history agree on the caller, time and ringing duration.
            The caller cancelled while ringing. This does not mean the recipient declined.</p>
          <details>
            <summary className="cursor-pointer">Review calls and original pages</summary>
            {proposal.calls.map(call => <div key={JSON.stringify(call.references)} className="border-t py-2">
              <p>{call.date} {call.time} UTC · Proposed recipient {call.recipient} · Rang for {call.call_review.ring_seconds}s</p>
              {call.references.map(ref => <button key={JSON.stringify(ref)} disabled={busy}
                className="block text-left underline" onClick={() => request(data.files[ref.file], ref.page)}>
                {data.files[ref.file].name} · p. {ref.page} · entry {ref.entry}
              </button>)}
            </div>)}
          </details>
          <p>With confirmation · {proposal.delta.previous} → {proposal.delta.current} records · {proposal.delta.call_outcomes.unanswered} unanswered calls in total</p>
          <button className={button} disabled={busy} onClick={() => request(null, null,
            { choice: 'confirm_calls', token: proposal.delta.token })}>Confirm recipient and save recount</button>
          <p>If unsure, leave these calls out. Your saved answer stays unchanged.</p>
        </div>}
        {delta?.token ? <>
          <p>{delta.previous} → {delta.current} records · {delta.added} added · {delta.removed} removed</p>
          {delta.additional_sources > 0 && <p>Additional original references · {delta.additional_sources}</p>}
          {delta.changed > 0 && <p>Updated call outcomes · {delta.changed}</p>}
          {delta.call_outcomes && <p>Calls after recount · {delta.call_outcomes.answered} answered · {delta.call_outcomes.unanswered} unanswered or missed · {delta.call_outcomes.failed || 0} failed · {delta.call_outcomes.unknown} unknown</p>}
          <p>{proposal ? 'Save without the calls awaiting confirmation.' : 'Save the recount as a new chat.'}</p>
          <button className={button} disabled={busy} onClick={() => decide('apply')}>Apply and recount</button>
        </> : preview && !proposal ? <p role="alert">Call details are incomplete. Reopen the preview to check them.</p> : delta && !proposal && <p>The records and call outcomes are up to date.</p>}
      </div>}
      {data.partial && <p>The saved count has exclusions. Those limits still apply.</p>}
      {data.matches.map(m => <Match key={m.side + m.candidate} match={m} data={data}
        openSaved={openSaved} openFile={request} button={button} />)}
    </>)}
  </section>;
}
