export const PACKET_EXPORT_PHASE = Object.freeze({
  IDLE: 'idle',
  PREPARING: 'preparing',
  READY: 'ready',
  BLOCKED: 'blocked',
});

const SUMMARY_ALIASES = Object.freeze({
  uniqueSourceDocuments: [
    'unique_source_document_count',
    'exported_unique_source_document_count',
    'unique_document_count',
  ],
  documentPlacements: [
    'document_placement_count',
    'expected_document_placement_count',
    'total_document_placement_count',
  ],
  resolvedPlacements: [
    'resolved_document_placement_count',
  ],
  exportablePlacements: [
    'exportable_document_placement_count',
  ],
  exportedPlacements: [
    'exported_document_placement_count',
    'exported_placement_count',
    'exported_document_count',
  ],
  generatedArtifacts: [
    'generated_artifact_count',
    'exported_artifact_count',
    'artifact_count',
  ],
  notes: [
    'genuine_note_count',
    'user_note_count',
    'exported_note_count',
    'note_count',
  ],
  emptyFolders: [
    'empty_folder_count',
    'recursive_empty_folder_count',
  ],
  skippedPlacements: [
    'skipped_document_placement_count',
    'skipped_placement_count',
    'skipped_document_count',
  ],
  unresolvedPlacements: [
    'unresolved_document_placement_count',
    'unresolved_placement_count',
    'source_file_not_resolved_count',
  ],
  affectedPlacements: [
    'affected_document_placement_count',
    'affected_placement_count',
  ],
  affectedItems: [
    'affected_item_count',
  ],
  unresolvedSourceDocuments: [
    'unresolved_source_document_count',
    'affected_source_document_count',
  ],
});

const REQUIRED_EXPORT_COUNT_FIELDS = Object.freeze([
  'document_placement_count',
  'exported_document_placement_count',
  'unique_source_document_count',
  'generated_artifact_count',
  'genuine_note_count',
  'empty_folder_count',
  'skipped_document_count',
  'unresolved_document_placement_count',
  'affected_item_count',
  'issue_count',
]);

const REQUIRED_PREFLIGHT_COUNT_FIELDS = Object.freeze([
  'document_placement_count',
  'unique_source_document_count',
  'resolved_document_placement_count',
  'exportable_document_placement_count',
  'unresolved_document_placement_count',
  'exported_document_placement_count',
  'generated_artifact_count',
  'genuine_note_count',
  'empty_folder_count',
  'unique_source_bytes',
  'document_placement_bytes',
  'artifact_document_citation_count',
  'resolved_artifact_document_citation_count',
  'unresolved_artifact_document_citation_count',
  'non_file_artifact_citation_count',
  'artifact_citation_source_bytes',
  'estimated_archive_source_bytes',
  'skipped_document_count',
  'warning_count',
  'issue_count',
  'affected_item_count',
]);

function firstDefined(source, keys) {
  for (const key of keys) {
    if (source?.[key] !== undefined && source?.[key] !== null && source?.[key] !== '') {
      return source[key];
    }
  }
  return undefined;
}

function countValue(value) {
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? Math.trunc(number) : 0;
}

function booleanValue(value) {
  if (typeof value === 'boolean') {
    return value;
  }
  const normalized = String(value ?? '').trim().toLowerCase();
  if (['true', '1', 'yes'].includes(normalized)) {
    return true;
  }
  if (['false', '0', 'no'].includes(normalized)) {
    return false;
  }
  return null;
}

function normalizedStatus(value) {
  return String(value || '').trim().toLowerCase().replaceAll('-', '_').replaceAll(' ', '_');
}

function countLabel(count, singular, plural = `${singular}s`) {
  return `${count} ${count === 1 ? singular : plural}`;
}

function hasReviewableFileIssue(issues) {
  return issues.some((issue) => Boolean(
    issue
    && typeof issue === 'object'
    && (issue.link_id || issue.display_name || issue.packet_path),
  ));
}

