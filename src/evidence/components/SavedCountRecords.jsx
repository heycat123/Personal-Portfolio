import { useEffect, useState } from 'react';
import { useEvidenceAuth } from '../context/AuthContext';
import { evidenceApi } from '../services/evidenceApi';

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

// Start the deadline before sign-in. An unresponsive identity provider must also be retryable.
function loadEvidence(getToken, request, success, fail) {
  const controller = new AbortController();
  const { signal } = controller;
  const timer = setTimeout(() => {
    controller.abort();
    fail('This took too long. Check your connection and try again.');
  }, 15000);
  Promise.resolve().then(getToken).then(token => {
    if (!signal.aborted) return request({ token, signal });
  }).then(result => {
    if (!signal.aborted) success(result?.data);
  }).catch(error => {
    if (!signal.aborted) fail(error.status === 404
      ? 'This evidence is no longer available to you.'
      : 'We could not load the evidence. Please try again.');
  }).finally(() => clearTimeout(timer));
  return () => { clearTimeout(timer); controller.abort(); };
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
        && (subset === 'all' || subset === item.kind + 's')
        && ['date', 'sender', 'recipient'].every(key => typeof item[key] === 'string')
        && Array.isArray(item.originals) && item.originals.length && item.originals.every(ref => ref?.raw_anchor_id)));
}

export default function SavedCountRecords({ caseId, citation }) {
  const { getAccessToken } = useEvidenceAuth();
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
          <p>From {original.source.sender} to {original.source.recipient}</p>
          {original.source.kind === 'call' && <p>Call outcome · {original.source.outcome}</p>}
          <p className="whitespace-pre-wrap break-words">{original.source.text}</p>
          <p className="break-all text-xs">Export {original.source.source_export_id} · Record {original.source.source_record_id}</p>
        </> : <OriginalRecord text={original.source.text} />}
      </> : original.message ? <div role="alert">{original.message}{' '}
        <button className={button} onClick={() => setOriginal({ ref, retry: (retry || 0) + 1 })}>Retry</button>
      </div> : <p>Opening original…</p>}
    </section>;
  }

  return <section className="space-y-4 text-sm text-gray-800 dark:text-gray-200">
    {totals && <h3 className="font-semibold">{totals.calls} calls + {totals.messages} messages = {totals.all} records</h3>}
    <p>We counted each outgoing record once, including replies and unanswered calls. Copies of the same record share one entry.</p>
    <div className="flex gap-2">
      {['all', 'calls', 'messages'].map(value => <button key={value} className={button}
        aria-pressed={subset === value} onClick={() => navigate(value, [0])}>
        {value === 'all' ? 'All' : value === 'calls' ? 'Calls' : 'Messages'}{totals && ' (' + totals[value] + ')'}
      </button>)}
    </div>
    {error ? <div role="alert">{error}{' '}
      <button className={button} onClick={() => { setError(false); setAttempt(n => n + 1); }}>Retry</button>
    </div> : !page ? <p>Loading records…</p> : <>
      {!page.complete && <p>Partial count. Some records could not be verified.</p>}
      <p>{page.duplicates} duplicate copies grouped. {page.exclusions.unverified ?? page.exclusions.unresolved_participants ?? 0} records could not be verified.</p>
      {!page.items.length && <p>No matching records on this page.</p>}
      {page.items.map((item, index) => item.status === 'unavailable'
        ? <p key={index}>This record is no longer available.</p>
        : <article className="space-y-1 border-t py-3" key={item.event_id}>
          <h4 className="font-semibold">{item.date} · {item.kind === 'call' ? 'Call' : 'Message'}</h4>
          <p>From {item.sender} to {item.recipient}</p>
          {item.outcome && <p>Call outcome · {item.outcome}</p>}
          {item.originals.map((ref, position) => <button key={ref.raw_anchor_id} className={button}
            onClick={() => setOriginal({ ref })}>Open original {item.originals.length > 1 ? position + 1 : ''}</button>)}
        </article>)}
      <div className="flex justify-between">
        <button className={button} disabled={pages.length === 1} onClick={() => navigate(subset, pages.slice(0, -1))}>Previous</button>
        <button className={button} disabled={page.next_start == null} onClick={() => navigate(subset, [...pages, page.next_start])}>Next</button>
      </div>
    </>}
  </section>;
}
