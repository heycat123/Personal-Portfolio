import { useEffect, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { Cloud, Download, FileText, RefreshCw } from 'lucide-react';
import { useEvidenceAuth } from '../context/AuthContext';
import UpgradePreview from '../components/UpgradePreview';
import AnswerChanges from '../components/AnswerChanges';
import FormatReview from '../components/FormatReview';
import ProcessingHistory from '../components/ProcessingHistory';
import { evidenceApi } from '../services/evidenceApi';

const action = 'inline-flex items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-blue-800 hover:bg-blue-50 dark:border-slate-600 dark:text-blue-200 dark:hover:bg-slate-800';
const panel = 'rounded-xl border border-slate-200 bg-white shadow-sm dark:border-slate-700 dark:bg-slate-900';
const muted = 'text-sm text-slate-600 dark:text-slate-300';
const date = at => at ? new Date(at).toLocaleString() : 'Unknown';
const states = { linked: 'Linked copy · access unconfirmed', processed: 'Read', review: 'Needs review', failed: 'Processing failed', stored: 'Stored only',
  copied: 'Stored only', indexed: 'Entries indexed' };

function Receipt({ file, caseId, intake, onSaved }) {
  const { getAccessToken } = useEvidenceAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const pending = useRef(null);
  useEffect(() => () => pending.current?.abort(), []);
  async function download() {
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setError(false);
    try {
      const token = await getAccessToken();
      const { blob } = await evidenceApi.integrationOriginal(caseId, file, { token, signal: controller.signal });
      if (controller.signal.aborted) return;
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = file.name;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 30000);
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }
  return <article className="space-y-2 border-t border-slate-200 py-4 dark:border-slate-700">
    <h4 className="break-all font-semibold">{file.name}</h4>
    <p>{states[file.state] || 'Unknown'} · {file.readable ? 'Entries readable' : 'Readability unconfirmed'}</p>
    <p className={muted}>Search availability and eligibility for counts are unconfirmed.</p>
    {file.deliveries.map(({ method, at }, i) => <p className={muted} key={i}>{method} · {date(at)}</p>)}
    <FormatReview caseId={caseId} file={file} onSaved={onSaved} />
    <ProcessingHistory file={file} caseId={caseId} />
    {file.state === 'linked' ? <p>Only your delivery is visible. Ask the case owner about original access.</p> : file.downloadable ? <button className={action} disabled={busy} onClick={download}>
      <Download size={16} />{busy ? 'Verifying…' : 'Download verified original'}
    </button> : file.missing ? <p role="alert">Original unavailable</p> :
      <Link className={action} to={intake}>Check original access in Intake</Link>}
    {error && <p role="alert">This version could not be verified. Retry or check the saved original in Intake.</p>}
  </article>;
}

const batchStates = { remaining: 'Waiting', running: 'In progress', completed: 'Completed',
  deferred: 'Deferred', rejected: 'Rejected', failed: 'Failed', reversed: 'Rolled back' };
const batchReasons = { budget: 'Outside the approved limits', interrupted: 'Interrupted before completion',
  paused: 'Paused by the operator', timeout: 'Time or cost limit reached', review_required: 'Check access, originals and preview',
  validation_or_write: 'Could not validate or save the update' };

function LocalProgress({ progress }) {
  return <section aria-label="Maintenance rehearsal" className={panel + ' space-y-3 p-5'}>
    <h2 className="text-lg font-semibold">Local maintenance · {progress.paused ? 'Paused' : 'Manual only'}</h2>
    <p className={muted}>Provider labels only. Scheduled maintenance is off. Refresh to check progress.</p>
    {progress.batches.map(batch => <div key={batch.preview_id} className="border-t pt-3">
      <p className="font-medium">{batchStates[batch.state]} · {batch.files} {batch.files === 1 ? 'file' : 'files'}</p>
      <p className={muted}>Preview {batch.preview_id.slice(0, 8)} · {batch.attempts} of 2 attempts · {batch.reads} reads</p>
      {batch.reason && <p>{batchReasons[batch.reason]}</p>}
      {batch.uncertain && <p>Interrupted work may have additional reads. Reserved for interrupted work · {batch.reserved_seconds} s and {usdLocal(batch.reserved_usd)}.</p>}
      {batch.seconds > 0 && <p className={muted}>Recorded time {Number(batch.seconds).toFixed(2)} s · Modeled cost {usdLocal(batch.usd)} · Preview {usdLocal(batch.estimate.usd)}</p>}
    </div>)}
  </section>;
}

function usdLocal(value) {
  return Number(value).toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 8 });
}

export default function IntegrationsPage() {
  const { caseId } = useParams();
  return <CaseIntegrations key={caseId} caseId={caseId} />;
}