export function normalizePacketExportSummary(value = {}) {
  const source = value && typeof value === 'object' ? value : {};
  const normalized = Object.fromEntries(
    Object.entries(SUMMARY_ALIASES).map(([key, aliases]) => [
      key,
      countValue(firstDefined(source, [key, ...aliases])),
    ]),
  );

  if (!normalized.documentPlacements) {
    normalized.documentPlacements = normalized.exportedPlacements + normalized.skippedPlacements;
  }
  if (!normalized.unresolvedPlacements) {
    normalized.unresolvedPlacements = countValue(
      source.skip_reason_counts?.source_file_not_resolved
      ?? source.skipped_reason_counts?.source_file_not_resolved,
    );
  }
  if (!normalized.affectedPlacements) {
    normalized.affectedPlacements = normalized.unresolvedPlacements || normalized.skippedPlacements;
  }
  if (!normalized.affectedItems) {
    normalized.affectedItems = normalized.affectedPlacements;
  }

  return normalized;
}

export function emptyPacketExportState() {
  return {
    phase: PACKET_EXPORT_PHASE.IDLE,
    message: '',
    detail: '',
    summary: normalizePacketExportSummary(),
    fileName: '',
    downloadUrl: '',
    requestFingerprintId: null,
    issues: [],
    warnings: [],
    canReviewAffected: false,
  };
}

export function preparingPacketExportState(summaryValue = {}) {
  const summary = normalizePacketExportSummary(summaryValue);
  const hasDocumentCounts = summary.uniqueSourceDocuments > 0 || summary.documentPlacements > 0;
  return {
    ...emptyPacketExportState(),
    phase: PACKET_EXPORT_PHASE.PREPARING,
    message: 'Preparing packet export',
    detail: hasDocumentCounts
      ? `Checking ${countLabel(summary.uniqueSourceDocuments, 'source document')} across ${countLabel(summary.documentPlacements, 'packet location')}. Keep this page open while the ZIP is prepared.`
      : 'Checking packet folders and gathering linked files. Keep this page open while the export is prepared.',
    summary,
  };
}

function blockedDetail(summary) {
  const zeroDocumentFailure = summary.documentPlacements > 0 && summary.exportedPlacements === 0;
  const hasMissingPlacements = summary.affectedPlacements > 0
    || summary.skippedPlacements > 0
    || summary.unresolvedPlacements > 0;
  const somePlacementsRemainAvailable = hasMissingPlacements
    && summary.affectedPlacements > 0
    && summary.affectedPlacements < summary.documentPlacements;

  if (somePlacementsRemainAvailable) {
    return summary.unresolvedSourceDocuments > 0
      ? `${countLabel(summary.unresolvedSourceDocuments, 'source document')} used in ${countLabel(summary.affectedPlacements, 'packet location')} could not be added to the ZIP. Nothing was downloaded. Review the affected files, then try again.`
      : `${countLabel(summary.affectedPlacements, 'packet location')} could not be exported. Nothing was downloaded. Review the affected files, then try again.`;
  }
  if (zeroDocumentFailure) {
    return summary.uniqueSourceDocuments > 0
      ? `This packet links ${countLabel(summary.uniqueSourceDocuments, 'source document')} across ${countLabel(summary.documentPlacements, 'packet location')}, but none could be added to the ZIP. Nothing was downloaded. Review or relink the affected files, then try again.`
      : `${countLabel(summary.documentPlacements, 'packet location')} expected a source document, but none could be added to the ZIP. Nothing was downloaded. Review or relink the affected files, then try again.`;
  }
  if (hasMissingPlacements) {
    return summary.unresolvedSourceDocuments > 0
      ? `${countLabel(summary.unresolvedSourceDocuments, 'source document')} used in ${countLabel(summary.affectedPlacements, 'packet location')} could not be added to the ZIP. Nothing was downloaded. Review the affected files, then try again.`
      : `${countLabel(summary.affectedPlacements, 'packet location')} could not be exported. Nothing was downloaded. Review the affected files, then try again.`;
  }
  return '';
}

