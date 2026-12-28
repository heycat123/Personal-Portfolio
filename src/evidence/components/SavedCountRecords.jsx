import ConversationReview, { PdfOriginal } from './ConversationReview';
import loadEvidence from './loadEvidence';
import AppCloseDiscovery from './AppCloseDiscovery';
import GroupAudience from './GroupAudience';
import ConversationRoles from './ConversationRoles';
import { useEffect, useRef, useState } from 'react';
import { useEvidenceAuth } from '../context/AuthContext';
import { evidenceApi } from '../services/evidenceApi';

import IdentityImpact from './IdentityImpact';

function OriginalRecord({ text }) {
  let record;
  try {
    record = JSON.parse(text);
  } catch {
    return <pre className="whitespace-pre-wrap break-words">{text}</pre>;
  }
  if (record?.format !== 'communication.v1') return <pre>{text}</pre>;
  return <div className="space-y-3">
    <p>{record.occurred_on} · {record.kind === 'call' ? 'Call' : 'Message'}</p>
    <p>From {record.sender?.name || 'Sender missing in this original'} to {record.recipient?.name || 'Recipient missing in this original'}</p>
    {record.kind === 'call' && <p>Call outcome · {record.outcome || 'unknown'}</p>}
    {record.body && <p className="whitespace-pre-wrap break-words">{record.body}</p>}
    <details><summary>Original record</summary>
      <pre className="whitespace-pre-wrap break-words text-sm">{text}</pre>
    </details>
  </div>;
}

function validPage(data, start, subset) {
  const totals = data?.totals;
  return Array.isArray(data?.items) && typeof data.complete === 'boolean'
    && Number.isInteger(data.duplicates) && data.duplicates >= 0
    && data.exclusions && typeof data.exclusions === 'object' && !Array.isArray(data.exclusions)
    && Object.values(data.exclusions).every(value => Number.isInteger(value) && value >= 0)
    && (data.next_start === null || (Number.isInteger(data.next_start) && data.next_start > start))
    && (totals === undefined || (['calls', 'messages', 'all'].every(key => Number.isInteger(totals?.[key]))
      && totals.calls + totals.messages === totals.all))
    && (start !== 0 || !totals?.[subset] || data.items.length > 0)
    && data.items.every(item => item?.status === 'unavailable'
      || (item?.status === 'available' && item.event_id && ['message', 'call'].includes(item.kind)
        && (['all', 'held'].includes(subset) || subset === item.kind + 's' ||
          (subset === 'uncertain' && item.clock && item.clock.earliest !== item.clock.latest) ||
          (item.kind === 'call' && item.outcome === subset))
        && ['date', 'sender', 'recipient'].every(key => typeof item[key] === 'string')
        && Array.isArray(item.originals) && item.originals.length && item.originals.every(ref => ref?.raw_anchor_id)));
}

