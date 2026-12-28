import { EVIDENCE_API_BASE_URL } from '../evidenceConfig';

export class EvidenceApiError extends Error {
  constructor(message, details = {}) {
    super(message);
    this.name = 'EvidenceApiError';
    this.status = details.status;
    this.payload = details.payload;
    this.requestFingerprintId = details.requestFingerprintId;
    this.correlationId = details.correlationId;
  }
}

function createCorrelationId() {
  if (globalThis.crypto?.randomUUID) {
    return globalThis.crypto.randomUUID();
  }
  return `corr_${Date.now()}_${Math.random().toString(16).slice(2)}`;
}

function apiUrl(path, query) {
  const base = EVIDENCE_API_BASE_URL || '';
  const url = base.startsWith('http')
    ? new URL(`${base}${path}`)
    : new URL(`${base}${path}`, window.location.origin);

  Object.entries(query || {}).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '') {
      url.searchParams.set(key, String(value));
    }
  });

  return url;
}

function emitApiError(detail) {
  if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function') {
    return;
  }
  window.dispatchEvent(new CustomEvent('evidence-api-error', { detail }));
}

async function parseResponse(response) {
  const text = await response.text();
  if (!text) {
    return null;
  }

  try {
    return JSON.parse(text);
  } catch {
    return { raw: text };
  }
}

async function request(path, options = {}) {
  const {
    method = 'GET',
    body,
    query,
    token,
    signal,
  } = options;
  const correlationId = createCorrelationId();
  const headers = {
    Accept: 'application/json',
    'X-Correlation-ID': correlationId,
  };

  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  let response;
  try {
    response = await fetch(apiUrl(path, query), {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal,
    });
  } catch (error) {
    emitApiError({
      message: error.message || 'Evidence API request failed.',
      path,
      status: null,
      requestFingerprintId: null,
      correlationId,
      capturedAt: new Date().toISOString(),
    });
    throw new EvidenceApiError(error.message || 'Evidence API request failed.', {
      correlationId,
    });
  }

  const payload = await parseResponse(response);
  const requestFingerprintId =
    response.headers.get('X-Request-Fingerprint-ID') ||
    payload?.request_fingerprint_id ||
    payload?.requestFingerprintId ||
    null;

  const result = {
    data: payload,
    status: response.status,
    requestFingerprintId,
    correlationId: response.headers.get('X-Correlation-ID') || correlationId,
  };

  if (!response.ok) {
    const detail = payload?.detail || payload?.error_message || response.statusText;
    emitApiError({
      message: detail || 'Evidence API returned an error.',
      path,
      status: response.status,
      payload,
      requestFingerprintId,
      correlationId: result.correlationId,
      capturedAt: new Date().toISOString(),
    });
    throw new EvidenceApiError(detail || 'Evidence API returned an error.', {
      status: response.status,
      payload,
      requestFingerprintId,
      correlationId: result.correlationId,
    });
  }

  return result;
}

