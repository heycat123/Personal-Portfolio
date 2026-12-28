import { useState } from 'react';

function Pages({ pages, source }) {
  const [expanded, setExpanded] = useState(false);
  if (!pages?.length) return null;
  return <div className="flex flex-wrap items-center gap-2">
    {(expanded ? pages : pages.slice(0, 1)).map(n => <div key={n}>{source(n)}</div>)}
    {pages.length > 1 && <button className="underline" aria-expanded={expanded}
      onClick={() => setExpanded(!expanded)}>{expanded ? 'Show fewer pages' : 'Show all ' + pages.length + ' pages'}</button>}
  </div>;
}

export default function AppCloseDiscovery({ data, source }) {
  const [open, setOpen] = useState(false);
  if (!data) return null;
  const { requester, perspective, sections } = data;
  const owner = requester.state === 'reported'
    ? [requester.name, requester.masked].filter(Boolean).join(' · ')
    : { unknown: 'Unknown — no verified requester field', incomplete: 'Unknown — incomplete report footers',
      conflict: 'Unknown — requester fields disagree' }[requester.state];
  return <section aria-label="AppClose account and participants" className="my-2 space-y-2 rounded-lg border p-3 text-sm">
    <p><strong>Report requested by</strong> · {owner}</p>
    <p><strong>Call perspective</strong> · {perspective.name ? 'Likely ' + perspective.name :
      perspective.state === 'conflict' ? 'Unresolved — conflicting evidence' : 'Unknown — insufficient evidence'}</p>
    {perspective.name && <p>Outgoing means a call from {perspective.name}. Incoming means a call to that account.
      These labels don’t tell us who answered.</p>}
    <p>The uploader may be someone else. These findings do not change saved counts.</p>
    <button aria-expanded={open} className="font-medium underline" onClick={() => setOpen(!open)}>
      {open ? 'Hide people and sources' : 'Show people and sources'}
    </button>
    {open && <>
      {requester.pages.length > 0 && <div>Requester evidence<Pages pages={requester.pages} source={source} /></div>}
      {['outgoing', 'incoming'].map(d => perspective.counts[d] > 0 && <div key={d}>
        {perspective.counts[d]} calls marked {d}<Pages pages={perspective.pages[d]} source={source} /></div>)}
      {sections.map(s => <div className="space-y-2 border-t pt-2" key={s.boundary}>
        <h4 className="font-semibold">Section {s.boundary} · {s.start} to {s.end} (as printed)</h4>
        <p>Names shown in the records. The export does not establish a complete member list.
          A viewer may have read a message without being its intended recipient.</p>
        {Object.entries(s.people).map(([name, roles]) => <div key={name}>
          <strong>{name}</strong>
          {Object.entries(roles).map(([role, pages]) => <div key={role} className="flex flex-wrap gap-2">
            <span>{role}</span><Pages pages={pages} source={source} /></div>)}
        </div>)}
      </div>)}
    </>}
  </section>;
}
