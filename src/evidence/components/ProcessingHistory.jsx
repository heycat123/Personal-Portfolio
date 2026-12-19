import { useEffect, useState } from 'react';
import { evidenceApi } from '../services/evidenceApi';
import { useEvidenceAuth } from '../context/AuthContext';

const names = { provider_rollback: 'Provider rollback', backup: 'Phone backup indexing', provider: 'Provider identification', communications: 'Communication extraction' };
const states = { missing: 'No history recorded', current: 'Current', outdated: 'Outdated',
  failed: 'Failed', unresolved: 'Needs review', accepted: 'Accepted', confirmed: 'User confirmed' };
const results = { whatsapp: 'WhatsApp', backup: 'Phone backup', reverted: 'Rolled back', deferred: 'Review later', indexed: 'Entries indexed', appclose: 'AppClose', unreadable: 'Could not read file', protected: 'Locked PDF', limit: 'Inspection limit', conflict: 'Conflicting formats', unsupported: 'Unsupported format', unknown: 'Provider unclear',
  failed: 'Processing failed', unavailable: 'Original unavailable', processed: 'Entries read', review: 'Entries need review' };

function HistoryDetails({ caseId, file }) {
  const { getAccessToken } = useEvidenceAuth();
  const [data, setData] = useState(null);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const timeout = setTimeout(() => { controller.abort(); setData(false); }, 20000);
    async function load() {
      try {
        const token = await getAccessToken();
        const response = await evidenceApi.integrationHistory(caseId, file, { token, signal: controller.signal });
        if (!controller.signal.aborted) setData(response.data);
      } catch {
        if (!controller.signal.aborted) setData(false);
      } finally {
        clearTimeout(timeout);
      }
    }
    load();
    return () => { clearTimeout(timeout); controller.abort(); };
  }, [caseId, file, getAccessToken, retry]);
  if (data === null) return <p role="status">Loading history…</p>;
  if (!data) return <p role="alert">History unavailable. <button className="underline" onClick={() => {
    setData(null);
    setRetry(n => n + 1);
  }}>Retry</button></p>;
  return <div className="mt-2 space-y-3 border-l-2 border-blue-300 pl-4">
    {!data.history_schema && <p>Version tracking is unavailable for this store.</p>}
    {file.methods.includes('Google Drive') && <p>Drive revision · {data.drive_revision || 'Unknown'}</p>}
    {!data.events.length && <p>Earlier processing may have occurred. No versioned results were saved.</p>}
    {Object.entries(data.stages).map(([key, stage]) => <div key={key}>
      <p><strong>{names[key] || key}</strong> · {stage.needs_review ? 'Entries need review' : states[stage.status]}</p>
      {stage.needs_review && <p>Version · {states[stage.status]}</p>}
      {stage.accepted && <p>Accepted result · {results[stage.accepted.result_code] || stage.accepted.result_code} · v{stage.accepted.implementation}</p>}
      {stage.status === 'outdated' && <p>Current version · {stage.current_implementation} · {stage.current_configuration}</p>}
      {stage.accepted && stage.latest_attempt?.outcome !== 'accepted' &&
        <p>Latest attempt · {states[stage.latest_attempt.outcome]}. The prior result is preserved.</p>}
      {stage.confirmed && <p>User confirmed · {results[stage.confirmed.result_code] || stage.confirmed.result_code} · v{stage.confirmed.implementation}</p>}
    </div>)}
    <p className="break-all text-xs">Original SHA-256 · {data.digest}</p>
    {data.events.length > 0 && <ol className="space-y-2">
      {data.events.map(event => <li key={event.event_id} className="border-t border-slate-200 pt-2 dark:border-slate-700">
        <p>{new Date(event.recorded_at).toLocaleString()} · {names[event.stage]} · {event.reversed ? 'Reverted' : states[event.outcome]} · {results[event.result_code] || event.result_code}</p>
        {event.provider_update && event.stage === 'provider' && event.result_code === 'appclose' &&
          <p>Unknown provider → AppClose. The export heading, generation line and page numbering matched AppClose.
            Only the label changed. The original, delivery history, saved counts and citations stayed the same.</p>}
        {event.provider_update && event.stage === 'provider_rollback' &&
          <p>AppClose label rolled back. The earlier unknown status applies unless you confirmed a provider.
            Saved answers and originals stayed the same.</p>}
        <p>Stage v{event.implementation} · Configuration {event.configuration}</p>
        <p>Application {event.application_release || 'unknown'} · History schema {event.history_schema}</p>
      </li>)}
    </ol>}
  </div>;
}

export default function ProcessingHistory({ file, caseId }) {
  const [open, setOpen] = useState(false);
  if (!file.digest || file.state === 'linked') return null;
  return <details className="text-sm" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary className="cursor-pointer font-medium text-blue-800 dark:text-blue-200">Processing history</summary>
    {open && <HistoryDetails key={file.digest} file={file} caseId={caseId} />}
  </details>;
}
