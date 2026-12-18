import { useCallback, useEffect, useState } from 'react';
import { evidenceApi } from '../services/evidenceApi';

const button = 'rounded border border-blue-300 px-3 py-1 font-medium text-blue-800 dark:text-blue-200 disabled:opacity-50';
const mib = bytes => (bytes / 1048576).toLocaleString(undefined, { maximumFractionDigits: 1 }) + ' MiB';
const active = stage => ['transferring', 'verifying'].includes(stage);

export default function LargeOriginal({ caseId, connection, getAccessToken, file }) {
  const [state, setState] = useState(file);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const [saving, setSaving] = useState(false);
  const [page, setPage] = useState(null);
  const request = useCallback(async (action, options) => evidenceApi.largeOriginal(
    caseId, connection, file.pin, action, { ...options, token: await getAccessToken() }
  ), [caseId, connection, file.pin, getAccessToken]);

  useEffect(() => { setState(file); }, [file]);
  const running = active(state.stage) || pending;
  useEffect(() => {
    if (!running || pending) return;
    let stopped = false;
    let timer;
    async function poll() {
      try {
        const { data } = await request('progress', { signal: AbortSignal.timeout(15000) });
        if (!stopped) {
          setState(data);
          setError('');
        }
      } catch {
        if (!stopped) setError('Progress unavailable. Checking again shortly.');
      }
      if (!stopped) timer = setTimeout(poll, 1500);
    }
    poll();
    return () => { stopped = true; clearTimeout(timer); };
  }, [running, pending, request]);

  async function transfer() {
    setPending(true);
    setError('');
    try {
      const { data } = await request('transfer', { signal: AbortSignal.timeout(60000) });
      setState(data.large);
    } catch (e) {
      const detail = e.payload?.detail;
      setError(typeof detail === 'string' ? detail : 'Refresh to check progress. Reconnect Drive if access expired.');
      try { setState((await request('progress')).data); } catch { /* Keep the last known status. */ }
    } finally { setPending(false); }
  }

  async function cancel() {
    try { setState((await request('cancel/' + encodeURIComponent(state.attempt))).data); }
    catch { setError('Could not confirm cancellation. Refresh to check.'); }
  }

  async function save() {
    setError('');
    setSaving(true);
    try {
      const handle = await window.showSaveFilePicker({ suggestedName: file.name });
      await request('download', { handle });
    } catch (e) {
      if (e.name !== 'AbortError') setError('Could not save the verified original. Check access and free disk space.');
    } finally { setSaving(false); }
  }

  async function browse(offset) {
    setError('');
    try {
      const { data } = await request('entries', { query: { offset } });
      setPage({ offset, rows: data.entries });
    } catch { setError('Could not open these records. Refresh to try again.'); }
  }

  const counts = state.summary?.counts;
  const total = counts && Object.values(counts).reduce((a, b) => a + b, 0);
  return <div className="space-y-2">
    <h3 className="break-all font-semibold">{file.name}</h3>
    <p>{mib(file.size)} · Selected file limit {mib(file.maximum)} · Drive version {file.revision || 'unknown'}</p>
    {error && <p role="alert">{error}</p>}
    {file.reason ? <p>{file.reason}</p> : state.stage === 'ready' ? <>
      <p>Original verified and saved. {state.summary.video ? 'Video has not been transcribed.' : 'Backup entries are indexed by their position in the original.'} This transfer did not change saved counts.</p>
      {window.showSaveFilePicker
        ? <button className={button} disabled={saving} onClick={save}>{saving ? 'Saving…' : 'Download verified original'}</button>
        : <p>Use desktop Chrome or Edge to save this file directly to disk.</p>}
      {counts && <>
        <p>{counts.sms} SMS · {counts.mms} MMS · {counts.call} calls · {counts.omitted} omitted</p>
        {total > 0 && <button className={button} onClick={() => browse(0)}>Browse backup entries</button>}
        {page && <>
          <ol className="max-h-72 overflow-auto">
            {page.rows.map(row => <li key={row.ordinal}>Original entry {row.ordinal} · {row.kind.toUpperCase()} · {row.omission || new Date(Number(row.stamp)).toLocaleString()}</li>)}
          </ol>
          <button className={button} disabled={!page.offset} onClick={() => browse(page.offset - 100)}>Previous</button>
          <button className={button} disabled={page.offset + page.rows.length >= total} onClick={() => browse(page.offset + 100)}>Next</button>
        </>}
      </>}
    </> : running ? <>
      <p role="status">{state.cancelled ? 'Cancelling…' : state.stage === 'verifying' ? 'Verifying saved bytes…' : 'Transferring…'} {mib(state.progress || 0)} of {mib(file.size)}</p>
      <p>You can leave this page and return to check progress. Cancellation takes effect after the current operation.</p>
      <progress value={state.progress || 0} max={file.size} aria-label="File progress" />
      {active(state.stage) && <button className={button} disabled={state.cancelled} onClick={cancel}>Cancel transfer</button>}
    </> : <>
      <p>{file.reuse ? 'A matching copy exists. Verify it for reuse.' : file.historical ? 'Previously imported. Restore the original without repeating the import.' : 'Eligible for a single transfer. No matching original found.'}</p>
      {state.stage !== 'new' && <p>Transfer {state.stage}. No partial original was published.</p>}
      {state.summary?.reason && <p role="alert">{state.summary.reason}</p>}
      {state.abandoned && <button className={button} onClick={cancel}>Clear unfinished transfer</button>}
      <button className={button} onClick={transfer}>{state.stage !== 'new' ? 'Retry from beginning' : file.reuse ? 'Verify existing original' : 'Save this original'}</button>
    </>}
  </div>;
}