async function requestBlob(path, options = {}) {
  const {
    method = 'GET',
    query,
    token,
    signal,
  } = options;
  const correlationId = createCorrelationId();
  const headers = {
    Accept: 'application/zip,application/pdf,image/*,audio/*,video/*,text/plain,application/vnd.oasis.opendocument.text,application/octet-stream',
    'X-Correlation-ID': correlationId,
  };

  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  let response;
  try {
    response = await fetch(apiUrl(path, query), {
      method,
      headers,
      signal,
    });
  } catch (error) {
    emitApiError({
      message: error.message || 'Evidence API request failed.',
      path,
      status: null,
      requestFingerprintId: null,
      correlationId,
      capturedAt: new Date().toISOString(),
    });
    throw new EvidenceApiError(error.message || 'Evidence API request failed.', {
      correlationId,
    });
  }

  const requestFingerprintId = response.headers.get('X-Request-Fingerprint-ID') || null;
  const contentDisposition = response.headers.get('Content-Disposition') || null;
  const headerFileName = response.headers.get('X-Evidence-Original-Filename') || null;
  const packetExportStatus = response.headers.get('X-Packet-Export-Status') || null;
  const packetExportHeader = (name) => response.headers.get(name);
  const result = {
    blob: response.ok ? await response.blob() : null,
    status: response.status,
    requestFingerprintId,
    correlationId: response.headers.get('X-Correlation-ID') || correlationId,
    contentType: response.headers.get('X-Evidence-Content-Type') || response.headers.get('Content-Type') || null,
    fileName: headerFileName || contentDisposition?.match(/filename\*?=(?:UTF-8''|")?([^";]+)/i)?.[1] || contentDisposition || null,
    contentDisposition,
    exportContractVersion: packetExportHeader('X-Packet-Export-Contract'),
    exportStatus: packetExportStatus,
    exportComplete: packetExportHeader('X-Packet-Export-Complete'),
    exportSummary: packetExportStatus
      ? {
          document_placement_count: packetExportHeader('X-Packet-Document-Placements'),
          exported_document_placement_count: packetExportHeader('X-Packet-Exported-Document-Placements'),
          unique_source_document_count: packetExportHeader('X-Packet-Unique-Source-Documents'),
          generated_artifact_count: packetExportHeader('X-Packet-Generated-Artifacts'),
          genuine_note_count: packetExportHeader('X-Packet-Genuine-Notes'),
          empty_folder_count: packetExportHeader('X-Packet-Empty-Folders'),
          skipped_document_count: packetExportHeader('X-Packet-Skipped-Documents'),
          unresolved_document_placement_count: packetExportHeader('X-Packet-Unresolved-Documents'),
          affected_item_count: packetExportHeader('X-Packet-Affected-Items'),
          issue_count: packetExportHeader('X-Packet-Issue-Count'),
        }
      : null,
  };

  if (!response.ok) {
    const text = await response.text().catch(() => '');
    let payload = null;
    try {
      payload = text ? JSON.parse(text) : null;
    } catch {
      payload = text ? { raw: text } : null;
    }
    const detail = payload?.detail || payload?.error_message || response.statusText;
    emitApiError({
      message: detail || 'Evidence API returned an error.',
      path,
      status: response.status,
      payload,
      requestFingerprintId,
      correlationId: result.correlationId,
      capturedAt: new Date().toISOString(),
    });
    throw new EvidenceApiError(detail || 'Evidence API returned an error.', {
      status: response.status,
      payload,
      requestFingerprintId,
      correlationId: result.correlationId,
    });
  }

  return result;
}

function casePath(caseId, suffix = '') {
  return `/api/v1/cases/${encodeURIComponent(caseId)}${suffix}`;
}

function webSocketUrl(path) {
  const url = apiUrl(path);
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  return url.toString();
}

