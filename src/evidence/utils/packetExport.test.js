import assert from 'node:assert/strict';
import test from 'node:test';
import {
  PACKET_EXPORT_PHASE,
  assessPacketExportPreflight,
  assessPacketExportResult,
  packetExportStateFromError,
  packetExportDocumentSummary,
  preparingPacketExportState,
} from './packetExport.js';

const ZIP_BYTES = Uint8Array.from([0x50, 0x4b, 0x03, 0x04, 0x00, 0x00]);

function readyPreflightCounts(overrides = {}) {
  return {
    document_placement_count: 107,
    unique_source_document_count: 91,
    resolved_document_placement_count: 107,
    exportable_document_placement_count: 107,
    unresolved_document_placement_count: 0,
    exported_document_placement_count: 0,
    generated_artifact_count: 1,
    genuine_note_count: 1,
    empty_folder_count: 12,
    unique_source_bytes: 1000,
    document_placement_bytes: 1200,
    artifact_document_citation_count: 2,
    resolved_artifact_document_citation_count: 2,
    unresolved_artifact_document_citation_count: 0,
    non_file_artifact_citation_count: 0,
    artifact_citation_source_bytes: 200,
    estimated_archive_source_bytes: 1400,
    skipped_document_count: 0,
    warning_count: 0,
    issue_count: 0,
    affected_item_count: 0,
    ...overrides,
  };
}

function completeExportResult(overrides = {}) {
  const summaryOverrides = overrides.exportSummary || {};
  const resultOverrides = { ...overrides };
  delete resultOverrides.exportSummary;
  return {
    blob: new Blob([ZIP_BYTES], { type: 'application/zip' }),
    contentType: 'application/zip',
    exportContractVersion: 'packet-export-v2',
    exportStatus: 'complete',
    exportComplete: true,
    exportSummary: {
      unique_source_document_count: 91,
      document_placement_count: 107,
      exported_document_placement_count: 107,
      generated_artifact_count: 1,
      genuine_note_count: 1,
      empty_folder_count: 12,
      skipped_document_count: 0,
      unresolved_document_placement_count: 0,
      affected_item_count: 0,
      issue_count: 0,
      ...summaryOverrides,
    },
    ...resultOverrides,
  };
}

test('accepts a verified complete export and preserves unique versus placement counts', async () => {
  const result = await assessPacketExportResult(completeExportResult());

  assert.equal(result.phase, PACKET_EXPORT_PHASE.READY);
  assert.equal(result.canDownload, true);
  assert.equal(result.summary.uniqueSourceDocuments, 91);
  assert.equal(result.summary.documentPlacements, 107);
  assert.equal(result.summary.notes, 1);
  assert.equal(packetExportDocumentSummary(result.summary), '91 source documents placed in 107 packet locations');
});

test('uses the backend preflight contract before preparing a ZIP', () => {
  const result = assessPacketExportPreflight({
    contract_version: 'packet-export-status-v2',
    status: 'ready',
    export_ready: true,
    complete: false,
    counts: readyPreflightCounts(),
    issues: [],
    warnings: [],
  });

  assert.equal(result.phase, PACKET_EXPORT_PHASE.PREPARING);
  assert.equal(result.canExport, true);
  assert.match(result.detail, /91 source documents across 107 packet locations/);
});

test('blocks export when preflight reports unresolved packet locations', () => {
  const result = assessPacketExportPreflight({
    contract_version: 'packet-export-status-v2',
    status: 'blocked_incomplete',
    export_ready: false,
    counts: {
      unique_source_document_count: 91,
      document_placement_count: 107,
      resolved_document_placement_count: 90,
      unresolved_document_placement_count: 17,
      skipped_document_count: 17,
      issue_count: 17,
    },
    issues: [{ issue_state: 'source_file_not_readable', display_name: 'Statement.pdf' }],
    warnings: [],
  });

  assert.equal(result.phase, PACKET_EXPORT_PHASE.BLOCKED);
  assert.equal(result.canExport, false);
  assert.equal(result.canReviewAffected, true);
  assert.match(result.detail, /17 packet locations/);
});

test('blocks a partial export with unresolved packet placements', async () => {
  const result = await assessPacketExportResult({
    blob: new Blob(['partial zip']),
    exportContractVersion: 'packet-export-v2',
    exportStatus: 'incomplete',
    exportComplete: false,
    exportSummary: {
      unique_source_document_count: 80,
      document_placement_count: 107,
      exported_document_placement_count: 90,
      skipped_document_count: 17,
      unresolved_document_placement_count: 17,
      affected_document_placement_count: 17,
      unresolved_source_document_count: 12,
    },
  });

  assert.equal(result.phase, PACKET_EXPORT_PHASE.BLOCKED);
  assert.equal(result.canDownload, false);
  assert.match(result.detail, /12 source document/);
  assert.match(result.detail, /17 packet location/);
});

