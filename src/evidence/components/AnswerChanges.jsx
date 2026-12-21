import { useRef, useState } from 'react';
import { useEvidenceAuth } from '../context/AuthContext';
import { evidenceApi } from '../services/evidenceApi';
import SavedCountRecords from './SavedCountRecords';

const button = 'rounded-lg border border-slate-400 px-3 py-2 text-sm disabled:opacity-50';
const action = 'rounded-lg bg-blue-700 px-3 py-2 text-sm text-white disabled:opacity-50';

function SavedAnswer({ answer, caseId, refresh, busy, latest }) {
  const [open, setOpen] = useState(false);
  return <div className="space-y-3 border-t pt-3">
    <button className={button} aria-expanded={open} onClick={() => setOpen(!open)}>
      {latest ? 'Latest answer' : 'Earlier answer'} · {new Date(answer.created_at).toLocaleString()}
    </button>
    {open && <>
      <p className="whitespace-pre-wrap">{answer.answer.replace(/\[E\d+\]/g, '')}</p>
      <SavedCountRecords caseId={caseId} reviewOnly busy={busy} onRecount={latest ? refresh : undefined}
        citation={{ collection_id: answer.collection_id, subset: 'all' }} />
    </>}
  </div>;
}

export default function AnswerChanges({ caseId }) {
  const { getAccessToken } = useEvidenceAuth();
  const [page, setPage] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const active = useRef(false);

  async function check(offset = 0, item = null) {
    if (active.current) return;
    active.current = true;
    setBusy(true);
    setPage(null);
    setError('');
    try {
      const token = await getAccessToken();
      const options = { token, signal: AbortSignal.timeout(30000) };
      if (item) await evidenceApi.rerunChangedAnswer(caseId, item.key, item.delta.token, options, item.delta.identity);
      const { data } = await evidenceApi.checkAnswerChanges(caseId, offset, options);
      setPage({ ...data, offset });
    } catch (error) {
      setError(error.status === 429 ? 'Please wait a minute before checking again.' : 'Could not verify the latest answers. Check again before trying another recount.');
    } finally {
      active.current = false;
      setBusy(false);
    }
  }

  return <section aria-label="Saved answer changes" className="space-y-3 rounded-xl border p-5">
    <h2 className="text-lg font-semibold">Have my saved counts changed?</h2>
    <p className="text-sm">Compare your saved contact questions with the current index. Checking saves no new answers.</p>
    <button className={button} disabled={busy} onClick={() => check()}>{busy ? 'Checking…' : 'Check saved answers'}</button>
    {error && <p role="alert">{error}</p>}
    {page && <>
      {!page.results.length && <p>No saved standalone contact questions to compare.</p>}
      {page.results.map(item => {
        const delta = item.delta;
        return <div key={item.key} className="space-y-3 border-t pt-4">
          <h3 className="font-semibold">{item.question}</h3>
          {delta?.token ? <div className="rounded-lg bg-sky-50 p-4 dark:bg-sky-950">
            <p>Your saved answer counted {delta.previous}. {delta.identity ? 'With the identity decision the count would be' : 'The index now shows'} {delta.current}.</p>
            <details className="mt-2 space-y-2">
              <summary className="cursor-pointer font-medium">Review changes</summary>
              {delta.reviewed_match && <p>A reviewed phone number match affects this answer.</p>}
              {delta.added > 0 && <p>Newly matching records · {delta.added}</p>}
              {delta.removed > 0 && <p>Records no longer matching · {delta.removed}</p>}
              {delta.changed > 0 && <p>Records with a different date, type or call outcome · {delta.changed}</p>}
              <ul className="list-inside list-disc">
                {delta.details.map((entry, i) => <li key={i}>{entry.action} · {entry.kind} · {entry.date} UTC</li>)}
              </ul>
              {delta.more_details && <p>Showing the first ten changes.</p>}
              <p>{delta.coverage}</p>
              <p>Rerunning saves a separate answer with its own citations. Your earlier answer stays available.</p>
              <button className={action} disabled={busy} onClick={() => check(0, item)}>Rerun question</button>
            </details>
          </div> : <p>{delta?.references_changed ? 'Source references changed. The records counted and their totals are the same.' :
            delta ? 'No verified count change.' :
            'Comparison unavailable. The dates, people or evidence could not be fully verified.'}</p>}
          {item.answers.map((answer, i) => <SavedAnswer key={answer.collection_id} answer={answer}
            latest={i === 0} caseId={caseId} busy={busy} refresh={() => check(page.offset)} />)}
          {item.more_answers && <p>Showing the ten most recent answers. Earlier answers remain in chat history.</p>}
        </div>;
      })}
      {page.offset > 0 && <button className={button} onClick={() => check(page.offset - 5)}>Previous questions</button>}
      {page.more && <button className={button} onClick={() => check(page.offset + 5)}>More questions</button>}
    </>}
  </section>;
}
