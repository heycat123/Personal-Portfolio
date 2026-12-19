import { useState } from 'react';
import { useEvidenceAuth } from '../context/AuthContext';
import { evidenceApi } from '../services/evidenceApi';

const names = { appclose: 'AppClose', whatsapp: 'WhatsApp', backup: 'SMS Backup & Restore' };

export default function FormatReview({ caseId, file, onSaved }) {
  const { getAccessToken } = useEvidenceAuth();
  const [choice, setChoice] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const decision = file.decision;
  if (!decision) return null;
  const confirmed = names[decision.review];

  async function save(value) {
    setBusy(true);
    setError(false);
    try {
      const token = await getAccessToken();
      await evidenceApi.reviewFormat(caseId, file, { choice: value, revision: decision.revision }, { token });
      onSaved(value);
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }

  return <div className="space-y-2 rounded-lg bg-slate-50 p-3 text-sm dark:bg-slate-800">
    <p>{decision.basis}</p>
    {confirmed && <p>Confirmed provider · {confirmed}</p>}
    {decision.conflict && <p role="alert">The detected format differs from the saved choice. Review the original.</p>}
    {decision.review === 'deferred' && <p>Review deferred</p>}
    {file.downloadable && <details>
      <summary className="cursor-pointer font-medium">Review provider</summary>
      <p className="my-2">This changes the receipt label only. The original and communication counts stay the same.</p>
      <div className="flex flex-wrap items-center gap-3">
        <select aria-label="Provider" value={choice} disabled={busy} className="rounded border p-2 dark:bg-slate-900"
          onChange={event => setChoice(event.target.value)}>
          <option value="">Choose a provider</option>
          {Object.entries(names).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </select>
        <button className="rounded bg-blue-700 px-3 py-2 text-white disabled:opacity-50"
          disabled={!choice || busy} onClick={() => save(choice)}>Confirm provider</button>
        {!confirmed && <button className="underline" disabled={busy} onClick={() => save('deferred')}>Review later</button>}
      </div>
      {error && <p role="alert">Could not verify this choice. Refresh and check the original before retrying.</p>}
    </details>}
  </div>;
}