test('blocks a zero-document export when packet placements were expected', async () => {
  const result = await assessPacketExportResult({
    blob: new Blob(['notes only']),
    exportContractVersion: 'packet-export-v2',
    exportStatus: 'complete',
    exportComplete: true,
    exportSummary: {
      document_placement_count: 107,
      exported_document_count: 0,
      exported_artifact_count: 1,
      exported_note_count: 1,
    },
  });

  assert.equal(result.phase, PACKET_EXPORT_PHASE.BLOCKED);
  assert.equal(result.canDownload, false);
  assert.match(result.detail, /none could be added to the ZIP/);
});

test('accepts the common x-zip-compressed content type', async () => {
  const result = await assessPacketExportResult(completeExportResult({
    blob: new Blob([ZIP_BYTES], { type: 'application/x-zip-compressed' }),
    contentType: 'application/x-zip-compressed',
    exportSummary: {
      unique_source_document_count: 1,
      document_placement_count: 1,
      exported_document_placement_count: 1,
      generated_artifact_count: 0,
      genuine_note_count: 0,
      empty_folder_count: 0,
      skipped_document_count: 0,
      unresolved_document_placement_count: 0,
      affected_item_count: 0,
      issue_count: 0,
    },
  }));

  assert.equal(result.phase, PACKET_EXPORT_PHASE.READY);
  assert.equal(result.canDownload, true);
});

test('blocks a nominal success when a required integrity header is missing', async () => {
  const result = await assessPacketExportResult(completeExportResult({
    exportSummary: {
      affected_item_count: undefined,
    },
  }));

  assert.equal(result.phase, PACKET_EXPORT_PHASE.BLOCKED);
  assert.equal(result.canDownload, false);
  assert.match(result.detail, /could not verify the export/i);
});

test('blocks a nominal success when exported placements do not match packet placements', async () => {
  const result = await assessPacketExportResult(completeExportResult({
    exportSummary: {
      exported_document_placement_count: 90,
    },
  }));

  assert.equal(result.phase, PACKET_EXPORT_PHASE.BLOCKED);
  assert.equal(result.canDownload, false);
  assert.match(result.detail, /did not include every packet location/i);
});

test('blocks a ZIP when final counts differ from the verified preflight', async () => {
  const result = await assessPacketExportResult(
    completeExportResult({
      exportSummary: {
        unique_source_document_count: 90,
      },
    }),
    readyPreflightCounts(),
  );

  assert.equal(result.phase, PACKET_EXPORT_PHASE.BLOCKED);
  assert.equal(result.canDownload, false);
  assert.match(result.detail, /packet changed/i);
});

test('blocks a ZIP payload with a false file signature', async () => {
  const result = await assessPacketExportResult(completeExportResult({
    blob: new Blob(['not really a zip'], { type: 'application/zip' }),
  }));

  assert.equal(result.phase, PACKET_EXPORT_PHASE.BLOCKED);
  assert.equal(result.canDownload, false);
  assert.match(result.detail, /valid ZIP/i);
});

test('preparing state communicates long-running work without inventing a percentage', () => {
  const state = preparingPacketExportState();

  assert.equal(state.phase, PACKET_EXPORT_PHASE.PREPARING);
  assert.equal(state.message, 'Preparing packet export');
  assert.doesNotMatch(state.detail, /\d+%/);
});

test('preserves the structured 409 packet export status', () => {
  const state = packetExportStateFromError({
    message: 'Conflict',
    payload: {
      contract_version: 'packet-export-status-v2',
      status: 'blocked_incomplete',
      export_ready: false,
      counts: {
        unique_source_document_count: 4,
        document_placement_count: 5,
        unresolved_document_placement_count: 1,
        skipped_document_count: 1,
      },
      issues: [{ issue_state: 'secure_workspace_copy_missing', display_name: 'Bank.pdf' }],
      resolution: {
        user_message: 'Packet export is blocked because one linked source file cannot be included.',
      },
    },
  });

  assert.equal(state.phase, PACKET_EXPORT_PHASE.BLOCKED);
  assert.equal(state.summary.affectedPlacements, 1);
  assert.equal(state.canReviewAffected, true);
  assert.equal(state.exportContractVersion, 'packet-export-status-v2');
});

test('blocks JSON content even when the response filename ends in zip', async () => {
  const result = await assessPacketExportResult(completeExportResult({
    blob: new Blob(['{"status":"complete"}'], { type: 'application/json' }),
    contentType: 'application/json',
    fileName: 'packet-export.zip',
  }));

  assert.equal(result.phase, PACKET_EXPORT_PHASE.BLOCKED);
  assert.equal(result.canDownload, false);
  assert.match(result.detail, /valid ZIP/);
});

test('blocks a ZIP when the export integrity contract is missing', async () => {
  const result = await assessPacketExportResult({
    blob: new Blob([ZIP_BYTES], { type: 'application/zip' }),
    contentType: 'application/zip',
    fileName: 'packet.zip',
  });

  assert.equal(result.phase, PACKET_EXPORT_PHASE.BLOCKED);
  assert.equal(result.canDownload, false);
  assert.match(result.detail, /could not verify the export/i);
});