export function assessPacketExportPreflight(payload = {}) {
  const summary = normalizePacketExportSummary(payload.counts);
  const status = normalizedStatus(payload.status);
  const exportReady = booleanValue(payload.export_ready);
  const complete = booleanValue(payload.complete);
  const contractVerified = payload.contract_version === 'packet-export-status-v2';
  const issues = Array.isArray(payload.issues) ? payload.issues : [];
  const warnings = Array.isArray(payload.warnings) ? payload.warnings : [];
  const hasCanonicalCounts = REQUIRED_PREFLIGHT_COUNT_FIELDS.every((field) => (
    payload.counts?.[field] !== undefined
    && payload.counts?.[field] !== null
    && payload.counts?.[field] !== ''
  ));
  const preflightCountsAreComplete = summary.resolvedPlacements === summary.documentPlacements
    && summary.exportablePlacements === summary.documentPlacements
    && summary.exportedPlacements === 0
    && summary.unresolvedPlacements === 0
    && summary.skippedPlacements === 0
    && summary.affectedItems === 0
    && countValue(payload.counts?.unresolved_artifact_document_citation_count) === 0
    && countValue(payload.counts?.issue_count) === 0;
  const ready = contractVerified
    && hasCanonicalCounts
    && exportReady === true
    && complete === false
    && status === 'ready'
    && issues.length === 0
    && preflightCountsAreComplete;

  if (ready) {
    return {
      ...preparingPacketExportState(summary),
      exportContractVersion: payload.contract_version,
      issues,
      warnings,
      canExport: true,
    };
  }

  const summaryDetail = blockedDetail(summary);
  return {
    ...emptyPacketExportState(),
    phase: PACKET_EXPORT_PHASE.BLOCKED,
    message: 'Packet export needs attention',
    detail: summaryDetail
      || String(payload.resolution?.user_message || '').trim()
      || 'The export could not include every linked source file, so nothing was downloaded. Review the affected files, then try again.',
    summary,
    exportContractVersion: payload.contract_version || '',
    issues,
    warnings,
    canReviewAffected: hasReviewableFileIssue(issues),
    canExport: false,
  };
}

async function hasZipSignature(blob) {
  if (!blob || blob.size < 4 || typeof blob.slice !== 'function') {
    return false;
  }
  const bytes = new Uint8Array(await blob.slice(0, 4).arrayBuffer());
  return bytes[0] === 0x50
    && bytes[1] === 0x4b
    && (
      (bytes[2] === 0x03 && bytes[3] === 0x04)
      || (bytes[2] === 0x05 && bytes[3] === 0x06)
      || (bytes[2] === 0x07 && bytes[3] === 0x08)
    );
}

