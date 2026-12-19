import { useEffect, useRef, useState } from 'react';
import { useEvidenceAuth } from '../context/AuthContext';
import { evidenceApi } from '../services/evidenceApi';

const scenarios = { provider: 'Provider identification', communications: 'AppClose communication parsing', ui: 'Interface only' };
const groups = { inspect: 'Inspect', current: 'Already current', unrelated: 'Unrelated',
  uncertain: 'Needs review', inaccessible: 'Inaccessible', stale: 'Stale metadata' };
const style = 'rounded-lg border border-slate-300 bg-transparent px-3 py-2 text-sm dark:border-slate-600';
const usd = amount => amount == null ? 'Unknown' : amount.toLocaleString('en-US', {
  style: 'currency', currency: 'USD', maximumFractionDigits: 8 });
const errorText = error => [409, 410, 429].includes(error.status) ? error.message :
  'Preview unavailable. Check your permissions and try again.';

function Estimate({ plan }) {
  const { estimate, limits } = plan;
  const { rates } = estimate;
  return <div className="mt-4 space-y-3 border-t pt-4">
    <h3 className="font-semibold">Simulation · {scenarios[plan.stage]} · {plan.previous_release} → {plan.release}</h3>
    <p>Saved {new Date(plan.created_at).toLocaleString()}{plan.version && ' · Proposed stage v' + plan.version + ' · ' + plan.configuration}</p>
    <div className="grid grid-cols-2 gap-3 rounded-lg bg-slate-50 p-4 dark:bg-slate-800 md:grid-cols-4">
      {[
        ['Files to inspect', estimate.files],
        ['Estimated bytes', estimate.bytes.toLocaleString('en-US')],
        ['Estimated time', estimate.seconds == null ? 'Unknown' : estimate.seconds.toLocaleString('en-US', { maximumFractionDigits: 5 }) + ' s'],
        ['Estimated cost', usd(estimate.usd)],
      ].map(([label, value]) => <div key={label}><p>{label}</p><strong className="text-lg">{value}</strong></div>)}
    </div>
    <p>{plan.expected}</p>
    <p>Inspection candidates only. Actual changes are unknown until verified. Expires {new Date(plan.expires_at).toLocaleString()}.</p>
    <p>{plan.validation}</p>
    <details>
      <summary className="cursor-pointer font-medium">Estimate assumptions</summary>
      <p>One read per selected original · {estimate.reads} reads · No paid model calls</p>
      <p>{rates.ms_file ?? 'Unknown'} ms per file + {rates.ms_mib ?? 'unknown'} ms per MiB</p>
      <p>{usd(rates.usd_read)} per read · {usd(rates.usd_gib)} per GiB · {usd(rates.usd_second)} per second</p>
      <p>Estimates cover the proposed stage only. Missing rates stay unknown. Storage availability needs verification.</p>
      <p>Limit of {limits.receipts} originals, {limits.deliveries} deliveries and {limits.bytes_per_file / 1048576} MiB per file.</p>
    </details>
    {Object.entries(groups).map(([status, label]) => {
      const rows = plan.items.filter(item => item.status === status);
      return rows.length ? <details key={status} open={status === 'inspect'}>
        <summary className="cursor-pointer font-medium">{label} ({rows.length})</summary>
        <ul>{rows.map(item => <li key={item.upload_id} className="my-2 border-l-2 border-blue-300 pl-3">
          <strong className="break-all">{item.name}</strong> · {item.prior.version ? 'v' + item.prior.version : 'Version unknown'}
          <p>{item.reason}</p>
        </li>)}</ul>
      </details> : null;
    })}
    <p>Excluded uploads ({plan.excluded}) · Outside this preview</p>
  </div>;
}

export default function UpgradePreview({ caseId, previewId, onSave }) {
  const { getAccessToken } = useEvidenceAuth();
  const [stage, setStage] = useState('provider');
  const [plan, setPlan] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(Boolean(previewId));
  const pending = useRef(null);

  useEffect(() => {
    if (!previewId) return () => pending.current?.abort();
    const controller = new AbortController();
    const timer = setTimeout(() => { controller.abort(); setError('Preview timed out. Try again.'); setBusy(false); }, 30000);
    Promise.resolve().then(() => getAccessToken()).then(token => evidenceApi.getUpgradePreview(caseId, previewId, { token, signal: controller.signal }))
      .then(({ data }) => {
        if (controller.signal.aborted) return;
        setStage(data.stage);
        setPlan(data);
      })
      .catch(err => { if (!controller.signal.aborted) setError(errorText(err)); })
      .finally(() => { clearTimeout(timer); if (!controller.signal.aborted) setBusy(false); });
    return () => { clearTimeout(timer); controller.abort(); pending.current?.abort(); };
  }, [caseId, previewId, getAccessToken]);

  async function create() {
    const controller = new AbortController();
    pending.current = controller;
    setPlan(null);
    setError('');
    setBusy(true);
    const timer = setTimeout(() => controller.abort(), 30000);
    try {
      const token = await getAccessToken();
      const { data } = await evidenceApi.createUpgradePreview(caseId, stage, { token, signal: controller.signal });
      if (!controller.signal.aborted) onSave(data.id);
    } catch (err) {
      setError(errorText(err));
    } finally {
      clearTimeout(timer);
      setBusy(false);
    }
  }

  return <details open={Boolean(previewId)} className="rounded-xl border border-slate-200 bg-white p-5 text-sm dark:border-slate-700 dark:bg-slate-900">
    <summary className="cursor-pointer text-base font-semibold">Upgrade preview</summary>
    <p className="my-3">Simulation for your accessible receipts in this case. Saving a preview never starts an update.</p>
    <div className="flex flex-wrap items-center gap-3">
      <select aria-label="Proposed change" className={style} value={stage} disabled={busy} onChange={e => {
        setStage(e.target.value);
        setPlan(null);
      }}>
        {Object.entries(scenarios).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select>
      <button className={style} onClick={create} disabled={busy}>{busy ? 'Checking…' : 'Create preview'}</button>
    </div>
    {error && <p className="mt-3" role="alert">{error}</p>}
    {plan && !error && <Estimate plan={plan} />}
  </details>;
}