function CaseIntegrations({ caseId }) {
  const { getAccessToken } = useEvidenceAuth();
  const [params, setParams] = useSearchParams();
  const [revision, refresh] = useState(0);
  const [inventory, setInventory] = useState(null);
  const [drive, setDrive] = useState(null);
  const intake = '/evidence/cases/' + encodeURIComponent(caseId) + '/intake';
  useEffect(() => {
    const controller = new AbortController();
    const timeout = setTimeout(() => {
      controller.abort();
      setInventory(value => value || { failed: true });
      setDrive(value => value || { failed: true });
    }, 30000);
    const load = async (request, save, transform) => {
      try {
        const token = await getAccessToken();
        const { data } = await request(caseId, { token, signal: controller.signal });
        if (!controller.signal.aborted) save(transform(data));
      } catch {
        if (!controller.signal.aborted) save({ failed: true });
      }
    };
    load(evidenceApi.integrations, setInventory, data => data);
    load(evidenceApi.getSourceConnectors, setDrive, data => data.providers.find(p => p.provider === 'google_drive') || { failed: true });
    return () => { clearTimeout(timeout); controller.abort(); };
  }, [caseId, getAccessToken, revision]);

  const owned = drive?.connections?.filter(c => c.owned_by_current_user) || [];
  const reconnect = owned.some(c => c.status === 'needs_reconnect');
  const connected = owned.some(c => c.status === 'active');
  const groups = Object.entries(inventory?.providers || {}).map(([id, provider]) => {
    const files = inventory.files.filter(f => f.provider === id);
    const activity = files.flatMap(f => f.deliveries.map(d => d.at)).filter(Boolean).sort().pop();
    return { id, ...provider, files, activity };
  });
  const selected = groups.find(g => g.id === params.get('provider') && g.files.length);
  return <main className="space-y-6 text-slate-900 dark:text-slate-100">
    <header className="flex flex-wrap items-center justify-between gap-4">
      <div><h1 className="text-2xl font-semibold">Integrations</h1>
        <p className={muted}>Your saved uploads and connected accounts for this case.</p></div>
      <div className="flex gap-2"><button className={action} onClick={() => { setInventory(null); setDrive(null); refresh(n => n + 1); }}><RefreshCw size={16}/>Refresh</button>
        <Link className="rounded-lg bg-blue-700 px-4 py-2 text-sm font-medium text-white" to={intake + '#upload'}>Upload files</Link></div>
    </header>
    {inventory?.can_preview && <AnswerChanges caseId={caseId} />}
    {inventory?.maintenance && <LocalProgress progress={inventory.maintenance} />}
    {inventory?.can_preview && <UpgradePreview key={params.get('preview') || 'new'} caseId={caseId}
      previewId={params.get('preview')} onSave={id => setParams({ preview: id })} />}
    <section className={panel + ' overflow-hidden'}>
      <div className="space-y-1 p-5"><h2 className="text-lg font-semibold">Evidence in this case</h2>
        <p className={muted}>Each matching original appears once. Delivery dates do not establish which days the evidence covers.</p></div>
      {!inventory ? <p className="p-5" role="status">Loading receipts…</p> : inventory.failed ?
        <p className="p-5" role="alert">Receipts unavailable. Refresh to try again.</p> :
        !inventory.files.length ? <p className="p-5">No saved intake receipts available to you yet.</p> :
        <div className="overflow-x-auto"><table className="w-full text-left text-sm">
          <thead className="bg-slate-50 dark:bg-slate-800"><tr>
            {['Provider', 'Import method', 'Status', 'Last delivery', 'Actions'].map(h => <th className="p-4" key={h}>{h}</th>)}
          </tr></thead><tbody>{groups.filter(g => g.files.length).map(g =>
            <tr key={g.id} className="border-t border-slate-200 dark:border-slate-700">
              <td className="p-4"><strong>{g.label}</strong><p className={muted}>{g.files.length} {g.files.length === 1 ? 'original' : 'originals'}</p></td>
              <td className="p-4">{[...new Set(g.files.flatMap(f => f.methods))].join(', ')}</td>
              <td className="p-4">{[...new Set(g.files.map(f => f.missing ? 'Original unavailable' : states[f.state] || 'Unknown'))].join(', ')}</td>
              <td className="p-4">{date(g.activity)}</td>
              <td className="p-4"><div className="flex flex-wrap gap-2">
                <button className={action} aria-expanded={selected?.id === g.id} onClick={() => setParams(selected?.id === g.id ? {} : { provider: g.id })}>
                  {selected?.id === g.id ? 'Hide evidence' : 'View evidence'}</button>
                {g.methods.includes('Upload') && <Link className={action} to={intake + '#upload'}>Upload</Link>}
              </div></td>
            </tr>)}</tbody></table></div>}
      {selected && <section aria-label="Evidence Health" className="px-5">
        <h3 className="py-3 font-semibold">Evidence Health · {selected.label}</h3>
        {selected.files.map(file => <Receipt key={file.upload_id} onSaved={value => {
          setInventory(null);
          setParams({ provider: value === 'deferred' ? file.provider : value });
          refresh(n => n + 1);
        }} {...{ file, caseId, intake }} />)}
      </section>}
    </section>
    <section className={panel + ' flex flex-wrap items-center gap-4 p-5'}>
      <Cloud aria-hidden="true" className="text-blue-600"/>
      <div className="flex-1"><h2 className="font-semibold">Google Drive</h2>
        <p className={muted}>{!drive ? 'Checking saved settings…' : drive.failed ? 'Status unavailable. Refresh to retry.' :
          reconnect ? 'Reconnect required' : connected ? 'Connected · Last sync unconfirmed' :
          drive.configured ? 'No active connection' : 'Setup unavailable'}</p>
        <p className={muted}>Automatic ingestion paused. Refresh only checks saved information.</p></div>
      {drive?.configured && <Link className={action} to={intake + '#accounts'}>{reconnect ? 'Reconnect' : connected ? 'Configure' : 'Connect'}</Link>}
    </section>
    <section className="space-y-3"><h2 className="text-lg font-semibold">Available integrations</h2>
      <div className="grid gap-4 md:grid-cols-2">{groups.filter(g => g.methods.length).map(g =>
        <div key={g.id} className={panel + ' flex flex-wrap items-center gap-3 p-5'}>
          <FileText aria-hidden="true" className="text-blue-600"/>
          <div className="flex-1"><strong>{g.label}</strong><p className={muted}>{g.format} · {g.methods.join(' or ')}</p></div>
          {g.methods.includes('Upload') ? <Link className={action} to={intake + '#upload'}>Upload</Link> :
            drive?.configured && <Link className={action} to={intake + '#accounts'}>Manage Drive</Link>}
        </div>)}</div>
    </section>
  </main>;
}
