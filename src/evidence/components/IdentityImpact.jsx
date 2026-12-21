import { useEffect, useRef, useState } from 'react';
import { useEvidenceAuth } from '../context/AuthContext';
import { evidenceApi } from '../services/evidenceApi';

function Totals({ label, value }) {
  return <div className="rounded-lg border p-3">
    <h5 className="font-medium">{label}</h5>
    <strong className="text-xl">{value.records} records</strong>
    <p>{value.calls} calls · {value.messages} messages · {value.days} active days</p>
  </div>;
}

function Match({ data, match, openSaved, openFile, button }) {
  const [filter, setFilter] = useState('forward');
  const [limit, setLimit] = useState(15);
  const before = match.side === 'sender' ? data.actor : data.recipient;
  const from = match.side === 'sender' ? match.candidate : data.actor;
  const to = match.side === 'recipient' ? match.candidate : data.recipient;
  const groups = [
    ['forward', 'Would add', e => !e.reasons.length && e.direction === 'forward'],
    ['reverse', 'Reverse direction', e => !e.reasons.length && e.direction === 'reverse'],
    ['held', 'Needs review', e => e.reasons.length],
    ['overlap', 'Overlap', e => e.copies > 0 || e.reasons.includes('possible repeated record')],
  ];
  const rows = match.entries.filter(groups.find(g => g[0] === filter)[2]);
  return <div className="space-y-3 border-t pt-3">
    <h4 className="font-semibold">{before} and {match.candidate}</h4>
    <p>Both person records list “{match.shared.join('”, “')}”. A shared name alone cannot establish identity.
      The case lists them separately. Repeated exports add no independent support.</p>
    <div className="grid gap-2 sm:grid-cols-2">
      <div><strong>Saved answer</strong><p>{data.actor} → {data.recipient}</p>
        <button className={button} onClick={() => openSaved(data.original)}>Open saved original</button></div>
      <div><strong>AppClose</strong><p>{from} → {to}</p>
        <p>See PDF pages below. The name index itself has no verified page here.</p></div>
    </div>
    {match.blocked && <p role="alert">An existing decision or ambiguous participant needs review. Additions are on hold.</p>}
    <div className="grid gap-2 sm:grid-cols-2">
      <Totals label="Saved count" value={data.baseline} />
      <Totals label="If linked" value={match.projected} />
    </div>
    <p>Saved sources · {data.channels.map(c =>
      `${c.platform === 'sms' ? 'Phone' : c.platform === 'whatsapp' ? 'WhatsApp' : c.platform} · ${c.records} ${c.kind === 'call' ? 'calls' : 'messages'}`).join(' / ')}</p>
    <p><strong>AppClose would add {match.added.records} records</strong> · {match.added.calls} calls and {match.added.messages} messages
      on {match.added.days} active days. {match.projected.days - data.baseline.days} new active days.</p>
    <p>Other direction, excluded · {match.reverse.calls} calls and {match.reverse.messages} messages on {match.reverse.days} active days.</p>
    <p>Held out for {from} · {match.uncertain_time} records without a verified time zone and {match.missing_peer} without a verified recipient.</p>
    <p>{match.overlap} likely repeat copies grouped by participants, displayed time and text.
      Missing time zones remain unverified. Calls without both participants stay out of the count.</p>
    <div className="flex flex-wrap gap-1">{groups.map(([id, label, test]) =>
      <button key={id} className={button + ' aria-pressed:font-bold'} aria-pressed={filter === id}
        onClick={() => { setFilter(id); setLimit(15); }}>{label} ({match.entries.filter(test).length})</button>)}</div>
    {!rows.length && <p>No records in this group for the selected period.</p>}
    {rows.slice(0, limit).map((entry, i) => <div key={i} className="space-y-1 border-t py-2">
      <p>{entry.date} {entry.time} {entry.zone || '(zone unknown)'} · {entry.kind} · {entry.sender} → {entry.recipient || 'Unknown recipient'}</p>
      {entry.reasons.length > 0 && <p>Excluded · {entry.reasons.join(', ')}</p>}
      {entry.copies > 0 && <p>Likely overlap · kept once with all sources</p>}
      {entry.references.map((ref, j) => <button key={j} className="block break-all text-left underline"
        onClick={() => openFile(data.files[ref.file], ref.page)}>
        {data.files[ref.file].name} · p. {ref.page}{ref.end !== ref.page && '–' + ref.end} · entry {ref.entry}
      </button>)}
    </div>)}
    {rows.length > limit && <button className={button} onClick={() => setLimit(limit + 15)}>Show more records</button>}
  </div>;
}

export default function IdentityImpact({ caseId, collectionId, openSaved, button, label }) {
  const { getAccessToken } = useEvidenceAuth();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const pending = useRef(null);
  useEffect(() => () => pending.current?.abort(), []);

  async function request(file, page) {
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setError('');
    const timer = setTimeout(() => {
      if (controller.signal.aborted) return;
      controller.abort();
      setBusy(false);
      setData(null);
      setError('The check timed out. Please try again.');
    }, 30000);
    try {
      const token = await getAccessToken();
      const options = { token, signal: controller.signal };
      if (controller.signal.aborted) return;
      if (file) {
        const { blob } = await evidenceApi.integrationOriginal(caseId, file, options);
        if (controller.signal.aborted) return;
        if (!blob || !blob.size) throw new Error('No original');
        const url = URL.createObjectURL(new Blob([blob], { type: 'application/pdf' }));
        const link = document.createElement('a');
        link.href = url + '#page=' + page;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 60000);
      } else {
        const response = await evidenceApi.getIdentityImpact(caseId, collectionId, options);
        if (!controller.signal.aborted) setData(response.data);
      }
    } catch (err) {
      if (!controller.signal.aborted) {
        setData(null);
        setError(err.status === 409 ? 'This count or source needs further review before comparison.'
          : 'Preview unavailable. Check access and try again.');
      }
    } finally {
      clearTimeout(timer);
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  return <section aria-label="Identity impact" className="space-y-2 rounded-lg border p-3">
    <button className={button} disabled={busy} onClick={() => data ? setData(null) : request()}>
      {busy ? 'Checking evidence…' : data ? 'Close preview' : label || 'Preview possible AppClose matches'}
    </button>
    {error && <p role="alert">{error}</p>}
    {data && (!data.matches.length ? <p>No comparable names in the available AppClose originals.</p> : <>
      <p>{data.start} – {data.end} (UTC) · Preview only. No identity or count changes.</p>
      {data.partial && <p>The saved count has exclusions. Those limits still apply.</p>}
      {data.matches.map(m => <Match key={m.side + m.candidate} match={m} data={data}
        openSaved={openSaved} openFile={request} button={button} />)}
    </>)}
  </section>;
}