export const evidenceApi = {
  largeOriginal: async (caseId, connection, pin, action, options) => {
    const base = casePath(caseId, `/source-connectors/${encodeURIComponent(connection)}/evidence-health/large/${encodeURIComponent(pin)}`);
    const path = base + '/' + action;
    if (action === 'download') {
      const headers = options.token ? { Authorization: `Bearer ${options.token}` } : {};
      const response = await fetch(apiUrl(path), { headers, signal: options.signal });
      if (!response.ok || !response.body || response.headers.get('content-type') !== 'application/octet-stream') {
        throw new Error('Could not verify this saved original.');
      }
      await response.body.pipeTo(await options.handle.createWritable(), { signal: options.signal });
      return;
    }
    return request(path, { ...options, method: ['progress', 'entries'].includes(action) ? 'GET' : 'POST' });
  },
  driveHealth: (caseId, connection, file, action, options) => {
    const base = casePath(caseId, `/source-connectors/${encodeURIComponent(connection)}/evidence-health`);
    if (action === 'status') return request(base, options);
    if (action === 'restore') return request(base + '/identity/' + encodeURIComponent(file.digest) + '/restore', { ...options, method: 'POST' });
    if (action === 'download') return requestBlob(base + '/identity/' + encodeURIComponent(file.digest) + '/download', options);
    const version = `${base}/${encodeURIComponent(file.upload_id)}/${encodeURIComponent(file.digest)}`;
    if (action === 'original') return requestBlob(version + '/original', options);
    return request(version + '/retry', { ...options, method: 'POST', query: { attempt: file.attempts } });
  },
  getHealth: (options) => request('/health', options),
  getMe: (options) => request('/api/v1/me', options),
  updateMePreferences: (payload, options) =>
    request('/api/v1/me/preferences', { ...options, method: 'PATCH', body: payload }),
  getAdminUsers: (options) => request('/api/v1/admin/users', options),
  createAdminUser: (payload, options) =>
    request('/api/v1/admin/users', { ...options, method: 'POST', body: payload }),
  updateAdminUser: (userId, payload, options) =>
    request(`/api/v1/admin/users/${encodeURIComponent(userId)}`, { ...options, method: 'PATCH', body: payload }),
  updateAdminUserFeature: (userId, featureKey, payload, options) =>
    request(`/api/v1/admin/users/${encodeURIComponent(userId)}/features/${encodeURIComponent(featureKey)}`, {
      ...options,
      method: 'PATCH',
      body: payload,
    }),
  deleteAdminUser: (userId, options) =>
    request(`/api/v1/admin/users/${encodeURIComponent(userId)}`, { ...options, method: 'DELETE' }),
  getAdminUserCaseMemberships: (userId, options) =>
    request(`/api/v1/admin/users/${encodeURIComponent(userId)}/case-memberships`, options),
  grantCaseMembership: (userId, payload, options) =>
    request(`/api/v1/admin/users/${encodeURIComponent(userId)}/case-memberships`, {
      ...options,
      method: 'POST',
      body: payload,
    }),
  revokeCaseMembership: (userId, caseId, options) =>
    request(`/api/v1/admin/users/${encodeURIComponent(userId)}/case-memberships/${encodeURIComponent(caseId)}/revoke`, {
      ...options,
      method: 'POST',
    }),
  getCases: (options) => request('/api/v1/cases', options),
  createOnboardingWorkspace: (payload, options) =>
    request('/api/v1/onboarding/workspaces', { ...options, method: 'POST', body: payload }),
  previewInvitation: (inviteCode, options) =>
    request('/api/v1/invitations/preview', { ...options, query: { invite_code: inviteCode } }),
  getPendingInvitations: (options) => request('/api/v1/invitations/pending', options),
  acceptInvitation: (payload, options) =>
    request('/api/v1/invitations/accept', { ...options, method: 'POST', body: payload }),
  updateCase: (caseId, payload, options) =>
    request(casePath(caseId), { ...options, method: 'PATCH', body: payload }),
  getPacketTemplates: (params = {}, options = {}) =>
    request('/api/v1/packet-templates', { ...options, query: params }),
  getPacketTemplate: (templateId, params = {}, options = {}) =>
    request(`/api/v1/packet-templates/${encodeURIComponent(templateId)}`, { ...options, query: params }),
  getPackets: (caseId, options) => request(casePath(caseId, '/packets'), options),
  createPacket: (caseId, payload, options) =>
    request(casePath(caseId, '/packets'), { ...options, method: 'POST', body: payload }),
  getPacket: (caseId, packetId, options) =>
    request(casePath(caseId, `/packets/${encodeURIComponent(packetId)}`), options),
  getPacketExportPreflight: (caseId, packetId, options) =>
    request(
      casePath(caseId, `/packets/${encodeURIComponent(packetId)}/export-preflight`),
      options,
    ),
  updatePacket: (caseId, packetId, payload, options) =>
    request(casePath(caseId, `/packets/${encodeURIComponent(packetId)}`), {
      ...options,
      method: 'PATCH',
      body: payload,
    }),
  updatePacketRequirement: (caseId, packetId, requirementId, payload, options) =>
    request(casePath(caseId, `/packets/${encodeURIComponent(packetId)}/requirements/${encodeURIComponent(requirementId)}`), {
      ...options,
      method: 'PATCH',
      body: payload,
    }),
  linkPacketRequirementDocuments: (caseId, packetId, requirementId, payload, options) =>
    request(casePath(caseId, `/packets/${encodeURIComponent(packetId)}/requirements/${encodeURIComponent(requirementId)}/links`), {
      ...options,
      method: 'POST',
      body: payload,
    }),
  createPacketQueryAnswerArtifact: (caseId, packetId, requirementId, payload, options) =>
    request(casePath(caseId, `/packets/${encodeURIComponent(packetId)}/requirements/${encodeURIComponent(requirementId)}/artifacts/query-answer`), {
      ...options,
      method: 'POST',
      body: payload,
    }),
  exportPacketQueryAnswerArtifact: (caseId, packetId, requirementId, artifactId, params = {}, options = {}) =>
    requestBlob(
      casePath(
        caseId,
        `/packets/${encodeURIComponent(packetId)}/requirements/${encodeURIComponent(requirementId)}/artifacts/${encodeURIComponent(artifactId)}/export.zip`,
      ),
      { ...options, query: params },
    ),
  exportPacket: (caseId, packetId, params = {}, options = {}) =>
    requestBlob(
      casePath(caseId, `/packets/${encodeURIComponent(packetId)}/export.zip`),
      { ...options, query: params },
    ),
  unlinkPacketRequirementDocument: (caseId, packetId, requirementId, linkId, options) =>
    request(casePath(caseId, `/packets/${encodeURIComponent(packetId)}/requirements/${encodeURIComponent(requirementId)}/links/${encodeURIComponent(linkId)}`), {
      ...options,
      method: 'DELETE',
    }),
  updatePacketRequirementDocumentLink: (caseId, packetId, requirementId, linkId, payload, options) =>
    request(casePath(caseId, `/packets/${encodeURIComponent(packetId)}/requirements/${encodeURIComponent(requirementId)}/links/${encodeURIComponent(linkId)}`), {
      ...options,
      method: 'PATCH',
      body: payload,
    }),
  createPacketRequirementFolder: (caseId, packetId, requirementId, payload, options) =>
    request(casePath(caseId, `/packets/${encodeURIComponent(packetId)}/requirements/${encodeURIComponent(requirementId)}/folders`), {
      ...options,
      method: 'POST',
      body: payload,
    }),
  updatePacketRequirementFolder: (caseId, packetId, requirementId, folderId, payload, options) =>
    request(casePath(caseId, `/packets/${encodeURIComponent(packetId)}/requirements/${encodeURIComponent(requirementId)}/folders/${encodeURIComponent(folderId)}`), {
      ...options,
      method: 'PATCH',
      body: payload,
    }),
  deletePacketRequirementFolder: (caseId, packetId, requirementId, folderId, options) =>
    request(casePath(caseId, `/packets/${encodeURIComponent(packetId)}/requirements/${encodeURIComponent(requirementId)}/folders/${encodeURIComponent(folderId)}`), {
      ...options,
      method: 'DELETE',
    }),
  getCaseSummary: (caseId, options) => request(casePath(caseId, '/summary'), options),
  getReadinessResolvePlan: (caseId, options) =>
    request(casePath(caseId, '/readiness/resolve-plan'), options),
  resolveAllReadiness: (caseId, payload = {}, options) =>
    request(casePath(caseId, '/readiness/resolve-all'), { ...options, method: 'POST', body: payload }),
  getDocuments: (caseId, params = {}, options = {}) =>
    request(casePath(caseId, '/documents'), { ...options, query: params }),
  getDocumentRollups: (caseId, params = {}, options = {}) =>
    request(casePath(caseId, '/documents/rollups'), { ...options, query: params }),
  getCategoryQa: (caseId, params = {}, options = {}) =>
    request(casePath(caseId, '/category-qa'), { ...options, query: params }),
  getCategoryQaResolvePlan: (caseId, params = {}, options = {}) =>
    request(casePath(caseId, '/category-qa/resolve-plan'), { ...options, query: params }),
  resolveCategoryQaAction: (caseId, payload = {}, options = {}) =>
    request(casePath(caseId, '/category-qa/resolve'), { ...options, method: 'POST', body: payload }),
  createCategoryQaReviewDecision: (caseId, payload = {}, options = {}) =>
    request(casePath(caseId, '/category-qa/review-decisions'), { ...options, method: 'POST', body: payload }),
  updateCategoryQaReviewDecision: (caseId, payload = {}, options = {}) =>
    request(casePath(caseId, '/category-qa/review-decisions'), { ...options, method: 'PATCH', body: payload }),
  getDocumentExportGuardrails: (caseId, params = {}, options = {}) =>
    request(casePath(caseId, '/documents/export-guardrails'), { ...options, query: params }),
  requestDocumentProcessing: (caseId, payload = {}, options = {}) =>
    request(casePath(caseId, '/documents/processing-request'), { ...options, method: 'POST', body: payload }),
  exportDocuments: (caseId, params = {}, options = {}) =>
    requestBlob(casePath(caseId, '/documents/export.zip'), { ...options, query: params }),
  getDocument: (caseId, fileId, options) =>
    request(casePath(caseId, `/documents/${encodeURIComponent(fileId)}`), options),
  reviewCountIdentity: (caseId, collectionId, payload, options) =>
    request(casePath(caseId, `/query/counts/${encodeURIComponent(collectionId)}/identity`), {
      ...options, method: 'POST', body: payload,
    }),
  countAudience: (caseId, collectionId, options) =>
    request(casePath(caseId, `/query/counts/${encodeURIComponent(collectionId)}/audience`), options),
  linkedReviews: (caseId, file, options) =>
    request(casePath(caseId, `/query/counts/${encodeURIComponent(file.upload_id)}/linked-reviews?digest=${encodeURIComponent(file.digest)}`), options),
  conversationPreview: (caseId, collectionId, file, body, options) =>
    request(casePath(caseId, `/query/counts/${encodeURIComponent(collectionId)}/conversation-preview?digest=${encodeURIComponent(file.digest)}`), {
      ...options, method: 'POST', body: { ...body, upload_id: file.upload_id },
    }),
  conversationReview: (caseId, collectionId, body, options) =>
    request(casePath(caseId, `/query/counts/${encodeURIComponent(collectionId)}/conversation-review`), {
      ...options, method: 'POST', body,
    }),
  manualIdentity: (caseId, collectionId, body, options) =>
    request(casePath(caseId, `/query/counts/${encodeURIComponent(collectionId)}/manual-identity`), {
      ...options, method: 'POST', body,
    }),
  resolveIdentity: (caseId, collectionId, body, options) =>
    request(casePath(caseId, `/query/counts/${encodeURIComponent(collectionId)}/identity-resolution`), {
      ...options, method: 'POST', body,
    }),
  deferredIdentities: (caseId, options) => request(casePath(caseId, '/query/identity-deferred'), options),
  getIdentityImpact: (caseId, collectionId, options) =>
    request(casePath(caseId, `/query/counts/${encodeURIComponent(collectionId)}/identity-impact`), options),
  getSavedCount: (caseId, collectionId, query, options) =>
    request(casePath(caseId, `/query/counts/${encodeURIComponent(collectionId)}`), { ...options, query }),
  getQuerySource: (caseId, anchorId, contentHash, decisionIds = [], options = {}) =>
    request(casePath(caseId, `/query/sources/${encodeURIComponent(anchorId)}`), { ...options, query: { content_hash: contentHash, decision_ids: decisionIds.join(',') } }),
  previewDocument: (caseId, fileId, options = {}) =>
    requestBlob(casePath(caseId, `/documents/${encodeURIComponent(fileId)}/preview`), options),
  createDocumentRemovalPlan: (caseId, fileId, payload = {}, options = {}) =>
    request(casePath(caseId, `/documents/${encodeURIComponent(fileId)}/remove-plan`), {
      ...options,
      method: 'POST',
      body: payload,
    }),
  excludeDocument: (caseId, fileId, payload = {}, options = {}) =>
    request(casePath(caseId, `/documents/${encodeURIComponent(fileId)}/exclude`), {
      ...options,
      method: 'POST',
      body: payload,
    }),
  getEntities: (caseId, params = {}, options = {}) =>
    request(casePath(caseId, '/entities'), { ...options, query: params }),
  auditEntityReviewStatus: (caseId, payload = {}, options = {}) =>
    request(casePath(caseId, '/entities/review-audit'), { ...options, method: 'POST', body: payload }),
  createEntity: (caseId, payload = {}, options = {}) =>
    request(casePath(caseId, '/entities'), { ...options, method: 'POST', body: payload }),
  getEntity: (caseId, personId, options) =>
    request(casePath(caseId, `/entities/${encodeURIComponent(personId)}`), options),
  updateEntity: (caseId, personId, payload = {}, options = {}) =>
    request(casePath(caseId, `/entities/${encodeURIComponent(personId)}`), {
      ...options,
      method: 'PATCH',
      body: payload,
    }),
  updateEntityReviewStatus: (caseId, personId, payload = {}, options = {}) =>
    request(casePath(caseId, `/entities/${encodeURIComponent(personId)}/review-status`), {
      ...options,
      method: 'PATCH',
      body: payload,
    }),
  getEntityMergeSuggestions: (caseId, params = {}, options = {}) =>
    request(casePath(caseId, '/entities/merge-suggestions'), { ...options, query: params }),
  getContactEntityLinks: (caseId, params = {}, options = {}) =>
    request(casePath(caseId, '/entities/contact-links'), { ...options, query: params }),
  getContactEntityLinkContext: (caseId, contactEntityLinkId, params = {}, options = {}) =>
    request(casePath(caseId, `/entities/contact-links/${encodeURIComponent(contactEntityLinkId)}/context`), {
      ...options,
      query: params,
    }),
  reviewContactEntityLink: (caseId, contactEntityLinkId, payload, options) =>
    request(casePath(caseId, `/entities/contact-links/${encodeURIComponent(contactEntityLinkId)}/review`), {
      ...options,
      method: 'POST',
      body: payload,
    }),
  bulkReviewContactEntityLinks: (caseId, payload, options) =>
    request(casePath(caseId, '/entities/contact-links/review-bulk'), {
      ...options,
      method: 'POST',
      body: payload,
    }),
  reviewEntityAlias: (caseId, personId, payload, options) =>
    request(casePath(caseId, `/entities/${encodeURIComponent(personId)}/aliases/review`), {
      ...options,
      method: 'POST',
      body: payload,
    }),
  reassignEntityAlias: (caseId, personId, payload, options) =>
    request(casePath(caseId, `/entities/${encodeURIComponent(personId)}/aliases/reassign`), {
      ...options,
      method: 'POST',
      body: payload,
    }),
  previewEntityRoleResolution: (caseId, payload, options) =>
    request(casePath(caseId, '/entities/role-resolution/preview'), {
      ...options,
      method: 'POST',
      body: payload,
    }),
  createEntityRole: (caseId, personId, payload, options) =>
    request(casePath(caseId, `/entities/${encodeURIComponent(personId)}/roles`), {
      ...options,
      method: 'POST',
      body: payload,
    }),
  createEntityRelationship: (caseId, personId, payload, options) =>
    request(casePath(caseId, `/entities/${encodeURIComponent(personId)}/relationships`), {
      ...options,
      method: 'POST',
      body: payload,
    }),
  updateEntityRelationship: (caseId, personId, relationshipId, payload, options) =>
    request(casePath(caseId, `/entities/${encodeURIComponent(personId)}/relationships/${encodeURIComponent(relationshipId)}`), {
      ...options,
      method: 'PATCH',
      body: payload,
    }),
  createEntityContactPoint: (caseId, personId, payload, options) =>
    request(casePath(caseId, `/entities/${encodeURIComponent(personId)}/contact-points`), {
      ...options,
      method: 'POST',
      body: payload,
    }),
  createEntityMergeDecision: (caseId, payload, options) =>
    request(casePath(caseId, '/entities/merge-decisions'), { ...options, method: 'POST', body: payload }),
  presignDocumentUpload: (caseId, payload, options) =>
    request(casePath(caseId, '/documents/presign-upload'), { ...options, method: 'POST', body: payload }),
  registerDocumentUpload: (caseId, payload, options) =>
    request(casePath(caseId, '/documents/register-upload'), { ...options, method: 'POST', body: payload }),
  integrations: (caseId, options) => request(casePath(caseId, '/integrations'), options),
  checkAnswerChanges: (caseId, offset, options) =>
    request(casePath(caseId, `/integrations/changes?offset=${offset}`), options),
  rerunChangedAnswer: (caseId, key, token, options, identity = false) =>
    request(casePath(caseId, `/integrations/changes/${encodeURIComponent(key)}/rerun`),
      { ...options, method: 'POST', body: identity ? { token, identity } : { token } }),
  createUpgradePreview: (caseId, stage, options) =>
    request(casePath(caseId, '/integrations/previews'), { ...options, method: 'POST', body: { stage } }),
  getUpgradePreview: (caseId, id, options) =>
    request(casePath(caseId, `/integrations/previews/${encodeURIComponent(id)}`), options),
  reviewFormat: (caseId, file, body, options) => request(
    casePath(caseId, `/integrations/${encodeURIComponent(file.upload_id)}/${encodeURIComponent(file.digest)}/review`),
    { ...options, method: 'POST', body }),
  integrationHistory: (caseId, file, options) => request(
    casePath(caseId, `/integrations/${encodeURIComponent(file.upload_id)}/${encodeURIComponent(file.digest)}/history`), options),
  integrationOriginal: (caseId, file, options) => requestBlob(
    casePath(caseId, `/integrations/${encodeURIComponent(file.upload_id)}/${encodeURIComponent(file.digest)}/original`), options),
  getSourceConnectors: (caseId, options) => request(casePath(caseId, '/source-connectors'), options),
  authorizeGoogleDrive: (caseId, payload, options) =>
    request(casePath(caseId, '/source-connectors/google-drive/authorize'), { ...options, method: 'POST', body: payload }),
  browseGoogleDrive: (caseId, sourceConnectionId, params = {}, options = {}) =>
    request(
      casePath(caseId, `/source-connectors/${encodeURIComponent(sourceConnectionId)}/google-drive/browse`),
      { ...options, query: params },
    ),
  searchGoogleDrive: (caseId, sourceConnectionId, params = {}, options = {}) =>
    request(
      casePath(caseId, `/source-connectors/${encodeURIComponent(sourceConnectionId)}/google-drive/search`),
      { ...options, query: params },
    ),
  reviewGoogleDriveNativeFiles: (caseId, sourceConnectionId, params = {}, options = {}) =>
    request(
      casePath(caseId, `/source-connectors/${encodeURIComponent(sourceConnectionId)}/google-drive/review-native-files`),
      { ...options, query: params },
    ),
  previewGoogleDriveFile: (caseId, sourceConnectionId, driveFileId, options = {}) =>
    requestBlob(
      casePath(caseId, `/source-connectors/${encodeURIComponent(sourceConnectionId)}/google-drive/files/${encodeURIComponent(driveFileId)}/preview`),
      options,
    ),
  importGoogleDriveFile: (caseId, sourceConnectionId, payload, options) =>
    request(
      casePath(caseId, `/source-connectors/${encodeURIComponent(sourceConnectionId)}/google-drive/import-file`),
      { ...options, method: 'POST', body: payload },
    ),
  syncGoogleDriveSource: (caseId, sourceConnectionId, payload = {}, options = {}) =>
    request(
      casePath(caseId, `/source-connectors/${encodeURIComponent(sourceConnectionId)}/google-drive/sync`),
      { ...options, method: 'POST', body: payload },
    ),
  syncGoogleDriveFiles: (caseId, sourceConnectionId, payload = {}, options = {}) =>
    request(
      casePath(caseId, `/source-connectors/${encodeURIComponent(sourceConnectionId)}/google-drive/sync-drive-files`),
      { ...options, method: 'POST', body: payload },
    ),
  syncSourceFiles: (caseId, payload = {}, options = {}) =>
    request(casePath(caseId, '/source-sync'), { ...options, method: 'POST', body: payload }),
  syncGoogleContacts: (caseId, sourceConnectionId, payload = {}, options = {}) =>
    request(
      casePath(caseId, `/source-connectors/${encodeURIComponent(sourceConnectionId)}/google-contacts/sync`),
      { ...options, method: 'POST', body: payload },
    ),
  getGoogleContacts: (caseId, sourceConnectionId, params = {}, options = {}) =>
    request(
      casePath(caseId, `/source-connectors/${encodeURIComponent(sourceConnectionId)}/google-contacts`),
      { ...options, query: params },
    ),
  getSourceWatchItems: (caseId, sourceConnectionId, options) =>
    request(casePath(caseId, `/source-connectors/${encodeURIComponent(sourceConnectionId)}/watch-items`), options),
  addSourceWatchItem: (caseId, sourceConnectionId, payload, options) =>
    request(casePath(caseId, `/source-connectors/${encodeURIComponent(sourceConnectionId)}/watch-items`), {
      ...options,
      method: 'POST',
      body: payload,
    }),
  resolveGoogleDriveWatchItems: (caseId, sourceConnectionId, payload = {}, options) =>
    request(
      casePath(caseId, `/source-connectors/${encodeURIComponent(sourceConnectionId)}/google-drive/resolve-watch-items`),
      { ...options, method: 'POST', body: payload },
    ),
  deactivateSourceWatchItem: (caseId, sourceConnectionId, sourceWatchItemId, options) =>
    request(
      casePath(caseId, `/source-connectors/${encodeURIComponent(sourceConnectionId)}/watch-items/${encodeURIComponent(sourceWatchItemId)}/deactivate`),
      { ...options, method: 'POST' },
    ),
  disconnectSourceConnector: (caseId, sourceConnectionId, payload = {}, options = {}) =>
    request(casePath(caseId, `/source-connectors/${encodeURIComponent(sourceConnectionId)}/disconnect`), {
      ...options,
      method: 'POST',
      body: payload,
    }),
  getCaseMemberships: (caseId, options) => request(casePath(caseId, '/memberships'), options),
  getCaseInvitations: (caseId, options) => request(casePath(caseId, '/invitations'), options),
  getCaseEmailMessages: (caseId, options) => request(casePath(caseId, '/email-messages'), options),
  getAiRuntime: (caseId, options) => request(casePath(caseId, '/admin/ai-runtime'), options),
  updateAiRuntime: (caseId, payload, options) =>
    request(casePath(caseId, '/admin/ai-runtime'), { ...options, method: 'PATCH', body: payload }),
  createCaseInvitation: (caseId, payload, options) =>
    request(casePath(caseId, '/invitations'), { ...options, method: 'POST', body: payload }),
  cancelCaseInvitation: (caseId, invitationId, options) =>
    request(casePath(caseId, `/invitations/${encodeURIComponent(invitationId)}/cancel`), {
      ...options,
      method: 'POST',
    }),
  resendCaseInvitationEmail: (caseId, invitationId, options) =>
    request(casePath(caseId, `/invitations/${encodeURIComponent(invitationId)}/resend-email`), {
      ...options,
      method: 'POST',
    }),
  revokeCaseMember: (caseId, userId, options) =>
    request(casePath(caseId, `/memberships/${encodeURIComponent(userId)}/revoke`), {
      ...options,
      method: 'POST',
    }),
  getRawParity: (caseId, options) => request(casePath(caseId, '/raw-parity'), options),
  getCaseHealth: (caseId, options) => request(casePath(caseId, '/health'), options),
  getStorageHealth: (caseId, options) =>
    request(casePath(caseId, '/storage/health'), options),
  getGraphHealth: (caseId, options) =>
    request(casePath(caseId, '/graph/health'), options),
  getQueueHealth: (caseId, options) =>
    request(casePath(caseId, '/queue/health'), options),
  getSourceAlignmentLatest: (caseId, options) =>
    request(casePath(caseId, '/source-alignment/latest'), options),
  getQueryConversations: (caseId, params = {}, options = {}) =>
    request(casePath(caseId, '/query/conversations'), { ...options, query: params }),
  createQueryConversation: (caseId, payload, options) =>
    request(casePath(caseId, '/query/conversations'), { ...options, method: 'POST', body: payload }),
  getQueryConversation: (caseId, conversationId, options) =>
    request(casePath(caseId, `/query/conversations/${encodeURIComponent(conversationId)}`), options),
  queryCase: (caseId, payload, options) =>
    request(casePath(caseId, '/query'), { ...options, method: 'POST', body: payload }),
  createQueryJob: (caseId, payload, options) =>
    request(casePath(caseId, '/query/jobs'), { ...options, method: 'POST', body: payload }),
  cancelQueryJob: (caseId, jobId, options) =>
    request(casePath(caseId, `/query/jobs/${encodeURIComponent(jobId)}/cancel`), { ...options, method: 'POST' }),
  exportQueryAnswer: (caseId, params = {}, options = {}) =>
    requestBlob(casePath(caseId, '/query/export.zip'), { ...options, query: params }),
  createQueryFeedback: (caseId, payload, options) =>
    request(casePath(caseId, '/query/feedback'), { ...options, method: 'POST', body: payload }),
  queryHelp: (caseId, payload, options) =>
    request(casePath(caseId, '/help/query'), { ...options, method: 'POST', body: payload }),
  createSupportRecord: (caseId, payload, options) =>
    request(casePath(caseId, '/support-records'), { ...options, method: 'POST', body: payload }),
  getSupportRecords: (caseId, params = {}, options = {}) =>
    request(casePath(caseId, '/support-records'), { ...options, query: params }),
  getBaselineTests: (caseId, options) =>
    request(casePath(caseId, '/tests/baseline'), options),
  getBaselineTestRuns: (caseId, params = {}, options = {}) =>
    request(casePath(caseId, '/tests/baseline/runs'), { ...options, query: params }),
  getQueryQualityMetricRuns: (caseId, params = {}, options = {}) =>
    request(casePath(caseId, '/tests/metrics/query-quality/runs'), { ...options, query: params }),
  getQueryQualityMetrics: (caseId, params = {}, options = {}) =>
    request(casePath(caseId, '/tests/metrics/query-quality'), { ...options, query: params }),
  queueBaselineTestRun: (caseId, payload, options) =>
    request(casePath(caseId, '/tests/baseline/run'), { ...options, method: 'POST', body: payload }),
  createBaselineTestReview: (caseId, payload, options) =>
    request(casePath(caseId, '/tests/baseline/reviews'), { ...options, method: 'POST', body: payload }),
  runStorageSmoke: (caseId, options) =>
    request(casePath(caseId, '/storage/smoke'), { ...options, method: 'POST' }),
  getJobs: (caseId, params = {}, options = {}) =>
    request(casePath(caseId, '/jobs'), { ...options, query: params }),
  getJob: (caseId, jobId, options) =>
    request(casePath(caseId, `/jobs/${encodeURIComponent(jobId)}`), options),
  getJobEventsWebSocketUrl: (caseId, jobId) =>
    webSocketUrl(casePath(caseId, `/jobs/${encodeURIComponent(jobId)}/events/ws`)),
  createJob: (caseId, payload, options) =>
    request(casePath(caseId, '/jobs'), { ...options, method: 'POST', body: payload }),
  cancelJob: (caseId, jobId, options) =>
    request(casePath(caseId, `/jobs/${encodeURIComponent(jobId)}/cancel`), { ...options, method: 'POST' }),
  archiveJob: (caseId, jobId, options) =>
    request(casePath(caseId, `/jobs/${encodeURIComponent(jobId)}/archive`), { ...options, method: 'POST' }),
  retryJob: (caseId, jobId, options) =>
    request(casePath(caseId, `/jobs/${encodeURIComponent(jobId)}/retry`), { ...options, method: 'POST' }),
};
