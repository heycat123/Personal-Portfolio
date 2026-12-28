import { useState } from 'react';

function Thread({ thread, source, recipient }) {
  const [filter, setFilter] = useState('all');
  const rows = thread.events.filter(e => filter === 'all' || (e.kind === 'message' &&
    e.target === filter && (filter !== 'private' || e.recipient === recipient)));
  return <section className="space-y-2 rounded border p-3">
    <h4 className="font-semibold">{thread.name} · {thread.boundary} {source(thread.page)}</h4>
    {thread.membership == null ? <p>Complete membership is unknown.</p> :
      <div>Documented membership · UTC
        {!thread.membership.length && <p>No members listed.</p>}
        {thread.membership.map((m, i) => <p key={i}>{m.name} · {m.joined} to {m.left || 'no departure recorded'} {source(m.page)}</p>)}
      </div>}
    {recipient && <div className="flex flex-wrap gap-2">
      {['all', 'group', 'private'].map((kind, i) => <button key={kind} className="rounded border px-2 py-1 aria-pressed:font-bold"
        aria-pressed={filter === kind} onClick={() => setFilter(kind)}>
        {['All events', 'Messages to the group', 'Private messages to ' + recipient][i]} ({[thread.events.length, thread.group, thread.direct][i]})
      </button>)}
    </div>}
    {rows.map(e => <div className="space-y-1 border-t py-2" key={e.id}>
      <strong>{e.kind === 'call' ? 'Call initiated by' : 'Message from'} {e.sender}</strong>
      <p>{e.time.replace('T', ' ').replace('Z', ' UTC')} {source(e.page)}</p>
      <p>{e.target === 'group' ? 'Addressed to the group' : e.target === 'private' ? 'Private to ' + e.recipient : 'Audience unknown'}</p>
      {e.target === 'group' && <p>Members at that time · {e.members === null ? 'Unknown' :
        e.members.length === 0 ? 'None recorded' : e.members.map(m => <span key={m.name}>{m.name} {source(m.page)} </span>)}</p>}
      {e.kind === 'call' && <>
        <p>Invited · {e.invited === null ? 'Unknown' : e.invited.join(', ') || 'None recorded'}</p>
        <p>Connected · {e.connected === null ? 'Unknown' : e.connected.join(', ') || 'None recorded'}</p>
      </>}
      {e.reads.map((r, i) => <p key={i}>Viewed by {r.name} · {r.time} {source(r.page)} {r.issue && <strong>Review · {r.issue}</strong>}</p>)}
    </div>)}
    {!rows.length && <p>No matching events in this selection.</p>}
  </section>;
}

export default function GroupAudience({ data, source }) {
  if (data.unsupported) return <p>This file has no verified group details. Group support for this format is unconfirmed.</p>;
  return <section aria-label="Conversation audiences" className="space-y-2">
    {data.recipient && <p>{data.file.name} · {data.start} through {data.end} UTC · Sent by {data.actor} · Exact names from this file. This comparison leaves the saved answer unchanged.</p>}
    <p>Read receipts show who viewed a message. Group membership alone does not establish call attendance.</p>
    {data.threads.map(t => <Thread key={t.boundary} thread={t} source={source} recipient={data.recipient} />)}
  </section>;
}
