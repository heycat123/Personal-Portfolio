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

export default function SavedCountRecords({ caseId, citation }) {
  const { getAccessToken } = useEvidenceAuth();
  const [subset, setSubset] = useState(citation.subset);
  const [pages, setPages] = useState([0]);
  const [page, setPage] = useState(null);
  const [original, setOriginal] = useState(null);
  const [error, setError] = useState(false);
  const start = pages[pages.length - 1];

  function navigate(records, nextPages) {
    if (records === subset && nextPages[nextPages.length - 1] === start) return;
    setPage(null);
    setError(false);
    setSubset(records);
    setPages(nextPages);
  }

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    getAccessToken()
      .then(token => evidenceApi.getSavedCount(caseId, citation.collection_id, { subset, start }, { token, signal }))
      .then(result => { if (!signal.aborted) setPage(result.data); })
      .catch(() => { if (!signal.aborted) setError(true); });
    return () => controller.abort();
  }, [caseId, citation.collection_id, subset, start, getAccessToken]);

  const ref = original?.ref;
  useEffect(() => {
    if (!ref) return undefined;
    const controller = new AbortController();
    const { signal } = controller;
    getAccessToken()
      .then(token => ref.collection_id
        ? evidenceApi.getSavedCount(caseId, ref.collection_id, { original: ref.raw_anchor_id }, { token, signal })
        : evidenceApi.getQuerySource(caseId, ref.raw_anchor_id, ref.source_text_hash, [], { token, signal }))
      .then(result => { if (!signal.aborted) setOriginal({ source: result.data.source }); })
      .catch(() => { if (!signal.aborted) setOriginal({ unavailable: true }); });
    return () => controller.abort();
  }, [caseId, ref, getAccessToken]);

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
      </> : <p>{original.unavailable ? 'This original is no longer available.' : 'Opening original…'}</p>}
    </section>;
  }

  return <section className="space-y-4 text-sm text-gray-800 dark:text-gray-200">
    <h3 className="font-semibold">How we counted these calls and messages</h3>
    <p>We counted each outgoing record once, including replies and unanswered calls. Copies of the same record share one entry.</p>
    <div className="flex gap-2">
      {['all', 'calls', 'messages'].map(value => <button key={value} className={button}
        aria-pressed={subset === value} onClick={() => navigate(value, [0])}>
        {value === 'all' ? 'All records' : value === 'calls' ? 'Calls' : 'Messages'}
      </button>)}
    </div>
    {error ? <p role="alert">These saved records are unavailable.</p> : !page ? <p>Loading records…</p> : <>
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
