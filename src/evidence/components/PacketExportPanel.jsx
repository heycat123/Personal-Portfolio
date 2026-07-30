import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSearch,
  FileText,
  FolderOpen,
  Loader2,
  RefreshCw,
  StickyNote,
  X,
} from 'lucide-react';
import {
  PACKET_EXPORT_PHASE,
  packetExportDocumentSummary,
} from '../utils/packetExport';

function countLabel(count, singular, plural = `${singular}s`) {
  return `${count} ${count === 1 ? singular : plural}`;
}

function issueLabel(issue) {
  return String(
    issue?.display_name
    || issue?.packet_path
    || issue?.user_message
    || issue?.issue_state
    || '',
  ).trim();
}

function SummaryChip({ icon, label }) {
  return (
    <span className="inline-flex min-h-8 items-center gap-1.5 rounded-full border border-[var(--lakai-border)] bg-[var(--lakai-surface)] px-3 py-1 text-xs font-semibold text-[var(--lakai-text)]">
      {icon}
      {label}
    </span>
  );
}

export default function PacketExportPanel({
  state,
  onDownload,
  onRetry,
  onReviewAffected,
  onDismiss,
}) {
  if (!state || state.phase === PACKET_EXPORT_PHASE.IDLE) {
    return null;
  }

  const summary = state.summary || {};
  const preparing = state.phase === PACKET_EXPORT_PHASE.PREPARING;
  const ready = state.phase === PACKET_EXPORT_PHASE.READY;
  const blocked = state.phase === PACKET_EXPORT_PHASE.BLOCKED;
  const issueLabels = (state.issues || []).map(issueLabel).filter(Boolean);
  const showBlockedSummary = blocked && Boolean(
    state.exportContractVersion
    || summary.uniqueSourceDocuments
    || summary.documentPlacements
    || summary.affectedPlacements,
  );

  return (
    <section
      className={`mb-5 rounded-lg border p-4 ${
        ready
          ? 'border-[var(--lakai-ready)] bg-[var(--lakai-ready-soft)]'
          : blocked
            ? 'border-[var(--lakai-blocked)] bg-[var(--lakai-blocked-soft)]'
            : 'border-[var(--lakai-neutral)] bg-[var(--lakai-neutral-soft)]'
      }`}
      role={blocked ? 'alert' : 'status'}
      aria-live={blocked ? 'assertive' : 'polite'}
      aria-busy={preparing}
    >
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0">
          <div className="flex items-start gap-3">
            {preparing ? (
              <Loader2 className="mt-0.5 shrink-0 animate-spin text-[var(--lakai-neutral)] motion-reduce:animate-none" size={20} aria-hidden="true" />
            ) : ready ? (
              <CheckCircle2 className="mt-0.5 shrink-0 text-[var(--lakai-ready)]" size={20} aria-hidden="true" />
            ) : (
              <AlertTriangle className="mt-0.5 shrink-0 text-[var(--lakai-blocked)]" size={20} aria-hidden="true" />
            )}
            <div className="min-w-0">
              <h2 className="font-semibold text-[var(--lakai-text)]">{state.message}</h2>
              <p className="mt-1 text-sm leading-6 text-[var(--lakai-text-muted)]">{state.detail}</p>
              {ready ? (
                <p className="mt-2 text-sm font-semibold text-[var(--lakai-text)]">
                  {packetExportDocumentSummary(summary)}
                </p>
              ) : null}
            </div>
          </div>

          {showBlockedSummary ? (
            <div className="mt-3 flex flex-wrap gap-2">
              <SummaryChip
                icon={<FileText size={14} aria-hidden="true" />}
                label={countLabel(summary.uniqueSourceDocuments || 0, 'source document')}
              />
              <SummaryChip
                icon={<FolderOpen size={14} aria-hidden="true" />}
                label={countLabel(summary.documentPlacements || 0, 'packet location')}
              />
              {blocked && (summary.affectedPlacements || 0) > 0 ? (
                <SummaryChip
                  icon={<AlertTriangle size={14} aria-hidden="true" />}
                  label={countLabel(
                    summary.affectedPlacements || 0,
                    'packet location not exported',
                    'packet locations not exported',
                  )}
                />
              ) : null}
            </div>
          ) : null}

          {blocked && issueLabels.length ? (
            <div className="mt-3 max-w-2xl rounded-md border border-[var(--lakai-border)] bg-[var(--lakai-surface)]/70 px-3 py-2">
              <p className="text-xs font-semibold text-[var(--lakai-text)]">Affected items</p>
              <ul className="mt-1 list-disc space-y-1 pl-4 text-xs text-[var(--lakai-text-muted)]">
                {issueLabels.slice(0, 3).map((label, index) => <li key={`${label}-${index}`}>{label}</li>)}
              </ul>
              {issueLabels.length > 3 ? (
                <p className="mt-1 text-xs text-[var(--lakai-text-muted)]">
                  And {issueLabels.length - 3} more.
                </p>
              ) : null}
            </div>
          ) : null}

          {!preparing && (
            (summary.generatedArtifacts || 0) > 0
            || (summary.notes || 0) > 0
            || (summary.emptyFolders || 0) > 0
          ) ? (
            <p className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs leading-5 text-[var(--lakai-text-muted)]">
              {(summary.generatedArtifacts || 0) > 0 ? (
                <span className="inline-flex items-center gap-1.5">
                  <FileText size={13} aria-hidden="true" />
                  {countLabel(summary.generatedArtifacts, 'generated review material')}
                </span>
              ) : null}
              {(summary.notes || 0) > 0 ? (
                <span className="inline-flex items-center gap-1.5">
                  <StickyNote size={13} aria-hidden="true" />
                  {countLabel(summary.notes, 'user note')}
                </span>
              ) : null}
              {(summary.emptyFolders || 0) > 0 ? (
                <span className="inline-flex items-center gap-1.5">
                  <FolderOpen size={13} aria-hidden="true" />
                  {countLabel(summary.emptyFolders, 'empty folder')}
                </span>
              ) : null}
            </p>
          ) : null}

          {ready && (summary.documentPlacements || 0) > (summary.uniqueSourceDocuments || 0) ? (
            <p className="mt-2 text-xs leading-5 text-[var(--lakai-text-muted)]">
              Some source documents appear in more than one packet folder by design.
            </p>
          ) : null}

          {ready && (summary.generatedArtifacts || 0) > 0 ? (
            <p className="mt-3 text-xs leading-5 text-[var(--lakai-text-muted)]">
              Generated Ask Documents materials are included for review. They are not source evidence and are not processed as documents, added to search, or used to update the relationship map.
            </p>
          ) : null}
        </div>

        <div className="flex w-full shrink-0 flex-col gap-2 sm:flex-row lg:w-auto lg:justify-end">
          {ready ? (
            <button
              type="button"
              onClick={onDownload}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md bg-[var(--lakai-primary)] px-3 py-2 text-sm font-semibold text-[var(--lakai-primary-text)] transition hover:bg-[var(--lakai-primary-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--lakai-primary)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--lakai-surface)]"
            >
              <Download size={16} aria-hidden="true" />
              Download ZIP
            </button>
          ) : null}
          {blocked ? (
            state.canReviewAffected ? (
              <button
                type="button"
                onClick={onReviewAffected}
                className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md bg-[var(--lakai-primary)] px-3 py-2 text-sm font-semibold text-[var(--lakai-primary-text)] transition hover:bg-[var(--lakai-primary-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--lakai-primary)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--lakai-surface)]"
              >
                <FileSearch size={16} aria-hidden="true" />
                Review affected files
              </button>
            ) : null
          ) : null}
          {blocked ? (
            <button
              type="button"
              onClick={onRetry}
              className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-md px-3 py-2 text-sm font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--lakai-primary)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--lakai-surface)] ${
                state.canReviewAffected
                  ? 'border border-[var(--lakai-border)] bg-[var(--lakai-surface)] text-[var(--lakai-text)] hover:bg-[var(--lakai-surface-muted)]'
                  : 'bg-[var(--lakai-primary)] text-[var(--lakai-primary-text)] hover:bg-[var(--lakai-primary-strong)]'
              }`}
            >
              <RefreshCw size={16} aria-hidden="true" />
              Try export again
            </button>
          ) : null}
          {!preparing ? (
            <button
              type="button"
              onClick={onDismiss}
              className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-md border border-[var(--lakai-border)] bg-[var(--lakai-surface)] text-[var(--lakai-text-muted)] transition hover:bg-[var(--lakai-surface-muted)] hover:text-[var(--lakai-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--lakai-primary)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--lakai-surface)]"
              title="Dismiss export status"
              aria-label="Dismiss export status"
            >
              <X size={16} aria-hidden="true" />
            </button>
          ) : null}
        </div>
      </div>
    </section>
  );
}