function IdentityReview({ reviewOnly, review, caseId, collectionId, onRecount, totals, busy, button, onSkip }) {
  const { getAccessToken } = useEvidenceAuth();
  const [expanded, setExpanded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const pending = useRef(null);
  useEffect(() => () => pending.current?.(), []);

  function decide(decision) {
    if (pending.current || busy) return;
    setSaving(true);
    setError('');
    pending.current = loadEvidence(getAccessToken, options =>
      evidenceApi.reviewCountIdentity(caseId, collectionId, { token: review.token, decision }, options),
    data => {
      if (data?.decision !== decision || !data.question) throw new Error('Unexpected review response');
      pending.current = null;
      setSaving(false);
      onRecount(data.question, totals, decision);
    }, message => {
      pending.current = null;
      setSaving(false);
      setError(message);
    });
  }

  if (review.decision === 'stale') return <p>This match has changed. Recount to check the current records.</p>;
  if (review.decision === 'undo') return <p>This match was undone. Recount to check the current records.</p>;
  const confirmed = review.decision === 'confirm';
  return <section className="space-y-2 rounded border border-sky-500 p-3">
    <h4 className="font-semibold">{confirmed ? 'Previously confirmed match' : 'Possible phone number match'}</h4>
    <p>{review.name} as {review.side} for {review.number}</p>
    {!confirmed && <p>Confirming would add {review.calls} {review.calls === 1 ? 'call' : 'calls'} and {review.messages} {review.messages === 1 ? 'message' : 'messages'} to this count.</p>}
    {!expanded ? <button className={button} onClick={() => setExpanded(true)}>Review evidence</button> : <>
      <p>Contact source: {review.source} / {review.label || 'Unnamed contact'} / {review.number}</p>
      <p>Matching activity from {review.first} through {review.last} (UTC).</p>
      <p>{reviewOnly ? 'This updates the phone match for this case. You can review its effect before rerunning.' :
          'This changes the phone match across this case and runs the original question in a new chat.'}
        Saved answers stay unchanged. Reopen this original count to undo a confirmation.</p>
      <button className={button} disabled={saving || busy} onClick={() => decide(confirmed ? 'undo' : 'confirm')}>
        {saving ? 'Checking match...' : reviewOnly ? (confirmed ? 'Undo match' : 'Confirm match') :
          confirmed ? 'Undo and recalculate' : 'Confirm and recalculate'}
      </button>
    </>}
    {' '}<button className={button} disabled={saving} onClick={onSkip}>Skip</button>
    {error && <p role="alert">{error} Reopen this count to check the decision before trying again.</p>}
  </section>;
}

function AudienceQuestion({ caseId, collectionId }) {
  const { getAccessToken } = useEvidenceAuth();
  const [open, setOpen] = useState(false);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!open) return;
    return loadEvidence(getAccessToken, opts => evidenceApi.countAudience(caseId, collectionId, opts), setData, setError);
  }, [open, caseId, collectionId, getAccessToken]);
  return <div>
    <button className="rounded border px-3 py-1" aria-expanded={open} onClick={() => { setOpen(!open); setError(''); setData(null); }}>
      {open ? 'Close group comparison' : 'Which messages were private or sent to a group?'}
    </button>
    {open && (error ? <p role="alert">{error}</p> : data ?
      <GroupAudience data={data} source={n => <PdfOriginal source={{ caseId, file: data.file, page: n }} />} />
      : <p>Checking the selected export…</p>)}
  </div>;
}

