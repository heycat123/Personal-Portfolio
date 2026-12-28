import { HealthReview } from './ConversationReview';
import AppCloseDiscovery from './AppCloseDiscovery';
import GroupAudience from './GroupAudience';
import ConversationRoles from './ConversationRoles';
import { useCallback, useEffect, useRef, useState } from 'react';
import LargeOriginal from './LargeOriginal';
import { evidenceApi } from '../services/evidenceApi';

const date = value => value ? new Date(value).toLocaleString() : 'No complete check yet';
const button = 'rounded border border-blue-300 px-3 py-1 text-sm font-medium text-blue-800 dark:text-blue-200 disabled:opacity-50';

export default function EvidenceHealth({ caseId, connection, getAccessToken }) {
  const [status, setStatus] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [preview, setPreview] = useState(null);
  const [filter, setFilter] = useState('all');
  const [search, setSearch] = useState('');
  const pending = useRef(null);
  const identity = status?.identity;
  const file = status?.file;
  const scan = status?.scan;
  const entries = file?.result.entries || [];
  const matches = entries.filter(row => (filter === 'all' || row.kind === filter ||
    (filter === 'review' && row.issues.length)) &&
    [row.body, row.stamp, row.sender, row.recipient].join(' ').toLowerCase().includes(search.trim().toLowerCase()));

  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview.url); }, [preview]);

  const load = useCallback(async (action, selectedFile, page, controller = new AbortController()) => {
    pending.current?.abort();
    pending.current = controller;
    setBusy(true);
    setError('');
    setPreview(null);
    const timeout = setTimeout(() => controller.abort(), 45000);
    try {
      const token = await getAccessToken();
      const response = await evidenceApi.driveHealth(caseId, connection, selectedFile, action, { token, signal: controller.signal });
      if (controller.signal.aborted) return;
      if (action === 'download') {
        const link = document.createElement('a');
        link.href = URL.createObjectURL(response.blob);
        link.download = selectedFile.name;
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 30000);
      } else if (action === 'original') {
        setPreview({ url: URL.createObjectURL(response.blob), page });
      } else {
        setStatus(response.data);
      }
    } catch (failure) {
      if (pending.current !== controller) return;
      if (action === 'status' && failure.status === 404) {
        setStatus({ disabled: true });
        return;
      }
      setStatus(null);
      setError('Could not verify this file. Refresh to check again.');
    } finally {
      clearTimeout(timeout);
      if (pending.current === controller) setBusy(false);
    }
  }, [caseId, connection, getAccessToken]);

  useEffect(() => {
    const controller = new AbortController();
    load('status', null, null, controller);
    return () => { pending.current?.abort(); pending.current = null; };
  }, [load]);

  if (status?.disabled || (!status && !error)) return null;

  return (
    <section aria-label="Evidence Health" className="mb-5 space-y-3 rounded-xl border border-gray-200 bg-white p-5 text-sm text-gray-800 shadow-sm dark:border-gray-700 dark:bg-gray-900 dark:text-gray-100">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold">Evidence Health</h2>
        <button className={button} disabled={busy} onClick={() => load('status')}>Refresh</button>
      </div>
      <div role="status">{busy ? 'Checking saved evidence…' : error}</div>
      {scan && <p>Last attempt {date(scan.attempted_at)} · Last complete folder check {date(scan.completed_at)}</p>}
      {scan?.issues.length > 0 && <p role="alert">Some files could not be checked. Saved results may be incomplete.</p>}
      {identity && <div className="space-y-2">
        <h3 className="break-all font-semibold">{identity.name}</h3>
        {identity.receipt && <p>{({ appclose: 'AppClose · Records PDF', whatsapp: 'WhatsApp · Text export', backup: 'SMS Backup & Restore · XML' })[identity.receipt.provider] || 'Unknown provider'} · Google Drive</p>}
        <p>{({
          restore_original: 'This file was imported before. We couldn’t find a saved original. Restore it from Drive without adding the records again.',
          reuse: 'The saved original matches this Drive file. No second copy is needed.',
          over_limit: 'This file exceeds the current transfer limit.',
          skipped_unsupported_archive: 'Archive import is unavailable here.',
          would_import: 'No matching import was found. Nothing has been copied.',
          verify_on_transfer: 'We need to verify the file contents before deciding.',
          review_original: 'We found a saved copy but could not verify it. Check access before retrying.',
        })[identity.status] || 'Review this file before importing.'}</p>
        <p>Original access · {identity.original === 'verified' ? 'Verified' : 'Unverified'}</p>
        <p>Import history · {identity.parsing === 'complete' ? 'Completed' : identity.parsing === 'needs_review' ? 'Needs review' : 'Unknown'}</p>
        {identity.full_overlap && <p>All entries in the last import were already present.</p>}
        <p>Communication counts · Inclusion in a saved answer has not been verified.</p>
        {identity.status === 'restore_original' && <button className={button} disabled={busy} onClick={() => load('restore', identity)}>Restore original from Drive</button>}
        {identity.original === 'verified' && <button className={button} disabled={busy} onClick={() => load('download', identity)}>Download verified original</button>}
      </div>}
      {status?.large && <LargeOriginal key={status.large.pin} {...{ caseId, connection, getAccessToken }} file={status.large} />}
      {!status?.large && !identity && !busy && !error && !file && <p>No current file verified for this selection.</p>}
      {file && <>
        <h3 className="break-all font-semibold">{file.name}</h3>
        {file.receipt && <p>{({ appclose: 'AppClose · Records PDF', whatsapp: 'WhatsApp · Text export', backup: 'SMS Backup & Restore · XML' })[file.receipt.provider] || 'Unknown provider'} · {file.receipt.methods.join(', ')}</p>}
        <p>Saved original · Version {file.revision}</p>
        {file.result.unavailable ? <p role="alert">This saved version could not be verified. Check the source before retrying.</p> :
          ['failed', 'copied'].includes(file.state) ?
          <div className="flex flex-wrap items-center gap-3 rounded-lg bg-amber-50 p-3 text-amber-950">
            <span>{file.state === 'failed' ? 'We could not read the communication entries.' : 'Communication check pending.'} Your original is saved.</span>
            <button className={button} disabled={busy} onClick={() => load('retry', file)}>Retry this file</button>
          </div> :
          file.result.audience ? <GroupAudience data={file.result.audience}
            source={n => <button className="underline" onClick={() => load('original', file, n)}>Page {n}</button>} /> :
          <>
            {file.result.discovery && <HealthReview key={caseId + file.upload_id + file.digest}
              caseId={caseId} file={file} getAccessToken={getAccessToken} />}
            <AppCloseDiscovery key={file.digest} data={file.result.discovery}
              source={n => <button className="underline" onClick={() => load('original', file, n)}>Page {n}</button>} />
            {file.result.unsupported_group && <p role="alert">Group layout unverified. These records are excluded from direct counts.
              <button className={button} onClick={() => load('original', file, 1)}>Review original</button></p>}
            <p>{file.result.pages} pages · {file.result.observed} source entries · {entries.length} records after matching repeated references</p>
            <p>{file.result.held} set aside for review or context. Search these entries here. Chat counts have not changed.</p>
            <div className="flex flex-wrap gap-2">
              <input aria-label="Search entries" className="rounded border bg-transparent px-2" placeholder="Search entries" value={search} onChange={e => setSearch(e.target.value)} />
              <select aria-label="Entry type" className="rounded border bg-transparent p-2" value={filter} onChange={e => setFilter(e.target.value)}>
                {['all', 'text', 'attachment', 'call', 'notice', 'review'].map(kind => <option key={kind} value={kind}>{kind}</option>)}
              </select>
              <span className="self-center">{matches.length} results</span>
            </div>
            <ul className="max-h-80 divide-y overflow-auto">
              {matches.map(row => <li className="space-y-1 py-3" key={JSON.stringify(row.references)}>
                <strong>{row.kind} · {row.sender}</strong> {row.stamp.replace('T', ' ')} {row.zone || '(time zone unknown)'}
                {row.kind === 'call' && <span> · Outcome {row.outcome}</span>}
                {row.kind !== 'notice' && <>
                  <p>{row.sender} → {row.recipient || 'Recipient unverified'}</p>
                  <ConversationRoles roles={row.roles} digest={file.digest} />
                </>}
                <p className="line-clamp-2">{row.body}</p>
                {row.issues.length > 0 && <p className="text-amber-800 dark:text-amber-300">{row.issues.join(' · ')}</p>}
                <div className="flex flex-wrap gap-2">{row.references.map(ref => <span key={ref.page + '-' + ref.entry}>
                  <button disabled={busy} className={button} onClick={() => load('original', file, ref.page)}>Original page {ref.page}</button>
                  {ref.attachment && <button disabled={busy} className={button} onClick={() => load('original', file, ref.attachment)}>Attachment page {ref.attachment}</button>}
                </span>)}</div>
              </li>)}
            </ul>
          </>}
        {preview && <div>
          <button className={button} onClick={() => setPreview(null)}>Close original</button>
          <iframe className="mt-2 h-[65vh] w-full" title={`Original page ${preview.page}`} src={`${preview.url}#page=${preview.page}`} />
        </div>}
      </>}
    </section>
  );
}