export async function assessPacketExportResult(result = {}, expectedSummaryValue = null) {
  const summary = normalizePacketExportSummary(result.exportSummary);
  const expectedSummary = expectedSummaryValue
    ? normalizePacketExportSummary(expectedSummaryValue)
    : null;
  const status = normalizedStatus(result.exportStatus);
  const contentType = String(result.contentType || '').trim().toLowerCase();
  const completeFlag = booleanValue(result.exportComplete);
  const exactContract = result.exportContractVersion === 'packet-export-v2';
  const hasCanonicalCounts = REQUIRED_EXPORT_COUNT_FIELDS.every((field) => (
    result.exportSummary?.[field] !== undefined
    && result.exportSummary?.[field] !== null
    && result.exportSummary?.[field] !== ''
  ));
  const explicitlyComplete = completeFlag === true && status === 'complete';
  const explicitlyBlocked = completeFlag === false || ['blocked', 'failed', 'incomplete', 'partial', 'needs_attention'].includes(status);
  const hasMissingPlacements = summary.affectedPlacements > 0
    || summary.skippedPlacements > 0
    || summary.unresolvedPlacements > 0;
  const zeroDocumentFailure = summary.documentPlacements > 0 && summary.exportedPlacements === 0;
  const placementCountsMatch = summary.exportedPlacements === summary.documentPlacements;
  const issueCount = countValue(result.exportSummary?.issue_count);
  const affectedItemCount = countValue(result.exportSummary?.affected_item_count);
  const preflightMatches = !expectedSummary || [
    'uniqueSourceDocuments',
    'documentPlacements',
    'generatedArtifacts',
    'notes',
    'emptyFolders',
  ].every((field) => summary[field] === expectedSummary[field]);
  const validZipMediaType = Boolean(result.blob?.size) && (
    contentType.includes('application/zip')
    || contentType.includes('application/x-zip')
  );
  const validZip = validZipMediaType && await hasZipSignature(result.blob);
  const canDownload = exactContract
    && hasCanonicalCounts
    && explicitlyComplete
    && !explicitlyBlocked
    && !hasMissingPlacements
    && !zeroDocumentFailure
    && placementCountsMatch
    && issueCount === 0
    && affectedItemCount === 0
    && preflightMatches
    && validZip;

  if (canDownload) {
    return {
      phase: PACKET_EXPORT_PHASE.READY,
      message: 'Packet export ready',
      detail: 'The ZIP was prepared with the packet hierarchy and its available review materials.',
      summary,
      fileName: result.fileName || '',
      requestFingerprintId: result.requestFingerprintId || null,
      exportContractVersion: result.exportContractVersion || '',
      canDownload: true,
      issues: [],
      warnings: [],
      canReviewAffected: false,
    };
  }

  const summaryDetail = blockedDetail(summary);
  let detail = summaryDetail
    || 'We could not verify the export, so nothing was downloaded. Your packet and documents are unchanged. Try again.';
  if (!summaryDetail && !preflightMatches) {
    detail = 'The packet changed while the ZIP was being prepared, so nothing was downloaded. Try the export again to include the current packet contents.';
  } else if (!summaryDetail && (!placementCountsMatch || issueCount > 0)) {
    detail = 'The ZIP did not include every packet location, so nothing was downloaded. Review the affected files, then try again.';
  } else if (!summaryDetail && explicitlyBlocked) {
    detail = 'The export could not include every linked source file, so nothing was downloaded. Review the affected files, then try again.';
  } else if (!summaryDetail && !validZip) {
    detail = 'The packet export did not return a valid ZIP file. No download was started.';
  }

  return {
    phase: PACKET_EXPORT_PHASE.BLOCKED,
    message: 'Packet export needs attention',
    detail,
    summary,
    fileName: '',
    requestFingerprintId: result.requestFingerprintId || null,
    exportContractVersion: result.exportContractVersion || '',
    canDownload: false,
    issues: [],
    warnings: [],
    canReviewAffected: false,
  };
}

export function packetExportStateFromError(error) {
  const detailPayload = error?.payload?.detail;
  const payload = detailPayload && typeof detailPayload === 'object'
    ? detailPayload
    : error?.payload && typeof error.payload === 'object'
      ? error.payload
      : {};
  const summary = normalizePacketExportSummary(
    payload.export_summary
    || payload.summary
    || payload.packet_export_summary
    || payload.counts
    || {},
  );
  const issues = Array.isArray(payload.issues) ? payload.issues : [];
  const warnings = Array.isArray(payload.warnings) ? payload.warnings : [];
  const summaryDetail = blockedDetail(summary);
  const message = String(
    summaryDetail
    || payload.resolution?.user_message
    || payload.display_message
    || payload.user_message
    || (typeof detailPayload === 'string' ? detailPayload : '')
    || error?.message
    || 'The packet export could not be prepared.',
  ).trim();

  return {
    ...emptyPacketExportState(),
    phase: PACKET_EXPORT_PHASE.BLOCKED,
    message: String(payload.display_status || 'Packet export needs attention'),
    detail: message,
    summary,
    requestFingerprintId: error?.requestFingerprintId || null,
    exportContractVersion: payload.contract_version || '',
    issues,
    warnings,
    canReviewAffected: hasReviewableFileIssue(issues),
  };
}

export function packetExportDocumentSummary(summaryValue) {
  const summary = normalizePacketExportSummary(summaryValue);
  const uniqueLabel = `${summary.uniqueSourceDocuments} source document${summary.uniqueSourceDocuments === 1 ? '' : 's'}`;
  const placementLabel = `${summary.documentPlacements} packet location${summary.documentPlacements === 1 ? '' : 's'}`;
  return `${uniqueLabel} placed in ${placementLabel}`;
}