export default function SavedCountRecords({ caseId, citation, onRecount, onSaved, busy, reviewOnly = false }) {
  const { getAccessToken } = useEvidenceAuth();
  const [skipped, setSkipped] = useState(false);
  const [subset, setSubset] = useState(citation.subset);
  const [pages, setPages] = useState([0]);
  const [page, setPage] = useState(null);
  const [original, setOriginal] = useState(null);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [totals, setTotals] = useState(citation.totals);
  const start = pages[pages.length - 1];

  function navigate(records, nextPages) {
    if (records === subset && nextPages[nextPages.length - 1] === start) return;
    setPage(null);
    setError(false);
    setSubset(records);
    setPages(nextPages);
  }

  useEffect(() => loadEvidence(getAccessToken,
    options => evidenceApi.getSavedCount(caseId, citation.collection_id, { subset, start }, options),
    data => {
      if (!validPage(data, start, subset)) throw new Error('Invalid page');
      if (data.totals) setTotals(data.totals);
      setPage(data);
    }, setError), [caseId, citation.collection_id, subset, start, getAccessToken, attempt]);

  const ref = original?.ref;
  const retry = original?.retry;
  useEffect(() => {
    if (!ref) return undefined;
    return loadEvidence(getAccessToken, options => ref.collection_id
      ? evidenceApi.getSavedCount(caseId, ref.collection_id, { original: ref.raw_anchor_id }, options)
      : evidenceApi.getQuerySource(caseId, ref.raw_anchor_id, ref.source_text_hash, [], options),
    data => {
      if (typeof data?.source?.text !== 'string' || (ref.collection_id && !data.source.source_record_id)) {
        throw new Error('Invalid original');
      }
      setOriginal({ source: data.source });
    }, message => setOriginal({ ref, retry, message }));
  }, [caseId, ref, getAccessToken, retry]);

  const button = 'rounded border px-3 py-1 text-sm hover:bg-sky-100 dark:hover:bg-sky-900 disabled:opacity-40';
  if (original) {
    return <section className="space-y-3">
      <button className={button} onClick={() => setOriginal(null)}>Back to records</button>
      {original.source ? <>
        <h3>{original.source.citation_pointer}</h3>
        {original.source.source_record_id ? <>
          {original.source.reviewed_name && <p>Confirmed {original.source.reviewed_side} match: {original.source.reviewed_name}</p>}
          <p>From {original.source.sender} to {original.source.recipient || 'unverified recipient'}</p>
          {original.source.stamp && <p>{original.source.stamp.replace('T', ' ')} {original.source.zone || '(time zone unknown)'}</p>}
          <AppCloseDiscovery data={original.source.discovery} key={original.source.file?.digest}
            source={n => <PdfOriginal source={{ ...original.source, caseId, page: n }} />} />
          <ConversationRoles roles={original.source.roles} digest={original.source.file?.digest} confirmed={!!original.source.confirmed_recipient} />
          {original.source.confirmed_recipient && <p>Recipient confirmed by the reviewer. AppClose omitted the recipient.</p>}
          {original.source.kind === 'call' && <>
            <p>Call outcome · {original.source.outcome}</p>
            {original.source.occurrence?.timing?.duration && <p>Reported duration · {original.source.occurrence.timing.duration}</p>}
            {original.source.occurrence?.timing?.ring && <p>Ring wait · {original.source.occurrence.timing.ring}</p>}
          </>}
          {original.source.section && <h4 className="font-semibold">{original.source.section}</h4>}
          <p className="whitespace-pre-wrap break-words">{original.source.text}</p>
          {original.source.file && <PdfOriginal source={{ ...original.source, caseId }} />}
          <p className="break-all text-xs">Export {original.source.source_export_id} · Record {original.source.source_record_id}</p>
        </> : <OriginalRecord text={original.source.text} />}
      </> : original.message ? <div role="alert">{original.message}{' '}
        <button className={button} onClick={() => setOriginal({ ref, retry: (retry || 0) + 1 })}>Retry</button>
      </div> : <p>Opening original…</p>}
    </section>;
  }

  return <section className="space-y-4 text-sm text-gray-800 dark:text-gray-200">
    {!reviewOnly && page?.conversation_review && onSaved && <ConversationReview key={caseId + ':' + citation.collection_id}
      caseId={caseId} collectionId={citation.collection_id} button={button} onSaved={onSaved} />}
    {!reviewOnly && page?.audience_available && <AudienceQuestion key={caseId + citation.collection_id} caseId={caseId} collectionId={citation.collection_id} />}
    {totals && <h3 className="font-semibold">{totals.calls} calls + {totals.messages} messages = {totals.all} records</h3>}
    <p>We counted each outgoing record once, including replies and unanswered calls. Copies of the same record share one entry.</p>
    <div className="flex flex-wrap gap-2">
      {['all', 'calls', 'messages'].map(value => <button key={value} className={button}
        aria-pressed={subset === value} onClick={() => navigate(value, [0])}>
        {value === 'all' ? 'All' : value === 'calls' ? 'Calls' : 'Messages'}{totals && ' (' + totals[value] + ')'}
      </button>)}
    </div>
    {page?.subtotals && <div className="flex flex-wrap gap-2" aria-label="Saved subsets">
      {Object.entries({ answered: 'Answered', unanswered: 'Unanswered or missed', failed: 'Failed',
        unknown: 'Outcome unknown', uncertain: 'UTC day uncertain', held: 'Held for review' })
        .filter(([id]) => page.subtotals[id] > 0).map(([id, label]) =>
          <button key={id} className={button} aria-pressed={subset === id} onClick={() => navigate(id, [0])}>
            {label} ({page.subtotals[id]})</button>)}
    </div>}
    {subset === 'held' && <p>These records are excluded from the total. Check the reason and original for each.</p>}
    {error ? <div role="alert">{error}{' '}
      <button className={button} onClick={() => { setError(false); setAttempt(n => n + 1); }}>Retry</button>
    </div> : !page ? <p>Loading records…</p> : <>
      {!reviewOnly && (!page.identity_recount || (page.manual_review && onSaved)) && page.totals && start === 0 &&
        <IdentityImpact onSaved={page.manual_review ? onSaved : undefined}
          label={page.identity_recount ? 'Review AppClose decision' : undefined} key={caseId + ':' + citation.collection_id} caseId={caseId}
          collectionId={citation.collection_id} button={button}
          openSaved={hash => setOriginal({ ref: { collection_id: citation.collection_id, raw_anchor_id: hash } })} />}
      {!skipped && page.identity_review && onRecount && page.totals &&
        <IdentityReview reviewOnly={reviewOnly} review={page.identity_review} caseId={caseId} collectionId={citation.collection_id}
          onRecount={onRecount} totals={page.totals} busy={busy} button={button} onSkip={() => setSkipped(true)} />}
      {!page.complete && <p>{page.exclusion_note || 'This saved count is partial.'}</p>}
      {page.duplicates > 0 && <p>Duplicate copies grouped: {page.duplicates}</p>}
      {!reviewOnly && onRecount && typeof page.recount_question === 'string' && page.recount_question && page.totals &&
        <details className="rounded border p-3">
          <summary className="cursor-pointer font-semibold">Has the evidence changed?</summary>
          <p className="my-2">Run the original question against the current case records. This keeps the saved answer and its sources unchanged.</p>
          <blockquote className="mb-2 break-words">{page.recount_question}</blockquote>
          <button className={button} disabled={busy} onClick={() => onRecount(page.recount_question, page.totals)}>
            Recount in a new chat
          </button>
        </details>}
      {!page.items.length && <p>No matching records on this page.</p>}
      {page.items.map((item, index) => item.status === 'unavailable'
        ? <p key={index}>This record is no longer available.</p>
        : <article className="space-y-1 border-t py-3" key={item.event_id}>
          {item.appclose && <p>AppClose</p>}
          <h4 className="font-semibold">{item.clock?.original ?
            item.clock.original.replace('T', ' ') + ' ' + (item.clock.zone || '(original clock, zone unknown)') : item.date} · {item.kind === 'call' ? 'Call' : 'Message'}</h4>
          <p>From {item.sender} to {item.recipient}</p>
          {item.reasons?.length > 0 && <p>Held · {item.reasons.join(' · ')}</p>}
          {item.outcome && <p>Call outcome · {item.outcome}</p>}
          {item.confirmed_recipient && <p>Recipient confirmed by the reviewer{Number.isInteger(item.ring_seconds) && <> · Rang for {item.ring_seconds}s</>} · Cancelled by caller</p>}
          {item.originals.map((ref, position) => <button key={ref.raw_anchor_id} className={button}
            onClick={() => setOriginal({ ref })}>Open original {item.originals.length > 1 ? position + 1 : ''}
              {ref.section && <span> · {ref.section} · page {ref.page}, entry {ref.entry}</span>}</button>)}
        </article>)}
      <div className="flex justify-between">
        <button className={button} disabled={pages.length === 1} onClick={() => navigate(subset, pages.slice(0, -1))}>Previous</button>
        <button className={button} disabled={page.next_start == null} onClick={() => navigate(subset, [...pages, page.next_start])}>Next</button>
      </div>
    </>}
  </section>;
}
