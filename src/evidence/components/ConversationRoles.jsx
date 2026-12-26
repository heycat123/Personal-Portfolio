export default function ConversationRoles({ roles, digest, confirmed = false }) {
  if (!roles) return null;
  const basis = confirmed ? 'You confirmed this call’s recipient.'
    : roles.basis === 'provider' ? 'AppClose lists both call participants.'
    : roles.basis === 'exclusive' ? 'The recipient follows from the confirmed two-person conversation.'
    : 'The recipient is unverified.';
  return <div className="my-1 space-y-1 text-xs text-gray-600 dark:text-gray-300">
    <p>AppClose · {roles.section} · {roles.single ? 'Conversation' : 'Section'} {roles.boundary}
      {digest && <> · File version <code title={digest}>{digest.slice(0, 12)}</code></>}</p>
    <p>Exporting account {roles.account ? roles.account + ' (confirmed)' : 'unknown'}. The uploader may be someone else.</p>
    <p>AppClose names the sender. {basis} {roles.call_direction && <>Call marked {roles.call_direction}.</>}</p>
    {roles.confirmed_at && <p>Conversation confirmed {roles.confirmed_at.slice(0, 10)}</p>}
    {roles.reads?.length > 0 ? roles.reads.map((r, i) =>
      <p key={i}>Viewed by {r.name} · {r.time} · page {r.page}</p>)
      : roles.viewers?.length > 0 && <p>Viewed by {roles.viewers.join(', ')}</p>}
  </div>;
}
