import {
  ArrowLeft,
  ChevronDown,
  CheckCircle2,
  ClipboardCheck,
  Download,
  Eye,
  FileText,
  FileUp,
  Folder,
  FolderPlus,
  FolderOpen,
  Info,
  Link2,
  Loader2,
  MoreVertical,
  PackageCheck,
  Paperclip,
  Pencil,
  Plus,
  RefreshCw,
  Save,
  Search,
  StickyNote,
  Trash2,
  Upload,
  UploadCloud,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import DocumentPreviewPanel from '../components/DocumentPreviewPanel';
import EmptyState from '../components/EmptyState';
import ErrorPanel from '../components/ErrorPanel';
import PacketExportPanel from '../components/PacketExportPanel';
import PageHeader from '../components/PageHeader';
import ProgressMeter from '../components/ProgressMeter';
import RequestFingerprint from '../components/RequestFingerprint';
import StatusBadge from '../components/StatusBadge';
import { useApiStatus } from '../context/ApiStatusContext';
import { useEvidenceAuth } from '../context/AuthContext';
import { useCaseContext } from '../context/CaseContext';
import { useOperatorMode } from '../context/OperatorModeContext';
import { evidenceApi } from '../services/evidenceApi';
import { evidenceCasePath } from '../utils/caseRouting';
import { documentUserStatus } from '../utils/documentStatus';
import { formatCount, formatDateTime, humanizeKey } from '../utils/formatters';
import {
  PACKET_EXPORT_PHASE,
  assessPacketExportPreflight,
  assessPacketExportResult,
  emptyPacketExportState,
  packetExportStateFromError,
  preparingPacketExportState,
} from '../utils/packetExport';

const REQUIREMENT_STATUS_OPTIONS = [
  {
    value: 'needed',
    label: 'Needed',
    helper: 'You may need to add a document or note for this item.',
  },
  {
    value: 'added',
    label: 'Added',
    helper: 'You marked this checklist item as covered.',
  },
  {
    value: 'needs_attention',
    label: 'Needs attention',
    helper: 'This item needs a document, note, or decision.',
  },
  {
    value: 'may_not_apply',
    label: 'May not apply',
    helper: 'You marked this item as possibly not relevant to your situation.',
  },
  {
    value: 'skipped',
    label: 'Skipped',
    helper: 'You chose to skip this item for now.',
  },
];

const REQUIREMENT_STATUS_MAP = Object.fromEntries(REQUIREMENT_STATUS_OPTIONS.map((item) => [item.value, item]));
const COVERED_STATUSES = ['added', 'may_not_apply', 'skipped'];
const ATTENTION_STATUSES = ['needs_attention'];
const GOOGLE_FOLDER_MIME_TYPE = 'application/vnd.google-apps.folder';
const REQUIREMENT_UPLOAD_GUIDANCE = {
  financial_affidavit_draft_form: [
    'Draft or completed Florida financial affidavit form 12.902(b) or 12.902(c), if you already have one.',
    'Notes or questions about which financial affidavit form applies.',
    'Child support worksheet notes if child support is part of the case.',
  ],
  income_employment: [
    'Recent pay stubs or other earned-income proof. Florida guidance may call for the 3 months before the financial affidavit is served.',
    'Income from any other source if it is not already shown on pay stubs.',
    'Employment changes, bonuses, payouts, cash income, or non-recurring income notes if they apply.',
  ],
  tax_returns_documents: [
    'Complete federal and state personal income tax returns for the past 3 years, with attachments and schedules.',
    'W-2, 1099, and K-1 forms for the past year if that tax return has not been prepared.',
    'Gift, foreign, state, business, partnership, corporate, or trust tax returns if they apply.',
  ],
  bank_account_statements: [
    'Checking account statements. Florida guidance may call for the last 3 months.',
    'Statements for savings, money market, certificate of deposit, and similar accounts for the last 12 months.',
    'Canceled checks or registers for accounts with check-writing privileges, if available.',
  ],
  digital_wallets_payment_apps: [
    'Most recent statement and the past 12 months of virtual-currency or digital-asset transaction records, if applicable.',
    'Payment app transfer history or balance screenshots if those accounts are relevant to income, expenses, debts, or support.',
    'Notes if you do not use these accounts or they may not apply.',
  ],
  debts_liabilities: [
    'Credit card and charge account statements or other debt records. Florida guidance may call for records as of filing and the prior 3 months.',
    'Promissory notes, loan records, liens, judgments, or other money owed by either party.',
    'Current lease agreements and debt balance records if they apply.',
  ],
  housing_recurring_expenses: [
    'Rent, mortgage, lease, property, or housing payment records.',
    'Utility, transportation, insurance, food, and recurring household expense records used for your affidavit numbers.',
    'Short notes explaining recurring expenses if documents are not available.',
  ],
  insurance_benefits_retirement: [
    'Insurance declarations page, last periodic statement, and past 12 months of life insurance statements.',
    'Current health and dental insurance cards covering either party or dependent children.',
    'Most recent and past 12 months of retirement, pension, deferred compensation, 401(k), IRA, or similar statements.',
  ],
  business_self_employment: [
    'Business, partnership, corporate, or trust tax returns for the last 3 tax years if you have an ownership interest.',
    'Business bank statements, profit/loss records, invoices, account balances, or self-employment income records.',
    'Business ownership/status note if this may not apply or documents are incomplete.',
  ],
  child_household_support_expenses: [
    'Childcare, school, medical, dental, insurance, therapy, activity, or household support expense records if they apply.',
    'Support payments, household support transfers, or reimbursement records.',
    'Notes for child-related expenses that do not have a document yet.',
  ],
  orders_agreements_support_obligations: [
    'Existing child support, alimony/spousal support, or other financial orders if they apply.',
    'Written agreements, settlement terms, premarital or marital agreements, or support obligation records.',
    'Court notices or orders related to financial disclosure.',
  ],
  notes_questions: [
    'Questions for your lawyer, trusted helper, or your own review.',
    'A missing documents list.',
    'Items to verify before sharing, serving, or filing anything.',
  ],
};

const STANDARD_PACKET_FOLDERS = {
  financial_affidavit_draft_form: [
    { label: 'Draft financial affidavit worksheet', description: 'Draft form, worksheet notes, or prepared values for review.' },
    { label: 'Florida affidavit form notes', description: 'Questions about form 12.902(b), 12.902(c), or which form may apply.' },
    { label: 'Questions for review', description: 'Questions to check before sharing, serving, or filing.' },
    { label: 'Supporting notes', description: 'Notes that explain missing or uncertain affidavit items.' },
  ],
  income_employment: [
    { label: 'Pay stubs', description: 'Recent pay stubs or earned-income proof. Add custom folders by employer if helpful.' },
    { label: 'W-2 forms', description: 'W-2 forms and related wage records.' },
    { label: '1099 forms', description: '1099 income forms and backup records.' },
    { label: 'K-1 forms', description: 'K-1 income forms if they apply.' },
    { label: 'Employment change records', description: 'Job changes, offer letters, separation records, or similar documents.' },
    { label: 'Bonus, payout, or non-recurring income', description: 'Bonus, cash income, payout, or one-time income records.' },
    { label: 'Other income records', description: 'Other income records or notes.' },
  ],
  tax_returns_documents: [
    { label: 'Personal tax returns', description: 'Personal federal tax returns and attachments.' },
    { label: 'State tax returns', description: 'State tax returns if they apply.' },
    { label: 'Gift or other tax returns', description: 'Gift, foreign, or other tax returns if they apply.' },
    { label: 'W-2 / 1099 / K-1 backup', description: 'Income forms used to support tax return records.' },
    { label: 'IRS or state notices', description: 'Tax notices, estimates, or correspondence.' },
    { label: 'Tax preparer notes or estimates', description: 'Preparer notes, estimates, or questions.' },
    { label: 'Not-yet-filed notes', description: 'Notes explaining returns that are not filed yet.' },
  ],
  bank_account_statements: [
    { label: 'Checking accounts', description: 'Checking statements. Add custom folders by institution or account.' },
    { label: 'Savings accounts', description: 'Savings account statements grouped by institution or account.' },
    { label: 'Money market accounts', description: 'Money market account statements.' },
    { label: 'Certificates of deposit', description: 'Certificate of deposit statements or account records.' },
    { label: 'Closed accounts', description: 'Closed account statements or closing records.' },
    { label: 'Other account statements', description: 'Other bank, credit union, brokerage, or similar account records.' },
  ],
  digital_wallets_payment_apps: [
    { label: 'PayPal', description: 'PayPal balances, statements, transfers, or screenshots.' },
    { label: 'Venmo', description: 'Venmo transfers, balances, or screenshots.' },
    { label: 'Cash App', description: 'Cash App transfers, balances, or screenshots.' },
    { label: 'Apple Cash', description: 'Apple Cash records if they apply.' },
    { label: 'Zelle records', description: 'Zelle transfers or bank screenshots showing transfers.' },
    { label: 'Other payment apps', description: 'Other payment or transfer app records.' },
  ],
  debts_liabilities: [
    { label: 'Credit cards and charge accounts', description: 'Credit card and charge account statements.' },
    { label: 'Auto loans', description: 'Auto loan statements or payoff records.' },
    { label: 'Student loans', description: 'Student loan statements or balance records.' },
    { label: 'Personal loans', description: 'Personal loan statements, notes, or balance records.' },
    { label: 'Family or friend loans', description: 'Loan notes, messages, or support records if they apply.' },
    { label: 'Mortgage or real estate debt', description: 'Mortgage, lien, or real estate debt records.' },
    { label: 'Tax debt or estimated tax liability', description: 'Tax debt notices, estimates, or notes.' },
    { label: 'Other debts', description: 'Other debt or liability records.' },
  ],
  housing_recurring_expenses: [
    { label: 'Rent or mortgage payments', description: 'Rent, mortgage, or housing payment proof.' },
    { label: 'Lease or housing agreement', description: 'Lease, rental agreement, or housing contract.' },
    { label: 'Utilities', description: 'Electric, water, gas, internet, phone, or similar utility records.' },
    { label: 'Insurance expenses', description: 'Insurance bills or payment records.' },
    { label: 'Transportation expenses', description: 'Vehicle, rideshare, fuel, toll, or commute records.' },
    { label: 'Food and household expenses', description: 'Recurring household expense records.' },
    { label: 'Other recurring expenses', description: 'Other recurring bills or explanations.' },
  ],
  insurance_benefits_retirement: [
    { label: 'Health insurance', description: 'Health insurance cards, plan records, or premium records.' },
    { label: 'Dental or vision insurance', description: 'Dental or vision insurance records.' },
    { label: 'Life insurance', description: 'Life insurance declarations or statements.' },
    { label: 'Retirement accounts', description: 'Retirement account statements such as 401(k), IRA, or similar accounts.' },
    { label: 'Pension or deferred compensation', description: 'Pension, deferred compensation, or benefit records.' },
    { label: 'Employer benefits', description: 'Employer benefit records.' },
    { label: 'Benefit deduction records', description: 'Payroll deductions or benefit deduction records.' },
  ],
  business_self_employment: [
    { label: 'Business tax returns', description: 'Business, partnership, corporate, or trust tax returns.' },
    { label: 'Business bank statements', description: 'Business bank statements grouped by business or account.' },
    { label: 'Profit and loss records', description: 'Profit/loss statements and accounting summaries.' },
    { label: 'Invoices and payment records', description: 'Invoices, receipts, and payment records.' },
    { label: 'Account balances', description: 'Business account balance records.' },
    { label: 'Business ownership or status records', description: 'Ownership, corporate, partnership, trust, or status records.' },
    { label: 'Corporate, partnership, or trust records', description: 'Entity records or agreements if they apply.' },
    { label: 'Self-employment income records', description: 'Self-employment income support.' },
  ],
  child_household_support_expenses: [
    { label: 'Child care expenses', description: 'Daycare, babysitting, aftercare, or child care records.' },
    { label: 'School expenses', description: 'School, supplies, fees, activities, or tuition records.' },
    { label: 'Medical or health expenses', description: 'Medical, dental, therapy, or health-related expense records.' },
    { label: 'Insurance for child/dependents', description: 'Insurance records for children or dependents.' },
    { label: 'Transportation or travel expenses', description: 'Transportation or travel expenses related to children or household support.' },
    { label: 'Support transfers or remittances', description: 'Support payments, transfers, remittances, or reimbursements.' },
    { label: 'Other household support', description: 'Other child or household support expenses.' },
  ],
  orders_agreements_support_obligations: [
    { label: 'Child support orders', description: 'Existing child support orders if they apply.' },
    { label: 'Spousal support or alimony orders', description: 'Existing spousal support or alimony orders if they apply.' },
    { label: 'Other financial court orders', description: 'Other court orders related to money, property, or disclosure.' },
    { label: 'Written agreements', description: 'Written agreements or settlement terms.' },
    { label: 'Premarital or marital agreements', description: 'Premarital or marital agreements if they apply.' },
    { label: 'Modification-related agreements', description: 'Documents related to modification requests or agreements.' },
    { label: 'Financial disclosure notices/orders', description: 'Notices or orders about financial disclosure.' },
  ],
  notes_questions: [
    { label: 'Questions for lawyer', description: 'Questions for a lawyer, trusted helper, or your own review.' },
    { label: 'Missing documents', description: 'A list of documents you still need to find.' },
    { label: 'Items to verify', description: 'Items that need another look before sharing or filing.' },
    { label: 'Explanation notes', description: 'Notes explaining context or gaps.' },
    { label: 'May not apply notes', description: 'Notes for items you believe may not apply.' },
  ],
};

function normalizeStatus(value) {
  return String(value || '').toLowerCase();
}

function packetStatusLabel(status) {
  const normalized = normalizeStatus(status || 'not_started');
  if (normalized === 'not_started') return 'Not started';
  if (normalized === 'in_progress') return 'In progress';
  if (normalized === 'needs_attention') return 'Needs attention';
  if (normalized === 'complete') return 'Complete';
  return humanizeKey(normalized);
}

function statusTone(status) {
  const normalized = normalizeStatus(status);
  if (normalized === 'complete' || normalized === 'added') return 'succeeded';
  if (normalized === 'in_progress') return 'running';
  if (normalized === 'needs_attention' || normalized === 'needed') return 'needs_review';
  if (normalized === 'may_not_apply' || normalized === 'skipped' || normalized === 'not_started') return 'pending';
  return normalized || 'unknown';
}

function coverageFromPacket(packet) {
  const summary = packet?.requirements_status_summary || {};
  const requirements = Array.isArray(packet?.requirements) ? packet.requirements : [];
  const counts = summary.counts_by_status || {};
  const total = Number(summary.total_requirements ?? requirements.length ?? 0);
  const responded = Number(summary.responded_requirements ?? COVERED_STATUSES.reduce((sum, key) => sum + Number(counts[key] || 0), 0));
  const open = Number(summary.open_requirements ?? Number(counts.needed || 0) + Number(counts.needs_attention || 0));
  const percent = total > 0 ? Math.round((responded / total) * 100) : 0;
  return {
    counts,
    total,
    responded,
    open,
    percent,
    complete: Boolean(summary.packet_complete),
    definition: summary.packet_complete_definition,
  };
}

function groupRequirements(requirements = []) {
  const groups = new Map();
  requirements.forEach((requirement) => {
    const group = requirement.group_label || requirement.group || 'Checklist';
    if (!groups.has(group)) {
      groups.set(group, []);
    }
    groups.get(group).push(requirement);
  });
  return Array.from(groups.entries()).map(([group, items]) => ({ group, items }));
}

function friendlyError(error) {
  const detail = error?.payload?.detail;
  if (typeof detail === 'string') return detail;
  if (detail?.user_message) return detail.user_message;
  if (detail?.display_message) return detail.display_message;
  return error?.message || 'Packet request failed.';
}

function downloadFileName(value, fallback) {
  const raw = String(value || '').trim();
  if (!raw) return fallback;
  try {
    return decodeURIComponent(raw.replace(/^filename="?|"?$/gi, '')) || fallback;
  } catch {
    return raw || fallback;
  }
}

function googleDriveReconnectDetail(error) {
  const detail = error?.payload?.detail;
  if (!detail || typeof detail !== 'object') {
    return null;
  }
  const issueState = String(detail.issue_state || detail.status || '').toLowerCase();
  const actionLabel = String(detail.action_label || '').toLowerCase();
  if (
    issueState === 'google_drive_reconnect_required' ||
    issueState === 'needs_reconnect' ||
    actionLabel.includes('reconnect google drive')
  ) {
    return detail;
  }
  return null;
}

function googleDriveImportErrorMessage(error) {
  const message = friendlyError(error);
  if (!message || message === 'Internal Server Error' || Number(error?.status) >= 500) {
    return 'Google Drive could not import this file right now. Try again, or choose fewer files and import them in smaller groups.';
  }
  return message;
}

function googleDriveErrorTitle(error) {
  if (googleDriveReconnectDetail(error)) {
    return 'Google Drive connection needs attention';
  }
  const detail = error?.payload?.detail;
  const issueState = typeof detail === 'object' ? String(detail.issue_state || '').toLowerCase() : '';
  if (issueState.includes('import') || Number(error?.status) >= 500 || friendlyError(error) === 'Internal Server Error') {
    return 'Google Drive import needs attention';
  }
  return 'Google Drive connection needs attention';
}

function documentDisplayName(document) {
  return document?.filename || document?.original_filename || document?.file_name || document?.document_id || document?.file_id || document?.upload_id || 'Document';
}

function documentFileId(document) {
  return document?.file_id || document?.document_id || document?.upload_id || document?.matched_s3_upload_id || '';
}

function formatBytes(value) {
  const numeric = Number(value || 0);
  if (!numeric) return 'Unknown size';
  if (numeric < 1024) return `${numeric.toLocaleString()} B`;
  if (numeric < 1024 * 1024) return `${(numeric / 1024).toFixed(1)} KB`;
  return `${(numeric / 1024 / 1024).toFixed(1)} MB`;
}

function folderLabelKey(value) {
  return String(value || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function packetFolderId(folder) {
  return folder?.folder_id || folder?.packet_folder_id || folder?.user_folder_id || folder?.id || '';
}

function packetFolderParentId(folder) {
  const metadata = metadataObject(folder?.metadata_json);
  return folder?.parent_folder_id ||
    folder?.parent_packet_folder_id ||
    folder?.parent_user_folder_id ||
    metadata.parent_folder_id ||
    '';
}

function packetFolderOptionRows(folders = []) {
  const folderById = new Map();
  const childrenByParent = new Map();
  folders.forEach((folder) => {
    const folderId = packetFolderId(folder);
    if (!folderId) return;
    folderById.set(folderId, folder);
  });
  folders.forEach((folder) => {
    const folderId = packetFolderId(folder);
    if (!folderId) return;
    const parentId = packetFolderParentId(folder);
    if (parentId && folderById.has(parentId)) {
      if (!childrenByParent.has(parentId)) childrenByParent.set(parentId, []);
      childrenByParent.get(parentId).push(folder);
    } else {
      if (!childrenByParent.has('')) childrenByParent.set('', []);
      childrenByParent.get('').push(folder);
    }
  });

  const rows = [];
  const walk = (parentId = '', depth = 0) => {
    const children = childrenByParent.get(parentId) || [];
    children.forEach((folder) => {
      const folderId = packetFolderId(folder);
      rows.push({
        value: folderId,
        label: folder.label || 'Folder',
        depth,
      });
      walk(folderId, depth + 1);
    });
  };
  walk();
  return rows;
}

function standardFoldersForRequirement(requirement) {
  return STANDARD_PACKET_FOLDERS[requirement?.requirement_id] || [];
}

function requirementAnchorId(requirementId) {
  return `packet-requirement-${String(requirementId || 'item').replace(/[^a-zA-Z0-9_-]/g, '-')}`;
}

function packetSectionAnchorId(group) {
  return `packet-section-${String(group || 'section').replace(/[^a-zA-Z0-9_-]/g, '-')}`;
}

function packetExportRevision(packet) {
  if (!packet) {
    return '';
  }
  return JSON.stringify({
    packetId: packet.packet_id,
    status: packet.status,
    updatedAt: packet.updated_at,
    requirements: (packet.requirements || []).map((requirement) => ({
      id: requirement.requirement_id,
      status: requirement.status,
      note: requirement.user_note,
      attentionReason: requirement.attention_reason,
      updatedAt: requirement.updated_at,
      links: (requirement.links || []).map((link) => ({
        id: linkRecordId(link),
        folderId: linkFolderId(link),
        fileId: documentFileId(link.document || link),
        updatedAt: link.updated_at,
      })),
      folders: (requirement.user_folders || []).map((folder) => ({
        id: packetFolderId(folder),
        parentId: packetFolderParentId(folder),
        label: folder.label,
        description: folder.description,
        status: folder.status,
        updatedAt: folder.updated_at,
      })),
      artifacts: (requirement.artifacts || requirement.generated_artifacts || []).map((artifact) => ({
        id: artifactRecordId(artifact),
        folderId: artifactFolderId(artifact),
        title: artifact.title,
        updatedAt: artifact.updated_at,
      })),
    })),
  });
}

function packetSectionShortLabel(group) {
  const normalized = String(group || '').trim().toUpperCase();
  const labels = {
    'FINANCIAL AFFIDAVIT DRAFT/FORM': 'Financial affidavit',
    'INCOME AND EMPLOYMENT': 'Income',
    'TAX RETURNS AND TAX DOCUMENTS': 'Taxes',
    'BANK AND ACCOUNT STATEMENTS': 'Bank accounts',
    'DIGITAL WALLETS AND PAYMENT APPS': 'Digital wallets',
    'DEBTS AND LIABILITIES': 'Debts',
    'HOUSING AND RECURRING EXPENSES': 'Housing',
    'INSURANCE, BENEFITS, AND RETIREMENT': 'Insurance & retirement',
    'BUSINESS INTERESTS OR SELF-EMPLOYMENT': 'Business',
    'CHILD-RELATED OR HOUSEHOLD SUPPORT EXPENSES': 'Child/household support',
    'COURT ORDERS, AGREEMENTS, AND SUPPORT OBLIGATIONS': 'Court orders',
    'NOTES AND QUESTIONS': 'Notes',
  };
  return labels[normalized] || humanizeKey(group);
}

function linkPlacement(link) {
  const documentPlacement = link?.document?.packet_placement;
  if (documentPlacement && typeof documentPlacement === 'object') return documentPlacement;
  if (link?.packet_placement && typeof link.packet_placement === 'object') return link.packet_placement;
  const snapshotPlacement = link?.snapshot_metadata_json?.packet_placement;
  if (snapshotPlacement && typeof snapshotPlacement === 'object') return snapshotPlacement;
  return {};
}

function linkFolderId(link) {
  const placement = linkPlacement(link);
  return link?.folder_id || link?.packet_folder_id || link?.user_folder_id || placement.folder_id || '';
}

function linkFolderLabel(link) {
  const placement = linkPlacement(link);
  return String(link?.folder_label || link?.packet_folder_label || placement.folder_label || '').trim();
}

function linkRecordId(link) {
  return link?.packet_requirement_link_id || link?.link_id || link?.packet_link_id || '';
}

function linkDocument(link, linkedDocuments = []) {
  if (link?.document) return link.document;
  const linkIds = new Set([
    link?.file_id,
    link?.document_id,
    link?.upload_id,
    link?.matched_s3_upload_id,
  ].filter(Boolean));
  const contentHash = String(link?.content_hash || link?.snapshot_metadata_json?.content_hash || '').trim();
  const matched = linkedDocuments.find((item) => (
    linkIds.has(documentFileId(item)) ||
    linkIds.has(item?.file_id) ||
    linkIds.has(item?.document_id) ||
    linkIds.has(item?.upload_id) ||
    (contentHash && contentHash === String(item?.content_hash || '').trim())
  ));
  if (matched) return matched;
  return link?.snapshot_metadata_json || {};
}

function metadataObject(value) {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
}

function browserFolderUploadMetadata(link, document) {
  const linkMetadata = metadataObject(link?.metadata_json);
  const snapshotMetadata = metadataObject(link?.snapshot_metadata_json);
  const documentMetadata = metadataObject(document?.metadata_json);
  return metadataObject(
    link?.browser_folder_upload ||
    linkMetadata.browser_folder_upload ||
    snapshotMetadata.browser_folder_upload ||
    metadataObject(snapshotMetadata.metadata_json).browser_folder_upload ||
    document?.browser_folder_upload ||
    documentMetadata.browser_folder_upload,
  );
}

function uploadRelativePathForLink(link, document) {
  const folderMetadata = browserFolderUploadMetadata(link, document);
  return normalizeBrowserRelativePath(
    link?.relative_path ||
    link?.webkitRelativePath ||
    folderMetadata.relative_path ||
    folderMetadata.webkitRelativePath ||
    document?.relative_path ||
    document?.webkitRelativePath,
    documentDisplayName(document),
  );
}

function folderLabelFingerprint(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]+/g, '');
}

function firstPathSegmentLooksLikeFolder(segment, folderLabel) {
  const segmentKey = folderLabelFingerprint(segment);
  const labelKey = folderLabelFingerprint(folderLabel);
  return Boolean(segmentKey && labelKey && (labelKey.includes(segmentKey) || segmentKey.includes(labelKey)));
}

function childFolderPathForLink(link, document, parentFolderLabel, card = null) {
  const placedFolderLabel = linkFolderLabel(link);
  if (card?.type === 'folder' && placedFolderLabel && folderLabelKey(placedFolderLabel) === folderLabelKey(parentFolderLabel)) {
    return '';
  }
  const relativePath = uploadRelativePathForLink(link, document);
  if (!relativePath || relativePath === documentDisplayName(document)) {
    return '';
  }
  const segments = relativePath.split('/').map((segment) => segment.trim()).filter(Boolean);
  if (segments.length <= 1) {
    return '';
  }
  const folderSegments = segments.slice(0, -1);
  if (folderSegments.length > 1 && firstPathSegmentLooksLikeFolder(folderSegments[0], parentFolderLabel)) {
    folderSegments.shift();
  }
  return folderSegments.join(' / ');
}

function uploadFolderSegmentsForTarget(relativePath, fileName, parentFolderLabel = '') {
  const normalized = normalizeBrowserRelativePath(relativePath, fileName);
  if (!normalized || normalized === fileName) {
    return [];
  }
  const segments = normalized.split('/').map((segment) => segment.trim()).filter(Boolean);
  if (segments.length <= 1) {
    return [];
  }
  const folderSegments = segments.slice(0, -1);
  if (folderSegments.length > 1 && firstPathSegmentLooksLikeFolder(folderSegments[0], parentFolderLabel)) {
    folderSegments.shift();
  }
  return folderSegments;
}

function dragContainsType(event, typeName) {
  return Array.from(event?.dataTransfer?.types || []).includes(typeName);
}

function dragHasFiles(event) {
  return dragContainsType(event, 'Files');
}

function dragHasPacketFolder(event) {
  return dragContainsType(event, 'application/x-packet-folder');
}

function artifactPlacement(artifact) {
  if (artifact?.packet_placement && typeof artifact.packet_placement === 'object') return artifact.packet_placement;
  const metadataPlacement = artifact?.metadata_json?.packet_placement;
  if (metadataPlacement && typeof metadataPlacement === 'object') return metadataPlacement;
  return {};
}

function artifactFolderId(artifact) {
  const placement = artifactPlacement(artifact);
  return artifact?.folder_id || artifact?.packet_folder_id || artifact?.user_folder_id || placement.folder_id || '';
}

function artifactRecordId(artifact) {
  return artifact?.packet_artifact_id || artifact?.artifact_id || artifact?.id || '';
}

function artifactTitle(artifact) {
  return artifact?.title || artifact?.metadata_json?.title || 'Generated answer artifact';
}

function artifactContent(artifact) {
  const content = artifact?.content_json;
  return content && typeof content === 'object' ? content : {};
}

function artifactAnswer(artifact) {
  const content = artifactContent(artifact);
  return String(content.answer || content.query_response?.answer || artifact?.answer_preview || '').trim();
}

function artifactQuestion(artifact) {
  const content = artifactContent(artifact);
  return String(content.question || artifact?.question || '').trim();
}

function artifactCitations(artifact) {
  const content = artifactContent(artifact);
  const queryResponse = content.query_response && typeof content.query_response === 'object' ? content.query_response : {};
  const citations = Array.isArray(content.citations)
    ? content.citations
    : (Array.isArray(queryResponse.citations) ? queryResponse.citations : queryResponse.source_references);
  return Array.isArray(citations) ? citations.filter((item) => item && typeof item === 'object') : [];
}

function isInternalCitationMarker(value) {
  const normalized = String(value || '').trim().replace(/^\[/, '').replace(/\]$/, '').replace(/\s+/g, '').toLowerCase();
  return /^e\d{1,4}$/.test(normalized);
}

function packetCitationTarget(citation) {
  return citation?.source_target && typeof citation.source_target === 'object' ? citation.source_target : {};
}

function packetCitationPage(citation) {
  const target = packetCitationTarget(citation);
  return target.page_number || target.page || citation?.page_number || citation?.page || null;
}

function packetCitationLabel(citation, index = 1) {
  if (typeof citation === 'string') {
    return citation;
  }
  const target = packetCitationTarget(citation);
  const fields = [
    citation?.display_label,
    citation?.source_label,
    citation?.title,
    citation?.document_title,
    citation?.filename,
    citation?.file_name,
    target.display_label,
    target.source_label,
    target.title,
    target.document_title,
    target.filename,
    target.file_name,
    citation?.label,
    citation?.citation_label,
  ];
  const label = fields.map((value) => String(value || '').trim()).find((value) => value && !isInternalCitationMarker(value));
  if (label) return label;
  const sourceType = String(target.source_type || citation?.source_type || 'Source').replace(/_/g, ' ');
  const page = packetCitationPage(citation);
  return page ? `${humanizeKey(sourceType)}, p. ${page}` : `Source ${index}`;
}

function packetCitationOpenTarget(citation) {
  if (!citation || typeof citation === 'string') return null;
  const target = packetCitationTarget(citation);
  const documentId = target.file_id || target.document_id || target.source_document_id ||
    citation.file_id || citation.document_id || citation.source_document_id ||
    target.content_hash || citation.content_hash || citation.file_hash;
  if (documentId) {
    return { type: 'document', documentId, page: packetCitationPage(citation), sourceTarget: target };
  }
  const sourceType = String(target.source_type || citation.source_type || '').toLowerCase();
  if (sourceType.includes('communication') || target.message_id || citation.message_id || target.conversation_id || citation.conversation_id) {
    return { type: 'communication' };
  }
  return null;
}

async function sha256File(selectedFile) {
  if (!window.crypto?.subtle) {
    return null;
  }
  const buffer = await selectedFile.arrayBuffer();
  const digest = await window.crypto.subtle.digest('SHA-256', buffer);
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}

function normalizeBrowserRelativePath(value, fallbackName = '') {
  const raw = String(value || '').replace(/\\/g, '/').trim();
  const parts = raw
    .split('/')
    .map((part) => part.trim())
    .filter((part) => part && part !== '.' && part !== '..');
  if (parts.length) {
    return parts.join('/');
  }
  return String(fallbackName || '').trim();
}

function fileFromLocalUploadInput(input) {
  return input?.file instanceof File ? input.file : input;
}

function relativePathFromLocalUploadInput(input, file) {
  return normalizeBrowserRelativePath(
    input?.relativePath || input?.webkitRelativePath || file?.webkitRelativePath,
    file?.name,
  );
}

function uploadItemId(selectedFile, index, relativePath = '') {
  return `${relativePath || selectedFile.name}-${selectedFile.size}-${selectedFile.lastModified}-${index}`;
}

function localUploadItemsFromFiles(files = []) {
  return files
    .map((input, index) => {
      const file = fileFromLocalUploadInput(input);
      if (!(file instanceof File)) {
        return null;
      }
      const relativePath = relativePathFromLocalUploadInput(input, file);
      return {
        id: uploadItemId(file, index, relativePath),
        file,
        name: file.name,
        relativePath,
        size: file.size,
        status: 'ready',
        progress: 0,
        message: relativePath && relativePath !== file.name
          ? `Ready to upload from ${relativePath}.`
          : 'Ready to upload.',
      };
    })
    .filter(Boolean);
}

function localUploadFooterText(items = [], localUploading = false) {
  const count = items.length;
  if (!count) {
    return 'Select files to start upload.';
  }
  const failedCount = items.filter((item) => item.status === 'failed').length;
  if (failedCount) {
    return `${failedCount} file(s) need attention. Fix the issue or choose the file again.`;
  }
  if (localUploading) {
    return `${count} file(s) uploading, registering, or linking. Readiness appears in Documents after processing.`;
  }
  return `${count} file(s) selected.`;
}

function fileEntryToFile(entry, folderPath = '') {
  return new Promise((resolve, reject) => {
    entry.file(
      (file) => {
        const relativePath = normalizeBrowserRelativePath(`${folderPath}/${file.name}`, file.name);
        resolve({ file, relativePath });
      },
      reject,
    );
  });
}

function readDirectoryEntries(reader) {
  return new Promise((resolve, reject) => {
    reader.readEntries(resolve, reject);
  });
}

async function collectDirectoryEntryFiles(entry, folderPath = '') {
  if (!entry) {
    return [];
  }
  if (entry.isFile) {
    return [await fileEntryToFile(entry, folderPath)];
  }
  if (!entry.isDirectory) {
    return [];
  }
  const nextFolderPath = normalizeBrowserRelativePath(`${folderPath}/${entry.name}`, entry.name);
  const reader = entry.createReader();
  const collected = [];
  let batch = [];
  do {
    batch = await readDirectoryEntries(reader);
    for (const child of batch) {
      collected.push(...await collectDirectoryEntryFiles(child, nextFolderPath));
    }
  } while (batch.length > 0);
  return collected;
}

async function collectFilesFromDataTransfer(dataTransfer) {
  const items = Array.from(dataTransfer?.items || []);
  const entries = items
    .map((item) => (typeof item.webkitGetAsEntry === 'function' ? item.webkitGetAsEntry() : null))
    .filter(Boolean);
  if (entries.length) {
    const collected = [];
    for (const entry of entries) {
      collected.push(...await collectDirectoryEntryFiles(entry));
    }
    return {
      files: collected,
      usedDirectoryTraversal: entries.some((entry) => entry.isDirectory),
      unsupportedFolderDrop: false,
    };
  }
  const files = Array.from(dataTransfer?.files || []).filter((file) => file instanceof File);
  const mayContainFolder = items.some((item) => item.kind === 'file' && !item.type);
  return {
    files: files.map((file) => ({
      file,
      relativePath: normalizeBrowserRelativePath(file.webkitRelativePath, file.name),
    })),
    usedDirectoryTraversal: false,
    unsupportedFolderDrop: mayContainFolder && files.length <= 1 && !files[0]?.type,
  };
}

function uploadWithProgress(url, { method = 'PUT', headers = {}, file, onProgress }) {
  return new Promise((resolve, reject) => {
    if (!url) {
      reject(new Error('Upload could not start because the secure upload URL was missing.'));
      return;
    }
    const xhr = new XMLHttpRequest();
    xhr.open(method, url);
    Object.entries(headers || {}).forEach(([key, value]) => {
      xhr.setRequestHeader(key, value);
    });
    xhr.upload.addEventListener('progress', (event) => {
      if (event.lengthComputable && typeof onProgress === 'function') {
        const percent = Math.round((event.loaded / event.total) * 100);
        onProgress(percent);
      }
    });
    xhr.addEventListener('load', () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve({ status: xhr.status });
      } else {
        reject(new Error(`Upload failed with HTTP ${xhr.status}.`));
      }
    });
    xhr.addEventListener('error', () => reject(new Error('Upload failed before the secure workspace copy was created.')));
    xhr.addEventListener('abort', () => reject(new Error('Upload was cancelled.')));
    xhr.send(file);
  });
}

function TemplatePicker({ templates, creating, onCreate, canContribute, templatesLoading, onRefresh }) {
  if (!templates.length) {
    return (
      <section className="rounded-lg border border-amber-200 bg-amber-50 p-5 text-amber-950 shadow-sm dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-100">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h3 className="text-base font-semibold">No packet templates available</h3>
            <p className="mt-2 text-sm">
              Packet setup opened, but this workspace is not receiving packet templates yet. Refresh templates and try again.
              If this keeps happening, use Help & Support so we can check the packet template connection.
            </p>
          </div>
          {onRefresh ? (
            <button
              type="button"
              onClick={onRefresh}
              disabled={templatesLoading}
              className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-md border border-amber-300 bg-white px-3 py-2 text-sm font-semibold text-amber-950 transition hover:bg-amber-100 disabled:cursor-not-allowed disabled:opacity-60 dark:border-amber-800 dark:bg-amber-950/20 dark:text-amber-100 dark:hover:bg-amber-900/40"
            >
              {templatesLoading ? <Loader2 className="animate-spin" size={16} aria-hidden="true" /> : <RefreshCw size={16} aria-hidden="true" />}
              Refresh templates
            </button>
          ) : null}
        </div>
      </section>
    );
  }

  return (
    <section className="rounded-lg border border-gray-200 bg-white p-5 shadow-sm dark:border-gray-800 dark:bg-[#101820]">
      <div className="mb-4 flex items-start gap-3">
        <div className="rounded-md border border-gray-200 bg-gray-50 p-2 text-gray-700 dark:border-gray-700 dark:bg-white/5 dark:text-gray-200">
          <PackageCheck size={18} aria-hidden="true" />
        </div>
        <div>
          <h3 className="text-base font-semibold text-gray-950 dark:text-white">Choose a packet template</h3>
          <p className="mt-1 text-sm text-gray-600 dark:text-gray-400">
            You can start with what you know. Mark items as needed, added, skipped, or may not apply, and add notes for review.
          </p>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        {templates.map((template) => (
          <article
            key={`${template.template_id}:${template.version}`}
            className="rounded-lg border border-gray-200 bg-gray-50 p-4 dark:border-gray-800 dark:bg-[#0b1117]"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <h4 className="text-base font-semibold text-gray-950 dark:text-white">{template.name}</h4>
                <p className="mt-1 text-xs font-medium uppercase text-gray-500 dark:text-gray-400">
                  Version {template.version || 'current'}
                </p>
              </div>
              <StatusBadge status={template.status || 'active'} />
            </div>
            <p className="mt-3 text-sm text-gray-700 dark:text-gray-300">
              {template.description ||
                'Organize documents and notes that may support a Florida family-law financial affidavit and disclosure review.'}
            </p>
            <div className="mt-4 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-100">
              This packet helps organize checklist coverage. It does not decide what must be filed, served, exchanged, or omitted.
            </div>
            <button
              type="button"
              onClick={() => onCreate(template)}
              disabled={!canContribute || creating === template.template_id}
              className="mt-4 inline-flex min-h-11 items-center gap-2 rounded-md bg-sky-700 px-4 py-2 text-sm font-semibold text-white hover:bg-sky-800 disabled:cursor-not-allowed disabled:opacity-60 dark:bg-sky-600 dark:hover:bg-sky-500"
            >
              {creating === template.template_id ? <Loader2 className="animate-spin" size={16} aria-hidden="true" /> : <Plus size={16} aria-hidden="true" />}
              {canContribute ? 'Create packet' : 'Create packet unavailable'}
            </button>
            {!canContribute ? (
              <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">This account can view packets but cannot create or edit them.</p>
            ) : null}
          </article>
        ))}
      </div>
    </section>
  );
}

function PacketCreateDialog({
  open,
  templates,
  creating,
  onCreate,
  canContribute,
  onClose,
  onRefresh,
  templatesLoading,
}) {
  if (!open) {
    return null;
  }

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/45 p-4 pt-16 backdrop-blur-sm sm:p-6 sm:pt-20">
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="packet-setup-title"
        className="w-full max-w-4xl rounded-2xl border border-[var(--lakai-border)] bg-[var(--lakai-surface)] p-5 shadow-2xl"
      >
        <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-normal text-[var(--lakai-text-muted)]">Packet setup</p>
            <h2 id="packet-setup-title" className="mt-1 text-xl font-semibold text-[var(--lakai-text)]">
              Choose a packet template
            </h2>
            <p className="mt-1 max-w-3xl text-sm text-[var(--lakai-text-muted)]">
              Create a packet to organize checklist items, notes, and materials for review. You can start with what you know and
              update the checklist later.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md border border-[var(--lakai-border)] bg-[var(--lakai-surface)] px-3 py-2 text-sm font-semibold text-[var(--lakai-text)] transition hover:bg-[var(--lakai-surface-muted)]"
          >
            <X size={16} aria-hidden="true" />
            Close
          </button>
        </div>
        <TemplatePicker
          templates={templates}
          creating={creating}
          onCreate={onCreate}
          canContribute={canContribute}
          templatesLoading={templatesLoading}
          onRefresh={onRefresh}
        />
      </section>
    </div>
  );
}

function PacketDocumentPicker({
  open,
  requirement,
  mode,
  onModeChange,
  documents,
  loading,
  selectedFileIds,
  search,
  onSearchChange,
  onRefresh,
  onToggle,
  onPreviewDocument,
  onClose,
  onLink,
  linking,
  canContribute,
  selectedFolderId,
  onSelectedFolderChange,
  localUploadItems,
  localUploadError,
  localUploadNotice,
  localUploading,
  onLocalFilesChange,
  onUploadLocalFiles,
  connectorsLoading,
  connectorError,
  connectorAction,
  activeGoogleConnection,
  onConnectGoogleDrive,
  driveSearch,
  onDriveSearchChange,
  driveLoading,
  driveItems,
  drivePath,
  driveSelectedIds,
  driveImportFailures,
  driveAction,
  onDriveSearch,
  onBrowseDriveRoot,
  onToggleDriveItem,
  onToggleAllDriveFiles,
  onPreviewDriveItem,
  onImportDriveItems,
}) {
  const [localDropActive, setLocalDropActive] = useState(false);

  if (!open || !requirement) {
    return null;
  }

  const tabs = [
    { id: 'existing', label: 'Choose from Documents', icon: Paperclip },
    { id: 'google_drive', label: 'Google Drive', icon: FolderOpen },
    { id: 'local_upload', label: 'Upload from computer', icon: FileUp },
  ];
  const selectedDriveItems = driveItems.filter((item) => driveSelectedIds.includes(item.id));
  const busy = linking || localUploading || Boolean(driveAction);
  const reconnectDetail = googleDriveReconnectDetail(connectorError);
  const currentDrivePath = drivePath?.length ? drivePath : [{ id: 'root', name: 'My Drive' }];
  const parentDriveFolder = currentDrivePath.length > 1 ? currentDrivePath[currentDrivePath.length - 2] : null;
  const visibleDriveFiles = driveItems.filter((item) => item.mimeType !== GOOGLE_FOLDER_MIME_TYPE);
  const allVisibleDriveFilesSelected = visibleDriveFiles.length > 0 && visibleDriveFiles.every((item) => driveSelectedIds.includes(item.id));
  const userFolders = Array.isArray(requirement.user_folders) ? requirement.user_folders : [];
  const folderOptions = packetFolderOptionRows(userFolders);

  async function handleLocalDrop(event) {
    event.preventDefault();
    event.stopPropagation();
    setLocalDropActive(false);
    if (!canContribute || localUploading) {
      return;
    }
    const collected = await collectFilesFromDataTransfer(event.dataTransfer);
    if (collected.unsupportedFolderDrop) {
      onLocalFilesChange([], {
        error: 'This browser could not open that folder drop. Use Choose folder, or open the folder and drop the files inside it.',
      });
      return;
    }
    const files = collected.files;
    if (files.length) {
      onLocalFilesChange(files, {
        notice: collected.usedDirectoryTraversal
          ? 'Folder scanned. Only files will be uploaded; the folder path is preserved for organization.'
          : null,
      });
    } else {
      onLocalFilesChange([], {
        error: 'No files were found in that drop. Folders are used for organization, but only files can be uploaded.',
      });
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/45 p-4 pt-16 backdrop-blur-sm sm:p-6 sm:pt-20">
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="packet-document-picker-title"
        className="w-full max-w-6xl rounded-2xl border border-[var(--lakai-border)] bg-[var(--lakai-surface)] p-5 shadow-2xl"
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-normal text-[var(--lakai-text-muted)]">Add documents</p>
            <h2 id="packet-document-picker-title" className="mt-1 text-xl font-semibold text-[var(--lakai-text)]">
              Choose documents for this checklist item
            </h2>
            <p className="mt-1 max-w-3xl text-sm text-[var(--lakai-text-muted)]">
              Selected files stay in the case Documents library and are linked to <span className="font-semibold text-[var(--lakai-text)]">{requirement.label}</span>.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md border border-[var(--lakai-border)] bg-[var(--lakai-surface)] px-3 py-2 text-sm font-semibold text-[var(--lakai-text)] transition hover:bg-[var(--lakai-surface-muted)]"
          >
            <X size={16} aria-hidden="true" />
            Close
          </button>
        </div>

        <div className="mt-4 rounded-lg border border-sky-200 bg-sky-50 p-3 text-sm text-sky-950 dark:border-sky-900/60 dark:bg-sky-950/30 dark:text-sky-100">
          Add files here without leaving this packet. New uploads and Drive imports are added to the case Documents library, then linked to this checklist item.
        </div>

        <div className="mt-4 rounded-lg border border-[var(--lakai-border)] bg-[var(--lakai-surface-muted)] p-3">
          <label className="block text-sm font-semibold text-[var(--lakai-text)]" htmlFor="packet-folder-destination">
            Link under
          </label>
          <div className="mt-2 grid gap-2 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] md:items-center">
            <select
              id="packet-folder-destination"
              value={selectedFolderId || ''}
              onChange={(event) => onSelectedFolderChange(event.target.value)}
              disabled={busy || !canContribute}
              className="min-h-11 w-full rounded-md border border-[var(--lakai-border)] bg-[var(--lakai-surface)] px-3 py-2 text-sm text-[var(--lakai-text)] outline-none transition focus:border-[var(--lakai-primary)] focus:ring-2 focus:ring-[var(--lakai-primary)]/20 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <option value="">Checklist item only</option>
              {folderOptions.map((folder) => {
                return (
                  <option key={folder.value} value={folder.value}>
                    {`${'— '.repeat(folder.depth)}${folder.label || 'Folder'}`}
                  </option>
                );
              })}
            </select>
            <p className="text-xs text-[var(--lakai-text-muted)]">
              Packet folders organize the packet and export path. The original case document stays in Documents.
            </p>
          </div>
        </div>

        <div className="mt-4 grid gap-2 sm:grid-cols-3">
          {tabs.map((tab) => {
            const TabIcon = tab.icon;
            return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onModeChange(tab.id)}
              disabled={busy}
              aria-pressed={mode === tab.id}
              className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-md border px-3 py-2 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-60 ${
                mode === tab.id
                  ? 'border-[var(--lakai-primary)] bg-[var(--lakai-primary)] text-white'
                  : 'border-[var(--lakai-border)] bg-[var(--lakai-surface)] text-[var(--lakai-text)] hover:bg-[var(--lakai-surface-muted)]'
              }`}
            >
              <TabIcon size={16} aria-hidden="true" />
              {tab.label}
            </button>
            );
          })}
        </div>

        {mode === 'existing' ? (
          <>
        <div className="mt-4 flex flex-col gap-3 md:flex-row md:items-center">
          <label className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--lakai-text-muted)]" size={16} aria-hidden="true" />
            <span className="sr-only">Search documents</span>
            <input
              value={search}
              onChange={(event) => onSearchChange(event.target.value)}
              placeholder="Search Documents"
              className="min-h-11 w-full rounded-md border border-[var(--lakai-border)] bg-[var(--lakai-surface)] py-2 pl-10 pr-3 text-sm text-[var(--lakai-text)] outline-none transition focus:border-[var(--lakai-primary)] focus:ring-2 focus:ring-[var(--lakai-primary)]/20"
            />
          </label>
          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md border border-[var(--lakai-border)] bg-[var(--lakai-surface)] px-3 py-2 text-sm font-semibold text-[var(--lakai-text)] transition hover:bg-[var(--lakai-surface-muted)] disabled:cursor-not-allowed disabled:opacity-60"
          >
            {loading ? <Loader2 className="animate-spin" size={16} aria-hidden="true" /> : <RefreshCw size={16} aria-hidden="true" />}
            Refresh
          </button>
        </div>

        <div className="mt-4 max-h-[48vh] space-y-2 overflow-y-auto pr-1">
          {loading ? (
            <EmptyState title="Loading documents" description="Checking the case Documents library." />
          ) : documents.length ? (
            documents.map((document) => {
              const fileId = documentFileId(document);
              const checked = selectedFileIds.includes(fileId);
              const documentStatus = documentUserStatus(document);
              return (
                <div
                  key={fileId || document.content_hash || documentDisplayName(document)}
                  className="flex gap-3 rounded-lg border border-[var(--lakai-border)] bg-[var(--lakai-surface-muted)] p-3 transition hover:border-[var(--lakai-primary)]"
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => onToggle(fileId)}
                    disabled={!fileId || !canContribute}
                    aria-label={`Select ${documentDisplayName(document)}`}
                    className="mt-1 h-4 w-4 accent-[var(--lakai-primary)]"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="break-words text-sm font-semibold text-[var(--lakai-text)]">{documentDisplayName(document)}</p>
                    <div className="mt-1 flex flex-wrap gap-2 text-xs text-[var(--lakai-text-muted)]">
                      <span>{document.origin_label || document.source_provider || 'Documents'}</span>
                      {document.canonical_storage_label ? <span>{document.canonical_storage_label}</span> : null}
                      <span>{documentStatus.label}</span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onPreviewDocument(document)}
                    disabled={!fileId}
                    className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-md border border-[var(--lakai-border)] bg-[var(--lakai-surface)] px-3 py-2 text-xs font-semibold text-[var(--lakai-text)] transition hover:bg-[var(--lakai-surface-muted)] disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    <Eye size={14} aria-hidden="true" />
                    Preview
                  </button>
                </div>
              );
            })
          ) : (
            <EmptyState title="No matching documents" description="Try a different search, or use the upload options in this dialog." />
          )}
        </div>

        <div className="mt-5 flex flex-col gap-3 border-t border-[var(--lakai-border)] pt-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-[var(--lakai-text-muted)]">
            {selectedFileIds.length ? `${selectedFileIds.length} document(s) selected.` : 'Select one or more documents to link.'}
          </p>
          <button
            type="button"
            onClick={onLink}
            disabled={!canContribute || !selectedFileIds.length || linking}
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-[var(--lakai-primary)] px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-[var(--lakai-primary-strong)] disabled:cursor-not-allowed disabled:opacity-60"
          >
            {linking ? <Loader2 className="animate-spin" size={16} aria-hidden="true" /> : <Paperclip size={16} aria-hidden="true" />}
            Link selected documents
          </button>
        </div>
          </>
        ) : null}

        {mode === 'google_drive' ? (
          <div className="mt-4 space-y-4">
            {reconnectDetail ? (
              <section className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-100">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    <p className="font-semibold">{reconnectDetail.display_status || 'Reconnect Google Drive'}</p>
                    <p className="mt-1">
                      {reconnectDetail.user_message || reconnectDetail.display_message || friendlyError(connectorError)}
                    </p>
                    {reconnectDetail.preserves_source_selections ? (
                      <p className="mt-2 text-xs">Your selected Drive folders stay saved after you reconnect.</p>
                    ) : null}
                  </div>
                  <button
                    type="button"
                    onClick={onConnectGoogleDrive}
                    disabled={Boolean(connectorAction)}
                    className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-md bg-[var(--lakai-primary)] px-4 py-2 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {connectorAction ? <Loader2 className="animate-spin" size={16} aria-hidden="true" /> : <Link2 size={16} aria-hidden="true" />}
                    {reconnectDetail.action_label || 'Reconnect Google Drive'}
                  </button>
                </div>
              </section>
            ) : connectorError ? (
              <ErrorPanel title={googleDriveErrorTitle(connectorError)} error={{ message: googleDriveImportErrorMessage(connectorError) }} />
            ) : null}
            {driveImportFailures?.length ? (
              <section className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-100">
                <p className="font-semibold">
                  {driveImportFailures.length === 1 ? 'One Drive file still needs attention' : `${driveImportFailures.length} Drive files still need attention`}
                </p>
                <p className="mt-1">
                  Files that could not be imported stayed selected. Try again, preview the file, or import fewer files at a time. Files already imported stay in Documents and are linked to this packet item.
                </p>
                <ul className="mt-3 space-y-1">
                  {driveImportFailures.slice(0, 4).map((failure) => (
                    <li key={failure.id || failure.name} className="break-words text-xs">
                      <span className="font-semibold">{failure.name || 'Drive file'}</span>: {failure.message}
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}
            {connectorsLoading ? (
              <EmptyState title="Checking Google Drive" description="Looking for a connected Google Drive account." />
            ) : !activeGoogleConnection ? (
              <section className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-100">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="font-semibold">Reconnect Google Drive</p>
                    <p className="mt-1">Connect or reconnect Google Drive before selecting files for this packet item.</p>
                  </div>
                  <button
                    type="button"
                    onClick={onConnectGoogleDrive}
                    disabled={Boolean(connectorAction)}
                    className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md bg-[var(--lakai-primary)] px-4 py-2 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {connectorAction ? <Loader2 className="animate-spin" size={16} aria-hidden="true" /> : <Link2 size={16} aria-hidden="true" />}
                    Reconnect Google Drive
                  </button>
                </div>
              </section>
            ) : (
              <>
                <div className="flex flex-col gap-3 md:flex-row md:items-center">
                  <label className="relative min-w-0 flex-1">
                    <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--lakai-text-muted)]" size={16} aria-hidden="true" />
                    <span className="sr-only">Search Google Drive</span>
                    <input
                      value={driveSearch}
                      onChange={(event) => onDriveSearchChange(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') {
                          event.preventDefault();
                          onDriveSearch();
                        }
                      }}
                      placeholder="Search Google Drive"
                      className="min-h-11 w-full rounded-md border border-[var(--lakai-border)] bg-[var(--lakai-surface)] py-2 pl-10 pr-3 text-sm text-[var(--lakai-text)] outline-none transition focus:border-[var(--lakai-primary)] focus:ring-2 focus:ring-[var(--lakai-primary)]/20"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={onDriveSearch}
                    disabled={driveLoading}
                    className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md border border-[var(--lakai-border)] bg-[var(--lakai-surface)] px-3 py-2 text-sm font-semibold text-[var(--lakai-text)] transition hover:bg-[var(--lakai-surface-muted)] disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {driveLoading ? <Loader2 className="animate-spin" size={16} aria-hidden="true" /> : <Search size={16} aria-hidden="true" />}
                    Search
                  </button>
                  <button
                    type="button"
                    onClick={() => onBrowseDriveRoot('root', 'My Drive', [{ id: 'root', name: 'My Drive' }])}
                    disabled={driveLoading}
                    className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md border border-[var(--lakai-border)] bg-[var(--lakai-surface)] px-3 py-2 text-sm font-semibold text-[var(--lakai-text)] transition hover:bg-[var(--lakai-surface-muted)] disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    <Folder size={16} aria-hidden="true" />
                    My Drive
                  </button>
                </div>

                <div className="rounded-lg border border-[var(--lakai-border)] bg-[var(--lakai-surface-muted)] px-3 py-2">
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                    <nav aria-label="Google Drive folder path" className="flex min-w-0 flex-wrap items-center gap-1 text-sm">
                      <span className="mr-1 text-xs font-semibold uppercase tracking-normal text-[var(--lakai-text-muted)]">Location</span>
                      {currentDrivePath.map((crumb, index) => {
                        const isLast = index === currentDrivePath.length - 1;
                        const crumbPath = currentDrivePath.slice(0, index + 1);
                        return (
                          <span key={`${crumb.id || crumb.name}-${index}`} className="inline-flex min-w-0 items-center gap-1">
                            {index > 0 ? <span className="text-[var(--lakai-text-muted)]">/</span> : null}
                            {isLast || crumb.search ? (
                              <span className="max-w-[14rem] truncate font-semibold text-[var(--lakai-text)]">{crumb.name}</span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => onBrowseDriveRoot(crumb.id, crumb.name, crumbPath)}
                                disabled={driveLoading}
                                className="max-w-[14rem] truncate font-semibold text-[var(--lakai-primary)] hover:underline disabled:cursor-not-allowed disabled:opacity-60"
                              >
                                {crumb.name}
                              </button>
                            )}
                          </span>
                        );
                      })}
                    </nav>
                    <button
                      type="button"
                      onClick={() => parentDriveFolder ? onBrowseDriveRoot(parentDriveFolder.id, parentDriveFolder.name, currentDrivePath.slice(0, -1)) : undefined}
                      disabled={!parentDriveFolder || driveLoading}
                      className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-md border border-[var(--lakai-border)] bg-[var(--lakai-surface)] px-3 py-2 text-sm font-semibold text-[var(--lakai-text)] transition hover:bg-[var(--lakai-surface-muted)] disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <ArrowLeft size={16} aria-hidden="true" />
                      Back
                    </button>
                  </div>
                </div>

                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <p className="text-sm text-[var(--lakai-text-muted)]">
                    {visibleDriveFiles.length
                      ? `${selectedDriveItems.length} of ${visibleDriveFiles.length} visible file(s) selected.`
                      : 'Open folders or search Google Drive to choose files.'}
                  </p>
                  <button
                    type="button"
                    onClick={onToggleAllDriveFiles}
                    disabled={!canContribute || driveLoading || !visibleDriveFiles.length}
                    className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md border border-[var(--lakai-border)] bg-[var(--lakai-surface)] px-3 py-2 text-sm font-semibold text-[var(--lakai-text)] transition hover:bg-[var(--lakai-surface-muted)] disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    <CheckCircle2 size={16} aria-hidden="true" />
                    {allVisibleDriveFilesSelected ? 'Deselect visible files' : 'Select visible files'}
                  </button>
                </div>

                <div className="max-h-[48vh] space-y-2 overflow-y-auto pr-1">
                  {driveLoading ? (
                    <EmptyState title="Loading Drive files" description="Checking your connected Google Drive." />
                  ) : driveItems.length ? (
                    driveItems.map((item) => {
                      const isFolder = item.mimeType === GOOGLE_FOLDER_MIME_TYPE;
                      const checked = driveSelectedIds.includes(item.id);
                      return (
                        <div key={item.id} className="flex gap-3 rounded-lg border border-[var(--lakai-border)] bg-[var(--lakai-surface-muted)] p-3">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => onToggleDriveItem(item)}
                            disabled={isFolder || !canContribute || Boolean(driveAction)}
                            aria-label={isFolder ? `${item.name || 'Drive folder'} is a folder` : `Select ${item.name || item.id}`}
                            className="mt-1 h-4 w-4 accent-[var(--lakai-primary)]"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                              <div className="flex min-w-0 items-center gap-2">
                                {isFolder ? <Folder size={16} className="shrink-0 text-amber-600" aria-hidden="true" /> : <FileText size={16} className="shrink-0 text-[var(--lakai-text-muted)]" aria-hidden="true" />}
                                <button
                                  type="button"
                                  onClick={() => isFolder ? onBrowseDriveRoot(item.id, item.name, [...currentDrivePath.filter((crumb) => !crumb.search), { id: item.id, name: item.name || 'Folder' }]) : onToggleDriveItem(item)}
                                  className={`min-w-0 break-words text-left text-sm font-semibold ${isFolder ? 'text-[var(--lakai-primary)] hover:underline' : 'text-[var(--lakai-text)]'}`}
                                >
                                  {item.name || item.id}
                                </button>
                              </div>
                              {!isFolder ? (
                                <button
                                  type="button"
                                  onClick={() => onPreviewDriveItem(item)}
                                  className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-md border border-[var(--lakai-border)] bg-[var(--lakai-surface)] px-3 py-2 text-xs font-semibold text-[var(--lakai-text)] transition hover:bg-[var(--lakai-surface-muted)]"
                                >
                                  Preview
                                </button>
                              ) : null}
                            </div>
                            <div className="mt-1 flex flex-wrap gap-2 text-xs text-[var(--lakai-text-muted)]">
                              <span>{isFolder ? 'Folder' : formatBytes(item.size)}</span>
                              {item.modifiedTime ? <span>Updated {new Date(item.modifiedTime).toLocaleDateString()}</span> : null}
                            </div>
                          </div>
                        </div>
                      );
                    })
                  ) : (
                    <EmptyState title="No Drive files shown" description="Search Google Drive or open My Drive to choose files." />
                  )}
                </div>

                <div className="flex flex-col gap-3 border-t border-[var(--lakai-border)] pt-4 sm:flex-row sm:items-center sm:justify-between">
                  <p className="text-sm text-[var(--lakai-text-muted)]">
                    {selectedDriveItems.length ? `${selectedDriveItems.length} Drive file(s) selected.` : 'Select one or more Drive files to import and link.'}
                  </p>
                  <button
                    type="button"
                    onClick={onImportDriveItems}
                    disabled={!canContribute || !selectedDriveItems.length || Boolean(driveAction)}
                    className="inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-[var(--lakai-primary)] px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-[var(--lakai-primary-strong)] disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {driveAction ? <Loader2 className="animate-spin" size={16} aria-hidden="true" /> : <UploadCloud size={16} aria-hidden="true" />}
                    Import and link selected
                  </button>
                </div>
              </>
            )}
          </div>
        ) : null}

        {mode === 'local_upload' ? (
          <div className="mt-4 space-y-4">
            <label
              className={`block rounded-lg border border-dashed p-5 text-center transition ${
                localDropActive
                  ? 'border-[var(--lakai-primary)] bg-sky-50 ring-2 ring-[var(--lakai-primary)]/20 dark:bg-sky-950/30'
                  : 'border-[var(--lakai-border)] bg-[var(--lakai-surface-muted)]'
              } ${!canContribute || localUploading ? 'cursor-not-allowed opacity-70' : 'cursor-pointer'}`}
              onDragOver={(event) => {
                event.preventDefault();
                if (!canContribute || localUploading) return;
                event.dataTransfer.dropEffect = 'copy';
                setLocalDropActive(true);
              }}
              onDragEnter={(event) => {
                event.preventDefault();
                if (!canContribute || localUploading) return;
                setLocalDropActive(true);
              }}
              onDragLeave={(event) => {
                event.preventDefault();
                if (!event.currentTarget.contains(event.relatedTarget)) {
                  setLocalDropActive(false);
                }
              }}
              onDrop={handleLocalDrop}
            >
              <FileUp className="mx-auto text-[var(--lakai-text-muted)]" size={24} aria-hidden="true" />
              <span className="mt-2 block text-sm font-semibold text-[var(--lakai-text)]">
                {localDropActive ? 'Drop files to add them here' : 'Choose or drop files from this computer'}
              </span>
              <span className="mt-1 block text-sm text-[var(--lakai-text-muted)]">
                Drop files or folders. Folders are scanned for files only; subfolder names are preserved for organization.
              </span>
              <input
                type="file"
                multiple
                disabled={!canContribute || localUploading}
                onChange={(event) => onLocalFilesChange(Array.from(event.target.files || []))}
                className="sr-only"
              />
            </label>
            <div className="flex flex-col gap-2 rounded-lg border border-[var(--lakai-border)] bg-[var(--lakai-surface-muted)] p-3 text-sm text-[var(--lakai-text-muted)] sm:flex-row sm:items-center sm:justify-between">
              <span>Folder upload preserves subfolder organization and uploads files only. Duplicate files are reused from Documents.</span>
              <label className={`inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-md border border-[var(--lakai-border)] bg-[var(--lakai-surface)] px-3 py-2 text-sm font-semibold text-[var(--lakai-text)] transition hover:bg-[var(--lakai-surface-muted)] ${!canContribute || localUploading ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'}`}>
                <FolderOpen size={16} aria-hidden="true" />
                Choose folder
                <input
                  type="file"
                  multiple
                  webkitdirectory="true"
                  directory="true"
                  disabled={!canContribute || localUploading}
                  onChange={(event) => onLocalFilesChange(Array.from(event.target.files || []), {
                    notice: 'Folder selected. Only files will be uploaded; the folder path is preserved for organization.',
                  })}
                  className="sr-only"
                />
              </label>
            </div>
            {localUploadError || localUploadNotice ? (
              <div className={`rounded-lg border p-3 text-sm ${
                localUploadError
                  ? 'border-amber-200 bg-amber-50 text-amber-950 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-100'
                  : 'border-sky-200 bg-sky-50 text-sky-950 dark:border-sky-900/60 dark:bg-sky-950/30 dark:text-sky-100'
              }`}>
                {localUploadError || localUploadNotice}
              </div>
            ) : null}

            <div className="max-h-[48vh] space-y-2 overflow-y-auto pr-1">
              {localUploadItems.length ? (
                localUploadItems.map((item) => {
                  const failed = item.status === 'failed';
                  const linkedOrReused = ['already_uploaded', 'linked'].includes(item.status);
                  return (
                    <div key={item.id} className={`rounded-lg border p-3 ${failed ? 'border-red-200 bg-red-50 dark:border-red-900/60 dark:bg-red-950/30' : 'border-[var(--lakai-border)] bg-[var(--lakai-surface-muted)]'}`}>
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="break-words text-sm font-semibold text-[var(--lakai-text)]">{item.name}</p>
                          {item.relativePath && item.relativePath !== item.name ? (
                            <p className="mt-1 break-words text-xs text-[var(--lakai-text-muted)]">{item.relativePath}</p>
                          ) : null}
                          <p className={`mt-1 text-xs ${failed ? 'text-red-700 dark:text-red-300' : 'text-[var(--lakai-text-muted)]'}`}>{formatBytes(item.size)} - {item.message || 'Ready to upload.'}</p>
                        </div>
                        {linkedOrReused ? <CheckCircle2 className="shrink-0 text-amber-600" size={18} aria-hidden="true" /> : null}
                      </div>
                      <div className="mt-3 h-2 overflow-hidden rounded-full bg-black/10 dark:bg-white/10">
                        <div
                          className={`h-full rounded-full transition-all ${failed ? 'bg-red-500' : 'bg-[var(--lakai-primary)]'}`}
                          style={{ width: `${Math.max(0, Math.min(100, item.progress || 0))}%` }}
                        />
                      </div>
                    </div>
                  );
                })
              ) : (
                <EmptyState title="No files selected" description="Choose files from this computer to upload and link here." />
              )}
            </div>

            <div className="flex flex-col gap-3 border-t border-[var(--lakai-border)] pt-4 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-sm text-[var(--lakai-text-muted)]">
                {localUploadFooterText(localUploadItems, localUploading)}
              </p>
              <button
                type="button"
                onClick={onUploadLocalFiles}
                disabled={!canContribute || !localUploadItems.length || localUploading}
                className="inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-[var(--lakai-primary)] px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-[var(--lakai-primary-strong)] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {localUploading ? <Loader2 className="animate-spin" size={16} aria-hidden="true" /> : <UploadCloud size={16} aria-hidden="true" />}
                Upload and link files
              </button>
            </div>
          </div>
        ) : null}
      </section>
    </div>
  );
}

function PacketDocumentPreviewDialog({
  open,
  document,
  previewUrl,
  previewContentType,
  previewError,
  previewLoading,
  caseId,
  onClose,
}) {
  if (!open) {
    return null;
  }
  const fileId = documentFileId(document);
  const name = documentDisplayName(document);

  return (
    <div className="fixed inset-0 z-[80] flex items-start justify-center overflow-y-auto bg-black/55 p-4 pt-12 backdrop-blur-sm sm:p-6 sm:pt-16">
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="packet-document-preview-title"
        className="w-full max-w-5xl rounded-2xl border border-[var(--lakai-border)] bg-[var(--lakai-surface)] p-5 shadow-2xl"
      >
        <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-normal text-[var(--lakai-text-muted)]">Document preview</p>
            <h2 id="packet-document-preview-title" className="mt-1 break-words text-xl font-semibold text-[var(--lakai-text)]">
              {name}
            </h2>
            <div className="mt-2 flex flex-wrap gap-2 text-xs text-[var(--lakai-text-muted)]">
              <span>{document?.source_label || document?.origin_label || document?.source_provider || 'Linked from Documents'}</span>
              {document?.readiness_label ? <span>{document.readiness_label}</span> : null}
              {document?.media_type || previewContentType ? <span>{document.media_type || previewContentType}</span> : null}
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            {fileId ? (
              <Link
                to={`/evidence/cases/${caseId}/documents/${fileId}`}
                className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md border border-[var(--lakai-border)] bg-[var(--lakai-surface)] px-3 py-2 text-sm font-semibold text-[var(--lakai-text)] transition hover:bg-[var(--lakai-surface-muted)]"
              >
                <FileText size={16} aria-hidden="true" />
                Open document details
              </Link>
            ) : null}
            <button
              type="button"
              onClick={onClose}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md border border-[var(--lakai-border)] bg-[var(--lakai-surface)] px-3 py-2 text-sm font-semibold text-[var(--lakai-text)] transition hover:bg-[var(--lakai-surface-muted)]"
            >
              <X size={16} aria-hidden="true" />
              Close
            </button>
          </div>
        </div>

        {previewLoading ? (
          <div className="rounded-lg border border-[var(--lakai-border)] bg-[var(--lakai-surface-muted)] p-6 text-sm text-[var(--lakai-text-muted)]">
            <span className="inline-flex items-center gap-2">
              <Loader2 className="animate-spin" size={16} aria-hidden="true" />
              Loading source file preview...
            </span>
          </div>
        ) : (
          <DocumentPreviewPanel
            previewUrl={previewUrl}
            previewError={previewError}
            contentType={previewContentType || document?.media_type}
            fileName={name}
            document={document}
            maxHeightClass="max-h-[64vh]"
          />
        )}
      </section>
    </div>
  );
}

function PacketArtifactCitationButton({ citation, index, onOpenCitation }) {
  const label = packetCitationLabel(citation, index);
  const canOpen = Boolean(packetCitationOpenTarget(citation));
  return (
    <button
      type="button"
      onClick={canOpen ? () => onOpenCitation(citation, index) : undefined}
      disabled={!canOpen}
      className="mx-0.5 inline-flex max-w-full min-w-0 items-center gap-1 rounded-md border border-sky-200 bg-sky-50 px-1.5 py-0.5 align-baseline text-xs font-semibold text-sky-900 hover:border-sky-400 hover:bg-sky-100 disabled:cursor-default disabled:border-gray-200 disabled:bg-gray-50 disabled:text-gray-600"
      title={label}
    >
      <FileText size={12} className="shrink-0" aria-hidden="true" />
      <span className="min-w-0 max-w-[calc(100vw-6rem)] truncate sm:max-w-[18rem]">{label}</span>
    </button>
  );
}

function PacketArtifactAnswer({ answer, citations, onOpenCitation }) {
  const citationLookup = new Map();
  citations.forEach((citation, index) => {
    [`e${index + 1}`, `E${index + 1}`, `[E${index + 1}]`, citation?.packet_item_id, citation?.citation_label]
      .filter(Boolean)
      .forEach((key) => citationLookup.set(String(key).trim().toLowerCase().replace(/^\[/, '').replace(/\]$/, ''), { citation, index }));
  });
  const parts = String(answer || 'No answer captured for this artifact.').split(/(\[[^\]\n]{1,260}\])/g);
  return (
    <div className="min-w-0 max-w-full whitespace-pre-wrap break-words text-sm leading-6 text-[var(--lakai-text)]">
      {parts.map((part, partIndex) => {
        if (!part.startsWith('[') || !part.endsWith(']')) {
          return <span key={`${partIndex}-${part.slice(0, 20)}`}>{part}</span>;
        }
        const inner = part.slice(1, -1);
        const matches = [...inner.matchAll(/\be\s*(\d{1,4})\b/gi)]
          .map((match) => citationLookup.get(`e${Number(match[1])}`))
          .filter(Boolean);
        const uniqueMatches = matches.filter((match, index, all) => all.findIndex((item) => item.citation === match.citation) === index);
        if (!uniqueMatches.length) {
          const direct = citationLookup.get(inner.trim().toLowerCase());
          if (direct) uniqueMatches.push(direct);
        }
        if (!uniqueMatches.length) {
          return <span key={`${partIndex}-${part}`}>{part}</span>;
        }
        return (
          <span key={`${partIndex}-${part}`} className="inline">
            [
            {uniqueMatches.map((match, index) => (
              <span key={`${partIndex}-${match.index}`} className="inline">
                {index > 0 ? ' ' : ''}
                <PacketArtifactCitationButton citation={match.citation} index={match.index + 1} onOpenCitation={onOpenCitation} />
              </span>
            ))}
            ]
          </span>
        );
      })}
    </div>
  );
}

function PacketArtifactPreviewDialog({
  open,
  artifact,
  selectedCitation,
  exportingArtifactId,
  onOpenCitation,
  onClearCitation,
  onExportArtifact,
  onClose,
}) {
  if (!open || !artifact) {
    return null;
  }
  const title = artifactTitle(artifact);
  const question = artifactQuestion(artifact);
  const answer = artifactAnswer(artifact);
  const citations = artifactCitations(artifact);
  return (
    <div className="fixed inset-0 z-[60] flex items-start justify-center overflow-y-auto bg-black/55 p-4 pt-12 backdrop-blur-sm sm:p-6 sm:pt-16">
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="packet-artifact-preview-title"
        className="w-full max-w-5xl rounded-2xl border border-[var(--lakai-border)] bg-[var(--lakai-surface)] p-5 shadow-2xl"
      >
        <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-normal text-[var(--lakai-text-muted)]">Generated packet artifact</p>
            <h2 id="packet-artifact-preview-title" className="mt-1 break-words text-xl font-semibold text-[var(--lakai-text)]">
              {title}
            </h2>
            <div className="mt-2 flex flex-wrap gap-2 text-xs text-[var(--lakai-text-muted)]">
              <span>Not source evidence</span>
              <span>No propagation</span>
              <span>{citations.length} source citation{citations.length === 1 ? '' : 's'}</span>
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            <button
              type="button"
              onClick={() => onExportArtifact?.(artifact)}
              disabled={exportingArtifactId === artifactRecordId(artifact)}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md border border-[var(--lakai-border)] bg-[var(--lakai-surface)] px-3 py-2 text-sm font-semibold text-[var(--lakai-text)] transition hover:bg-[var(--lakai-surface-muted)] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {exportingArtifactId === artifactRecordId(artifact) ? <Loader2 className="animate-spin" size={16} aria-hidden="true" /> : <Download size={16} aria-hidden="true" />}
              Download artifact
            </button>
            <button
              type="button"
              onClick={onClose}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md border border-[var(--lakai-border)] bg-[var(--lakai-surface)] px-3 py-2 text-sm font-semibold text-[var(--lakai-text)] transition hover:bg-[var(--lakai-surface-muted)]"
            >
              <X size={16} aria-hidden="true" />
              Close
            </button>
          </div>
        </div>

        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
          <div className="space-y-4">
            {question ? (
              <section className="rounded-lg border border-[var(--lakai-border)] bg-[var(--lakai-surface-muted)] p-3">
                <p className="text-xs font-semibold uppercase text-[var(--lakai-text-muted)]">Question</p>
                <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-6 text-[var(--lakai-text)]">{question}</p>
              </section>
            ) : null}
            <section className="rounded-lg border border-[var(--lakai-border)] bg-[var(--lakai-surface)] p-3">
              <p className="text-xs font-semibold uppercase text-[var(--lakai-text-muted)]">Answer</p>
              <div className="mt-3">
                <PacketArtifactAnswer answer={answer} citations={citations} onOpenCitation={onOpenCitation} />
              </div>
            </section>
            <section className="rounded-lg border border-sky-200 bg-sky-50 p-3 text-xs leading-5 text-sky-950">
              This artifact is review material saved into the packet. It is not a source document and should not be OCRed, embedded, graphed, or propagated as evidence.
            </section>
          </div>

          <aside className="space-y-3">
            <section className="rounded-lg border border-[var(--lakai-border)] bg-[var(--lakai-surface-muted)] p-3">
              <p className="text-xs font-semibold uppercase text-[var(--lakai-text-muted)]">Source citations</p>
              {citations.length ? (
                <div className="mt-3 space-y-2">
                  {citations.map((citation, index) => (
                    <button
                      key={`${packetCitationLabel(citation, index + 1)}-${index}`}
                      type="button"
                      onClick={() => onOpenCitation(citation, index + 1)}
                      className="w-full rounded-md border border-[var(--lakai-border)] bg-[var(--lakai-surface)] px-3 py-2 text-left text-xs font-semibold text-[var(--lakai-text)] transition hover:border-[var(--lakai-primary)] hover:bg-white"
                    >
                      {packetCitationLabel(citation, index + 1)}
                    </button>
                  ))}
                </div>
              ) : (
                <p className="mt-2 text-sm text-[var(--lakai-text-muted)]">No citations were captured for this artifact.</p>
              )}
            </section>
            {selectedCitation ? (
              <section className="rounded-lg border border-[var(--lakai-border)] bg-[var(--lakai-surface)] p-3">
                <div className="flex items-start justify-between gap-2">
                  <p className="text-xs font-semibold uppercase text-[var(--lakai-text-muted)]">Citation detail</p>
                  <button type="button" onClick={onClearCitation} className="text-xs font-semibold text-[var(--lakai-primary)]">Clear</button>
                </div>
                <p className="mt-2 text-sm font-semibold text-[var(--lakai-text)]">{packetCitationLabel(selectedCitation)}</p>
                <pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap rounded-md bg-gray-950 p-3 text-xs leading-5 text-white">
                  {selectedCitation.message_text_preview || selectedCitation.page_text_preview || selectedCitation.citation || JSON.stringify(selectedCitation, null, 2)}
                </pre>
              </section>
            ) : null}
          </aside>
        </div>
      </section>
    </div>
  );
}

function PacketCard({ packet, caseId }) {
  const coverage = coverageFromPacket(packet);
  return (
    <article className="rounded-lg border border-gray-200 bg-white p-4 shadow-sm dark:border-gray-800 dark:bg-[#101820]">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="break-words text-base font-semibold text-gray-950 dark:text-white">{packet.name || 'Packet'}</h3>
            <StatusBadge status={statusTone(packet.status)} label={packetStatusLabel(packet.status)} />
          </div>
          <p className="mt-1 text-sm text-gray-600 dark:text-gray-400">
            {packet.template_id === 'florida_financial_disclosure_packet' ? 'Florida Financial Disclosure Packet' : humanizeKey(packet.packet_type || packet.template_id || 'packet')}
            {packet.template_version ? ` · ${packet.template_version}` : ''}
          </p>
          {packet.purpose ? <p className="mt-2 text-sm text-gray-700 dark:text-gray-300">{packet.purpose}</p> : null}
        </div>
        <Link
          to={evidenceCasePath({ caseId }, `/packets/${packet.packet_id}`)}
          className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md border border-gray-300 bg-white px-3 py-2 text-sm font-semibold text-gray-800 hover:bg-gray-100 dark:border-gray-700 dark:bg-[#0b1117] dark:text-gray-100 dark:hover:bg-white/10"
        >
          <FolderOpen size={16} aria-hidden="true" />
          Open
        </Link>
      </div>
      <ProgressMeter
        className="mt-4"
        value={coverage.percent}
        label="Checklist coverage"
        valueLabel={`${coverage.responded}/${coverage.total || 0}`}
        detail={`${formatCount(coverage.open)} item(s) still need a document, note, skip, or may-not-apply response.`}
      />
      <div className="mt-4 grid gap-2 text-xs text-gray-500 dark:text-gray-400 sm:grid-cols-3">
        <span>Created {formatDateTime(packet.created_at)}</span>
        <span>Updated {formatDateTime(packet.updated_at)}</span>
        <span>{coverage.complete ? 'Coverage complete' : 'Coverage in progress'}</span>
      </div>
    </article>
  );
}

function PacketChecklistGuide({ groupedRequirements, activeSection, requirementDraftStatuses }) {
  return (
    <aside className="order-first self-start rounded-2xl border border-[var(--lakai-border)] bg-[var(--lakai-surface)] p-5 shadow-sm xl:order-none xl:sticky xl:top-5">
      <div className="border-b border-[var(--lakai-border)] pb-5">
        <p className="font-serif text-2xl font-semibold leading-tight text-[var(--lakai-text)]">Packet Progress</p>
        <p className="mt-1 text-sm font-semibold text-[var(--lakai-text-muted)]">Financial Disclosure</p>
      </div>
      <nav className="mt-6" aria-label="Packet progress sections">
        <ol className="relative ml-2 space-y-5 border-l border-[var(--lakai-border)]">
          {groupedRequirements.map(({ group, items }) => {
            const isActive = activeSection === group;
            const effectiveStatuses = items.map((requirement) => normalizeStatus(requirementDraftStatuses?.[requirement.requirement_id] ?? requirement.status));
            const needsAttention = effectiveStatuses.some((status) => ATTENTION_STATUSES.includes(status));
            const isComplete = !needsAttention && effectiveStatuses.length > 0 && effectiveStatuses.every((status) => COVERED_STATUSES.includes(status));
            const label = packetSectionShortLabel(group);
            return (
              <li key={group} className="relative pl-6">
                <span
                  className={`absolute -left-[9px] top-0 inline-flex h-4 w-4 items-center justify-center rounded-full border bg-[var(--lakai-surface)] transition ${
                    isActive
                      ? 'border-[var(--lakai-accent)] text-[var(--lakai-accent)] shadow-[0_0_0_4px_rgba(160,120,32,0.12)]'
                      : isComplete
                        ? 'border-emerald-500 text-emerald-700 dark:text-emerald-300'
                        : needsAttention
                          ? 'border-amber-500 text-amber-700 dark:text-amber-300'
                        : 'border-[var(--lakai-border)] text-[var(--lakai-text-muted)]'
                  }`}
                  aria-hidden="true"
                >
                  {isComplete ? <CheckCircle2 size={11} strokeWidth={2.25} /> : <span className={`h-1.5 w-1.5 rounded-full ${isActive ? 'bg-[var(--lakai-accent)]' : needsAttention ? 'bg-amber-500 opacity-100' : 'bg-current opacity-40'}`} />}
                </span>
                <a
                  href={`#${packetSectionAnchorId(group)}`}
                  className={`block rounded-md px-1.5 py-0.5 text-sm font-semibold transition hover:text-[var(--lakai-text)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--lakai-primary)] ${
                    isActive ? 'bg-[var(--lakai-accent)]/10 text-[var(--lakai-accent)] underline decoration-[var(--lakai-accent)]/40 underline-offset-4' : 'text-[var(--lakai-text-muted)]'
                  }`}
                  aria-current={isActive ? 'location' : undefined}
                  aria-label={`${label}${isComplete ? ', complete' : needsAttention ? ', needs attention' : ''}`}
                >
                  {label}
                  {isComplete ? <span className="sr-only"> complete</span> : null}
                  {needsAttention ? <span className="sr-only"> needs attention</span> : null}
                </a>
              </li>
            );
          })}
        </ol>
      </nav>
    </aside>
  );
}

function RequirementEditor({
  requirement,
  packetId,
  canContribute,
  saving,
  folderAction,
  unlinking,
  onSave,
  onCreateFolder,
  onDeleteFolder,
  onUpdateFolder,
  onOpenDocumentPicker,
  onDropFiles,
  onUnlinkDocument,
  onPreviewDocument,
  onPreviewArtifact,
  onExportArtifact,
  exportingArtifactId,
  onMoveDocumentLink,
  onMoveFolder,
  movingLink,
  onStatusDraftChange,
}) {
  const [status, setStatus] = useState(requirement.status || 'needed');
  const [note, setNote] = useState(requirement.user_note || '');
  const [attentionReason, setAttentionReason] = useState(requirement.attention_reason || '');
  const [newFolderOpen, setNewFolderOpen] = useState(false);
  const [newFolderLabel, setNewFolderLabel] = useState('');
  const [newFolderDescription, setNewFolderDescription] = useState('');
  const [newFolderParent, setNewFolderParent] = useState(null);
  const [dragOverFolderId, setDragOverFolderId] = useState(null);
  const [invalidDropFolderId, setInvalidDropFolderId] = useState(null);
  const [draggingFolder, setDraggingFolder] = useState(null);
  const [collapsedFolderKeys, setCollapsedFolderKeys] = useState(() => new Set());
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [sectionMenuOpen, setSectionMenuOpen] = useState(false);
  const [openFolderMenuKey, setOpenFolderMenuKey] = useState(null);
  const noteRef = useRef(null);

  const changed =
    status !== (requirement.status || 'needed') ||
    note !== (requirement.user_note || '') ||
    attentionReason !== (requirement.attention_reason || '');

  const requirementId = requirement.requirement_id;
  const rowSaving = saving === requirementId;
  const linkedDocuments = Array.isArray(requirement.linked_documents) ? requirement.linked_documents : [];
  const links = Array.isArray(requirement.links) ? requirement.links : [];
  const generatedArtifacts = Array.isArray(requirement.artifacts)
    ? requirement.artifacts
    : (Array.isArray(requirement.generated_artifacts) ? requirement.generated_artifacts : []);
  const linkedDocumentCount = Math.max(linkedDocuments.length, links.length);
  const generatedArtifactCount = generatedArtifacts.length;
  const packetItemCount = linkedDocumentCount + generatedArtifactCount;
  const userFolders = Array.isArray(requirement.user_folders) ? requirement.user_folders : [];
  const folderById = new Map(userFolders.map((folder) => [packetFolderId(folder), folder]).filter(([folderId]) => folderId));
  const childFoldersByParentId = new Map();
  const topLevelUserFolders = [];
  userFolders.forEach((folder) => {
    const folderId = packetFolderId(folder);
    if (!folderId) return;
    const parentId = packetFolderParentId(folder);
    if (parentId && folderById.has(parentId)) {
      if (!childFoldersByParentId.has(parentId)) childFoldersByParentId.set(parentId, []);
      childFoldersByParentId.get(parentId).push(folder);
      return;
    }
    topLevelUserFolders.push(folder);
  });
  const standardFolders = standardFoldersForRequirement(requirement);
  const existingFolderLabels = new Set(topLevelUserFolders.map((folder) => folderLabelKey(folder.label)));
  const missingStandardFolders = standardFolders.filter((folder) => !existingFolderLabels.has(folderLabelKey(folder.label)));
  const linksByFolderId = new Map(userFolders.map((folder) => [packetFolderId(folder), []]).filter(([folderId]) => folderId));
  const artifactsByFolderId = new Map(userFolders.map((folder) => [packetFolderId(folder), []]).filter(([folderId]) => folderId));
  const unfiledLinks = [];
  const unfiledArtifacts = [];
  links.forEach((link) => {
    const folderId = linkFolderId(link);
    if (folderId && linksByFolderId.has(folderId)) {
      linksByFolderId.get(folderId).push(link);
      return;
    }
    unfiledLinks.push(link);
  });
  generatedArtifacts.forEach((artifact) => {
    const folderId = artifactFolderId(artifact);
    if (folderId && artifactsByFolderId.has(folderId)) {
      artifactsByFolderId.get(folderId).push(artifact);
      return;
    }
    unfiledArtifacts.push(artifact);
  });
  const fallbackUnfiledDocuments = links.length ? [] : linkedDocuments.map((document) => ({ document, file_id: documentFileId(document) }));
  const checklistLinks = [...unfiledLinks, ...fallbackUnfiledDocuments];
  const folderCards = [
    {
      key: 'checklist',
      type: 'base',
      folderId: '',
      label: 'Checklist item only',
      description: 'Documents linked to this checklist item without a folder yet.',
      links: checklistLinks,
      artifacts: unfiledArtifacts,
    },
    ...topLevelUserFolders.map((folder) => ({
      key: `folder:${packetFolderId(folder)}`,
      type: 'folder',
      folderId: packetFolderId(folder),
      label: folder.label || 'Folder',
      description: folder.description || '',
      folder,
      links: linksByFolderId.get(packetFolderId(folder)) || [],
      artifacts: artifactsByFolderId.get(packetFolderId(folder)) || [],
      children: childFoldersByParentId.get(packetFolderId(folder)) || [],
    })),
    ...missingStandardFolders.map((folder) => ({
      key: `standard:${folderLabelKey(folder.label)}`,
      type: 'suggested',
      folderId: '',
      label: folder.label || 'Standard folder',
      description: folder.description || 'Create this standard folder when it helps organize the packet.',
      folder,
      links: [],
      artifacts: [],
    })),
  ];
  const moveFolderOptions = [
    { value: '', label: 'Checklist item only' },
    ...packetFolderOptionRows(userFolders)
      .map((folder) => ({ value: folder.value, label: `${'— '.repeat(folder.depth)}${folder.label || 'Folder'}` }))
      .filter((folder) => folder.value),
  ];
  const descendantFolderIds = (folderId) => {
    const descendants = new Set();
    const collect = (parentId) => {
      (childFoldersByParentId.get(parentId) || []).forEach((child) => {
        const childId = packetFolderId(child);
        if (!childId || descendants.has(childId)) return;
        descendants.add(childId);
        collect(childId);
      });
    };
    collect(folderId);
    return descendants;
  };
  const templateGuidance = requirement.metadata_json?.upload_guidance;
  const uploadGuidance = Array.isArray(templateGuidance) && templateGuidance.length
    ? templateGuidance
    : REQUIREMENT_UPLOAD_GUIDANCE[requirementId] || [];
  const attentionDetail = attentionReason ||
    (packetItemCount
      ? 'Review the folders below and add anything still missing for this checklist item.'
      : (uploadGuidance[0] || 'Add documents, add a note, or mark this item as may not apply.'));
  const showAttentionPanel = status === 'needs_attention' || !packetItemCount || status === 'needed';
  const statusPillClass = {
    added: 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/70 dark:bg-emerald-950/40 dark:text-emerald-100',
    may_not_apply: 'border-gray-200 bg-gray-50 text-gray-700 dark:border-gray-800 dark:bg-white/5 dark:text-gray-200',
    skipped: 'border-gray-200 bg-gray-50 text-gray-700 dark:border-gray-800 dark:bg-white/5 dark:text-gray-200',
    needs_attention: 'border-amber-300 bg-amber-100 text-amber-950 dark:border-amber-900/70 dark:bg-amber-950/40 dark:text-amber-100',
    needed: 'border-amber-300 bg-amber-100 text-amber-950 dark:border-amber-900/70 dark:bg-amber-950/40 dark:text-amber-100',
  }[status] || 'border-amber-300 bg-amber-100 text-amber-950 dark:border-amber-900/70 dark:bg-amber-950/40 dark:text-amber-100';
  const packetItemSummary = packetItemCount
    ? [
      linkedDocumentCount ? `${linkedDocumentCount} document${linkedDocumentCount === 1 ? '' : 's'}` : null,
      generatedArtifactCount ? `${generatedArtifactCount} generated artifact${generatedArtifactCount === 1 ? '' : 's'}` : null,
    ].filter(Boolean).join(', ')
    : 'No items added';

  async function ensureFolderForCard(card) {
    if (!card) {
      return '';
    }
    if (card.type === 'base') {
      return '';
    }
    if (card.folderId) {
      return card.folderId;
    }
    if (card.type === 'suggested' && typeof onCreateFolder === 'function') {
      const created = await onCreateFolder(requirement, card.folder);
      const createdFolderId = packetFolderId(created);
      if (createdFolderId) return createdFolderId;
      return null;
    }
    return '';
  }

  async function addDocumentsToFolder(card) {
    const folderId = await ensureFolderForCard(card);
    if (folderId === null) return;
    onOpenDocumentPicker(requirement, { folderId });
  }

  function openFolderForm(parentCard = null) {
    setNewFolderParent(parentCard?.type === 'folder'
      ? {
        id: packetFolderId(parentCard.folder) || parentCard.folderId,
        label: parentCard.label,
      }
      : null);
    setNewFolderOpen(true);
  }

  function resetFolderForm() {
    setNewFolderLabel('');
    setNewFolderDescription('');
    setNewFolderParent(null);
    setNewFolderOpen(false);
  }

  function addSubfolderToFolder(card) {
    if (!canContribute || !card || card.type !== 'folder') {
      return;
    }
    const parentFolderId = packetFolderId(card.folder) || card.folderId;
    if (!parentFolderId) {
      return;
    }
    openFolderForm(card);
  }

  function toggleFolderCollapsed(key) {
    setCollapsedFolderKeys((current) => {
      const next = new Set(current);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  }

  function openSectionNote() {
    setDetailsOpen(true);
    setSectionMenuOpen(false);
    window.setTimeout(() => noteRef.current?.focus(), 0);
  }

  async function renameFolder(card) {
    if (!canContribute || !card || card.type !== 'folder' || typeof onUpdateFolder !== 'function') {
      return;
    }
    const currentLabel = String(card.label || '').trim();
    const nextLabel = window.prompt('Rename folder', currentLabel);
    const trimmed = String(nextLabel || '').trim();
    setOpenFolderMenuKey(null);
    if (!trimmed || trimmed === currentLabel) {
      return;
    }
    await onUpdateFolder(requirement, card.folder, { label: trimmed });
  }

  async function dropItemsOnFolder(event, card) {
    event.preventDefault();
    event.stopPropagation();
    setDragOverFolderId(null);
    setInvalidDropFolderId(null);
    if (!canContribute || typeof onDropFiles !== 'function') {
      return;
    }
    const folderId = await ensureFolderForCard(card);
    const folderPayload = event.dataTransfer?.getData('application/x-packet-folder');
    if (folderPayload && typeof onMoveFolder === 'function') {
      try {
        const parsed = JSON.parse(folderPayload);
        if (parsed?.folderId) {
          if (folderId === null) return;
          const invalidTarget = parsed.folderId === folderId || descendantFolderIds(parsed.folderId).has(folderId);
          if (invalidTarget) {
            setInvalidDropFolderId(card.key);
            return;
          }
          onMoveFolder(requirement, parsed, folderId);
          return;
        }
      } catch {
        // Fall through to file-drop handling.
      }
    }
    const linkPayload = event.dataTransfer?.getData('application/x-packet-link') ||
      event.dataTransfer?.getData('text/plain');
    if (linkPayload && typeof onMoveDocumentLink === 'function') {
      try {
        const parsed = JSON.parse(linkPayload);
        if (parsed?.linkId) {
          if (folderId === null) return;
          onMoveDocumentLink(requirement, parsed, folderId);
          return;
        }
      } catch {
        // Fall through to file-drop handling.
      }
    }
    const collected = await collectFilesFromDataTransfer(event.dataTransfer);
    const files = collected.files;
    if (files.length) {
      if (folderId === null) return;
      onDropFiles(requirement, folderId, files);
    }
  }

  function renderLinkedDocumentCard(link, folderLabel = null) {
    const document = link.document || linkDocument(link, linkedDocuments);
    const linkId = linkRecordId(link);
    const fileId = documentFileId(document) || link.file_id || '';
    const currentFolderId = linkFolderId(link);
    const moveBusy = movingLink === linkId;
    const canPreview = Boolean(fileId);
    const documentName = documentDisplayName(document);
    const movePayload = { linkId, fileId, fromFolderId: currentFolderId, documentName };
    return (
      <div
        key={linkId || fileId || `${documentName}:${folderLabel || 'folder'}`}
        draggable={Boolean(canContribute && linkId)}
        onDragStart={(event) => {
          if (!linkId) return;
          event.stopPropagation();
          const payload = JSON.stringify(movePayload);
          event.dataTransfer.effectAllowed = 'move';
          event.dataTransfer.setData('application/x-packet-link', payload);
          event.dataTransfer.setData('text/plain', payload);
        }}
        onDragEnd={(event) => {
          event.stopPropagation();
        }}
        className={`ml-8 flex flex-col gap-2 rounded-sm bg-[var(--lakai-surface-muted)] px-3 py-2 transition sm:flex-row sm:items-center sm:justify-between ${
          linkId && canContribute ? 'cursor-grab active:cursor-grabbing' : ''
        }`}
        title={linkId && canContribute ? 'Drag to another packet folder to move this packet link.' : undefined}
      >
        <div className="min-w-0">
          <div className="group/filename flex min-w-0 items-center gap-2">
            <FileText size={14} className="shrink-0 text-[var(--lakai-text-muted)]" aria-hidden="true" />
            <button
              type="button"
              onClick={() => onPreviewDocument(document, link)}
              disabled={!canPreview}
              className="min-w-0 truncate text-left text-sm font-semibold text-[var(--lakai-text)] transition hover:text-[var(--lakai-primary)] disabled:cursor-not-allowed disabled:hover:text-[var(--lakai-text)]"
              title={canPreview ? 'Click to preview' : undefined}
            >
              {documentName}
            </button>
            {canPreview ? (
              <Eye
                size={14}
                className="shrink-0 text-[var(--lakai-primary)] opacity-0 transition group-hover/filename:opacity-100 group-focus-within/filename:opacity-100"
                aria-hidden="true"
              />
            ) : null}
          </div>
          <div className="mt-1 flex flex-wrap gap-2 text-xs text-[var(--lakai-text-muted)]">
            <span>{document.source_label || document.source_provider || 'Linked from Documents'}</span>
            {document.readiness_label ? <span>{document.readiness_label}</span> : null}
            {folderLabel ? <span>{folderLabel}</span> : null}
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
          {linkId && canContribute ? (
            <label className="block opacity-70 transition hover:opacity-100 focus-within:opacity-100">
              <span className="sr-only">Move {documentName} to folder</span>
              <select
                value={currentFolderId || ''}
                onChange={(event) => onMoveDocumentLink(requirement, movePayload, event.target.value)}
                disabled={moveBusy}
                className="min-h-8 max-w-[8rem] rounded-md border border-transparent bg-transparent px-1 py-1 text-[11px] font-semibold text-[var(--lakai-text-muted)] outline-none transition hover:border-[var(--lakai-border)] hover:bg-[var(--lakai-surface)] focus:border-[var(--lakai-primary)] focus:bg-[var(--lakai-surface)] focus:ring-2 focus:ring-[var(--lakai-primary)]/20 disabled:cursor-not-allowed disabled:opacity-60"
                title="Move to folder"
              >
                {moveFolderOptions.map((option) => (
                  <option key={option.value || 'checklist'} value={option.value}>{option.label}</option>
                ))}
              </select>
            </label>
          ) : null}
          {linkId ? (
            <button
              type="button"
              onClick={() => onUnlinkDocument(requirement, link)}
              disabled={!canContribute || unlinking === linkId || moveBusy}
              aria-label={`Remove ${documentName} from this packet item`}
              className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-transparent text-red-700 transition hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-60 dark:text-red-300 dark:hover:bg-red-950/30"
              title="Remove from this packet item"
            >
              {unlinking === linkId || moveBusy ? <Loader2 className="animate-spin" size={14} aria-hidden="true" /> : <X size={15} aria-hidden="true" />}
            </button>
          ) : null}
        </div>
      </div>
    );
  }

  function groupedLinksForFolder(cardLinks, card) {
    const direct = [];
    const childFolders = new Map();
    const folderLabel = card?.label || '';
    cardLinks.forEach((link) => {
      const document = link.document || linkDocument(link, linkedDocuments);
      const childPath = childFolderPathForLink(link, document, folderLabel, card);
      if (!childPath) {
        direct.push(link);
        return;
      }
      if (!childFolders.has(childPath)) {
        childFolders.set(childPath, []);
      }
      childFolders.get(childPath).push(link);
    });
    return {
      direct,
      childFolders: Array.from(childFolders.entries()).map(([label, links]) => ({ label, links })),
    };
  }

  function renderChildFolderGroup(group, parentLabel) {
    return (
      <div key={`child-folder:${parentLabel}:${group.label}`} className="ml-8 rounded-md border border-[var(--lakai-border)] bg-[var(--lakai-surface)]/70 p-2">
        <div className="mb-2 flex items-center justify-between gap-2 border-b border-[var(--lakai-border)] pb-2">
          <div className="flex min-w-0 items-center gap-2">
            <Folder size={15} className="shrink-0 text-amber-700 dark:text-amber-300" aria-hidden="true" />
            <p className="min-w-0 truncate text-sm font-semibold text-[var(--lakai-text)]" title={group.label}>
              {group.label}
            </p>
          </div>
          <span className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-900 dark:bg-amber-950/50 dark:text-amber-100">
            {group.links.length} file{group.links.length === 1 ? '' : 's'}
          </span>
        </div>
        <div className="space-y-2">
          {group.links.map((link) => renderLinkedDocumentCard(link, group.label))}
        </div>
      </div>
    );
  }

  function cardFromUserFolder(folder, depth = 0) {
    const folderId = packetFolderId(folder);
    return {
      key: `folder:${folderId}`,
      type: 'folder',
      folderId,
      label: folder.label || 'Folder',
      description: folder.description || '',
      folder,
      depth,
      links: linksByFolderId.get(folderId) || [],
      artifacts: artifactsByFolderId.get(folderId) || [],
      children: childFoldersByParentId.get(folderId) || [],
    };
  }

  function renderGeneratedArtifactCard(artifact, folderLabel = null) {
    const artifactId = artifactRecordId(artifact);
    const title = artifactTitle(artifact);
    const answerPreview = artifact.answer_preview || artifact.metadata_json?.answer_preview || '';
    const citationCount = Number(artifact.citation_count ?? artifact.metadata_json?.citation_count ?? 0);
    return (
      <div
        key={artifactId || title}
        className="ml-8 rounded-sm border border-sky-200 bg-sky-50/70 px-3 py-2 dark:border-sky-900/70 dark:bg-sky-950/30"
      >
        <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <div className="flex min-w-0 items-center gap-2">
              <ClipboardCheck size={14} className="shrink-0 text-sky-700 dark:text-sky-300" aria-hidden="true" />
              <p className="min-w-0 truncate text-sm font-semibold text-[var(--lakai-text)]" title={title}>
                {title}
              </p>
            </div>
            <div className="mt-1 flex flex-wrap gap-2 text-xs text-[var(--lakai-text-muted)]">
              <span>Generated answer artifact</span>
              <span>Not source evidence</span>
              <span>No propagation</span>
              {citationCount ? <span>{citationCount} source citation{citationCount === 1 ? '' : 's'}</span> : null}
              {folderLabel ? <span>{folderLabel}</span> : null}
            </div>
            {answerPreview ? (
              <p className="mt-2 line-clamp-2 text-xs leading-5 text-[var(--lakai-text-muted)]">
                {answerPreview}
              </p>
            ) : null}
          </div>
          <span className="shrink-0 rounded-full border border-sky-200 bg-white px-2.5 py-1 text-xs font-semibold text-sky-800 dark:border-sky-900/70 dark:bg-sky-950/50 dark:text-sky-100">
            Review material
          </span>
          <button
            type="button"
            onClick={() => onPreviewArtifact?.(artifact)}
            className="inline-flex min-h-9 shrink-0 items-center justify-center gap-1 rounded-md border border-sky-200 bg-white px-2 text-xs font-semibold text-sky-800 transition hover:border-sky-400 hover:bg-sky-50 dark:border-sky-900/70 dark:bg-sky-950/50 dark:text-sky-100"
          >
            <Eye size={14} aria-hidden="true" />
            Read artifact
          </button>
          <button
            type="button"
            onClick={() => onExportArtifact?.(requirement, artifact)}
            disabled={exportingArtifactId === artifactId}
            className="inline-flex min-h-9 shrink-0 items-center justify-center gap-1 rounded-md border border-sky-200 bg-white px-2 text-xs font-semibold text-sky-800 transition hover:border-sky-400 hover:bg-sky-50 disabled:cursor-not-allowed disabled:opacity-60 dark:border-sky-900/70 dark:bg-sky-950/50 dark:text-sky-100"
          >
            {exportingArtifactId === artifactId ? <Loader2 className="animate-spin" size={14} aria-hidden="true" /> : <Download size={14} aria-hidden="true" />}
            Download artifact
          </button>
        </div>
      </div>
    );
  }

  function renderFolderTile(card) {
    const isChecklistOnly = card.type === 'base';
    const isSuggested = card.type === 'suggested';
    const isDragTarget = dragOverFolderId === card.key;
    const isInvalidDropTarget = invalidDropFolderId === card.key;
    const cardLinks = Array.isArray(card.links) ? card.links : [];
    const cardArtifacts = Array.isArray(card.artifacts) ? card.artifacts : [];
    const childFolders = Array.isArray(card.children) ? card.children : [];
    const childFolderCards = childFolders.map((folder) => cardFromUserFolder(folder, (card.depth || 0) + 1));
    const groupedLinks = groupedLinksForFolder(cardLinks, card);
    const childItemCount = childFolderCards.reduce((total, childCard) => total + childCard.links.length + childCard.artifacts.length, 0);
    const cardItemCount = cardLinks.length + cardArtifacts.length;
    const visibleItemCount = cardItemCount + childItemCount;
    const folderCountLabel = isSuggested ? '' : (visibleItemCount ? `${visibleItemCount} item${visibleItemCount === 1 ? '' : 's'}` : 'Empty');
    const canEditFolder = canContribute && card.type === 'folder';
    const folderId = card.folderId || packetFolderId(card.folder);
    const actionBusy = folderAction?.endsWith(`:${folderId}`);
    const folderHasGeneratedArtifacts = cardArtifacts.length > 0;
    const hasNestedContent = Boolean(cardItemCount || groupedLinks.childFolders.length || childFolderCards.length);
    const collapsed = collapsedFolderKeys.has(card.key);
    const depth = card.depth || 0;
    const nestedIndentClass = depth ? 'ml-5 border-l border-[var(--lakai-border)] pl-3' : '';
    const folderDragPayload = folderId
      ? {
        folderId,
        fromParentFolderId: packetFolderParentId(card.folder) || '',
        folderLabel: card.label,
      }
      : null;
    const activeFolderDragInvalid = draggingFolder?.folderId && (
      draggingFolder.folderId === folderId ||
      descendantFolderIds(draggingFolder.folderId).has(folderId)
    );
    return (
      <div
        key={card.key}
        className={`${nestedIndentClass} border-b border-[var(--lakai-border)] py-3 transition`}
        title={canEditFolder ? 'Drag this folder to move it under another packet folder.' : undefined}
      >
        <div
          draggable={Boolean(canEditFolder && folderDragPayload)}
          onDragStart={(event) => {
            if (!folderDragPayload) return;
            event.stopPropagation();
            const payload = JSON.stringify(folderDragPayload);
            event.dataTransfer.effectAllowed = 'move';
            event.dataTransfer.setData('application/x-packet-folder', payload);
            event.dataTransfer.setData('text/plain', payload);
            setDraggingFolder(folderDragPayload);
          }}
          onDragEnd={(event) => {
            event.stopPropagation();
            setDraggingFolder(null);
            setDragOverFolderId(null);
            setInvalidDropFolderId(null);
          }}
          onDragOver={(event) => {
            if (!canContribute) return;
            event.preventDefault();
            event.stopPropagation();
            const hasFolderDrag = dragHasPacketFolder(event);
            const invalidTarget = hasFolderDrag && activeFolderDragInvalid;
            event.dataTransfer.dropEffect = invalidTarget ? 'none' : (dragHasFiles(event) ? 'copy' : 'move');
            setInvalidDropFolderId(invalidTarget ? card.key : null);
            setDragOverFolderId(invalidTarget ? null : card.key);
          }}
          onDragEnter={(event) => {
            if (!canContribute) return;
            event.preventDefault();
            event.stopPropagation();
          }}
          onDragLeave={(event) => {
            event.stopPropagation();
            if (event.currentTarget.contains(event.relatedTarget)) return;
            setDragOverFolderId((current) => (current === card.key ? null : current));
            setInvalidDropFolderId((current) => (current === card.key ? null : current));
          }}
          onDrop={(event) => dropItemsOnFolder(event, card)}
          className={`flex flex-col gap-3 rounded-md px-2 py-2 transition sm:flex-row sm:items-center sm:justify-between ${
          isDragTarget
            ? 'bg-sky-50 ring-2 ring-[var(--lakai-primary)] dark:bg-sky-950/30'
            : isInvalidDropTarget
              ? 'bg-red-50 ring-2 ring-red-300 dark:bg-red-950/30 dark:ring-red-800'
              : ''
        } ${canEditFolder ? 'cursor-grab active:cursor-grabbing' : ''}`}
        >
          <div className="flex min-w-0 items-start gap-3">
            {hasNestedContent ? (
              <button
                type="button"
                onClick={() => toggleFolderCollapsed(card.key)}
                className="mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[var(--lakai-text-muted)] transition hover:bg-[var(--lakai-surface-muted)] hover:text-[var(--lakai-text)]"
                title={collapsed ? 'Expand folder' : 'Collapse folder'}
                aria-expanded={!collapsed}
              >
                <ChevronDown className={`transition ${collapsed ? '-rotate-90' : ''}`} size={14} aria-hidden="true" />
                <span className="sr-only">{collapsed ? 'Expand' : 'Collapse'} {card.label}</span>
              </button>
            ) : (
              <span className="mt-0.5 h-6 w-6 shrink-0" aria-hidden="true" />
            )}
            <span className={`mt-0.5 inline-flex min-h-6 min-w-6 items-center justify-center ${
              isChecklistOnly ? 'text-[var(--lakai-text-muted)]' : visibleItemCount ? 'text-[var(--lakai-accent)]' : 'text-[var(--lakai-text-muted)]'
            }`}>
              <Folder size={19} fill={visibleItemCount ? 'currentColor' : 'none'} aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <p className="break-words text-sm font-semibold text-[var(--lakai-text)]">{card.label}</p>
                {folderCountLabel ? (
                  <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                    visibleItemCount
                      ? 'bg-amber-100 text-amber-950 dark:bg-amber-950/50 dark:text-amber-100'
                      : 'bg-[var(--lakai-surface-muted)] text-[var(--lakai-text-muted)]'
                  }`}>
                    {folderCountLabel}
                  </span>
                ) : null}
              </div>
              {card.description ? <p className="mt-1 text-xs text-[var(--lakai-text-muted)]">{card.description}</p> : null}
              {cardItemCount ? null : (
                <p className="mt-1 text-xs text-[var(--lakai-text-muted)]">
                  {isSuggested ? 'Create this folder when it helps your packet.' : 'Drop files here or add documents to this folder.'}
                </p>
              )}
            </div>
          </div>
          <div className="relative flex shrink-0 flex-wrap items-center gap-2 sm:justify-end">
            {canContribute ? (
              <>
                {isSuggested ? (
                  <button
                    type="button"
                    onClick={() => addDocumentsToFolder(card)}
                    disabled={Boolean(folderAction)}
                    className="inline-flex min-h-9 min-w-9 items-center justify-center rounded-md border border-dashed border-[var(--lakai-border)] bg-transparent text-[var(--lakai-text-muted)] transition hover:border-[var(--lakai-primary)] hover:bg-[var(--lakai-surface-muted)] hover:text-[var(--lakai-primary)] disabled:cursor-not-allowed disabled:opacity-60"
                    title="Add this folder template"
                  >
                    <FolderPlus size={16} aria-hidden="true" />
                    <span className="sr-only">Add folder template: {card.label}</span>
                  </button>
                ) : null}
                {canEditFolder ? (
                  <div className="relative">
                    <button
                      type="button"
                      draggable={false}
                      onMouseDown={(event) => event.stopPropagation()}
                      onClick={(event) => {
                        event.stopPropagation();
                        setOpenFolderMenuKey((current) => (current === card.key ? null : card.key));
                      }}
                      className="relative inline-flex min-h-9 min-w-9 items-center justify-center rounded-md border border-transparent bg-transparent text-[var(--lakai-text-muted)] transition hover:border-[var(--lakai-border)] hover:bg-[var(--lakai-surface)] hover:text-[var(--lakai-primary)]"
                      title={`Folder options for ${card.label}`}
                      aria-expanded={openFolderMenuKey === card.key}
                      aria-haspopup="menu"
                    >
                      <Folder size={17} aria-hidden="true" />
                      <MoreVertical className="absolute -right-0.5 -top-0.5 rounded-full bg-[var(--lakai-surface)]" size={13} aria-hidden="true" />
                      <span className="sr-only">Folder options for {card.label}</span>
                    </button>
                    {openFolderMenuKey === card.key ? (
                      <div
                        className="absolute right-0 z-30 mt-2 w-52 rounded-md border border-[var(--lakai-border)] bg-[var(--lakai-surface)] p-1 text-sm shadow-lg"
                        role="menu"
                        onMouseDown={(event) => event.stopPropagation()}
                        onClick={(event) => event.stopPropagation()}
                      >
                        <button
                          type="button"
                          className="flex w-full items-center gap-2 rounded px-3 py-2 text-left text-[var(--lakai-text)] transition hover:bg-[var(--lakai-surface-muted)]"
                          onClick={() => {
                            setOpenFolderMenuKey(null);
                            const nextDescription = window.prompt('Folder note', card.description || '');
                            if (nextDescription !== null) {
                              onUpdateFolder?.(requirement, card.folder, { description: String(nextDescription).trim() });
                            }
                          }}
                          role="menuitem"
                        >
                          <StickyNote size={15} aria-hidden="true" />
                          Add note
                        </button>
                        <button
                          type="button"
                          className="flex w-full items-center gap-2 rounded px-3 py-2 text-left text-[var(--lakai-text)] transition hover:bg-[var(--lakai-surface-muted)]"
                          onClick={() => {
                            setOpenFolderMenuKey(null);
                            addSubfolderToFolder(card);
                          }}
                          role="menuitem"
                        >
                          <FolderPlus size={15} aria-hidden="true" />
                          Add subfolder
                        </button>
                        <button
                          type="button"
                          className="flex w-full items-center gap-2 rounded px-3 py-2 text-left text-[var(--lakai-text)] transition hover:bg-[var(--lakai-surface-muted)]"
                          onClick={() => {
                            setOpenFolderMenuKey(null);
                            addDocumentsToFolder(card);
                          }}
                          role="menuitem"
                        >
                          <FileUp size={15} aria-hidden="true" />
                          Add documents
                        </button>
                        <button
                          type="button"
                          className="flex w-full items-center gap-2 rounded px-3 py-2 text-left text-[var(--lakai-text)] transition hover:bg-[var(--lakai-surface-muted)]"
                          onClick={() => renameFolder(card)}
                          role="menuitem"
                        >
                          <Pencil size={15} aria-hidden="true" />
                          Rename folder
                        </button>
                        <button
                          type="button"
                          disabled={Boolean(folderAction) || folderHasGeneratedArtifacts || childFolderCards.length > 0}
                          className="flex w-full items-center gap-2 rounded px-3 py-2 text-left text-red-700 transition hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50 dark:text-red-300 dark:hover:bg-red-950/30"
                          onClick={() => {
                            setOpenFolderMenuKey(null);
                            onDeleteFolder(requirement, card.folder, card.links);
                          }}
                          title={childFolderCards.length ? 'Remove child folders before deleting this folder.' : folderHasGeneratedArtifacts ? 'Remove generated artifacts from this folder before deleting it.' : 'Remove this packet folder. Case documents are not deleted.'}
                          role="menuitem"
                        >
                          {actionBusy ? <Loader2 className="animate-spin" size={15} aria-hidden="true" /> : <Trash2 size={15} aria-hidden="true" />}
                          Remove folder
                        </button>
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </>
            ) : null}
          </div>
        </div>
        {hasNestedContent && !collapsed ? (
          <div className="mt-3 space-y-2">
            {groupedLinks.direct.map((link) => renderLinkedDocumentCard(link, isChecklistOnly ? null : card.label))}
            {groupedLinks.childFolders.map((group) => renderChildFolderGroup(group, card.label))}
            {cardArtifacts.map((artifact) => renderGeneratedArtifactCard(artifact, isChecklistOnly ? null : card.label))}
            {childFolderCards.map((childCard) => renderFolderTile(childCard))}
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <article
      id={requirementAnchorId(requirementId)}
      data-requirement-id={requirementId}
      className="scroll-mt-6 rounded-lg border border-gray-200 bg-white p-4 shadow-sm dark:border-gray-800 dark:bg-[#101820]"
    >
      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h4 className="break-words font-serif text-xl text-[var(--lakai-text)]">{requirement.label}</h4>
            <label className="relative inline-flex">
              <span className="sr-only">Requirement status</span>
              <select
                value={status}
                onChange={(event) => {
                  const nextStatus = event.target.value;
                  setStatus(nextStatus);
                  onStatusDraftChange?.(requirementId, nextStatus);
                }}
                disabled={!canContribute || rowSaving}
                className={`min-h-8 appearance-none rounded-full border py-1 pl-3 pr-8 text-xs font-semibold outline-none transition focus:ring-2 focus:ring-[var(--lakai-primary)]/20 disabled:cursor-not-allowed disabled:opacity-70 ${statusPillClass}`}
              >
                {REQUIREMENT_STATUS_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>{option.label}</option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-current" size={14} aria-hidden="true" />
            </label>
            <span className="text-sm text-[var(--lakai-text-muted)]">
              {packetItemSummary}
            </span>
          </div>
          {requirement.description ? <p className="mt-2 text-sm text-[var(--lakai-text-muted)]">{requirement.description}</p> : null}
        </div>
        {canContribute ? (
          <div className="relative flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => setSectionMenuOpen((current) => !current)}
              className="inline-flex min-h-10 min-w-10 items-center justify-center rounded-md text-[var(--lakai-text-muted)] transition hover:bg-[var(--lakai-surface-muted)] hover:text-[var(--lakai-primary)]"
              title="Section options"
              aria-haspopup="menu"
              aria-expanded={sectionMenuOpen}
            >
              <MoreVertical size={20} aria-hidden="true" />
              <span className="sr-only">Section options</span>
            </button>
            {sectionMenuOpen ? (
              <div className="absolute right-0 top-full z-30 mt-2 w-52 rounded-md border border-[var(--lakai-border)] bg-[var(--lakai-surface)] p-1 text-sm shadow-lg" role="menu">
                <button
                  type="button"
                  className="flex w-full items-center gap-2 rounded px-3 py-2 text-left text-[var(--lakai-text)] transition hover:bg-[var(--lakai-surface-muted)]"
                  onClick={openSectionNote}
                  role="menuitem"
                >
                  <StickyNote size={15} aria-hidden="true" />
                  Add note
                </button>
                <button
                  type="button"
                  className="flex w-full items-center gap-2 rounded px-3 py-2 text-left text-[var(--lakai-text)] transition hover:bg-[var(--lakai-surface-muted)]"
                  onClick={() => {
                    setSectionMenuOpen(false);
                    if (newFolderOpen && !newFolderParent) {
                      resetFolderForm();
                    } else {
                      openFolderForm();
                    }
                  }}
                  role="menuitem"
                >
                  <FolderPlus size={15} aria-hidden="true" />
                  Add folder
                </button>
                <button
                  type="button"
                  disabled
                  className="flex w-full cursor-not-allowed items-center gap-2 rounded px-3 py-2 text-left text-red-700 opacity-50 dark:text-red-300"
                  title="Packet template sections cannot be removed yet."
                  role="menuitem"
                >
                  <Trash2 size={15} aria-hidden="true" />
                  Remove section
                </button>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>

      {showAttentionPanel ? (
        <section className="mt-5 border-l-4 border-[var(--lakai-primary)] bg-[var(--lakai-surface-muted)] px-4 py-3">
          <div className="flex gap-3">
            <Info className="mt-0.5 shrink-0 text-[var(--lakai-primary)]" size={18} aria-hidden="true" />
            <div>
              <p className="text-sm font-semibold text-[var(--lakai-text)]">What needs attention</p>
              <p className="mt-1 text-sm text-[var(--lakai-text)]">{attentionDetail}</p>
            </div>
          </div>
        </section>
      ) : null}

      <details
        open={detailsOpen}
        onToggle={(event) => setDetailsOpen(event.currentTarget.open)}
        className="mt-4 rounded-md border border-[var(--lakai-border)] bg-[var(--lakai-surface)]"
      >
        <summary className="cursor-pointer px-3 py-2 text-sm font-semibold text-[var(--lakai-text)]">
          Notes and item details
        </summary>
        <div className="space-y-4 border-t border-[var(--lakai-border)] p-3">
          {uploadGuidance.length ? (
            <div>
              <p className="text-sm font-semibold text-[var(--lakai-text)]">What to upload</p>
              <ul className="mt-2 space-y-1.5 text-sm text-[var(--lakai-text-muted)]">
                {uploadGuidance.map((item) => (
                  <li key={item} className="flex gap-2">
                    <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--lakai-primary)]" aria-hidden="true" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
              <p className="mt-3 text-xs text-[var(--lakai-text-muted)]">
                This checklist is for organization and review. Your situation, court order, or lawyer may require different or additional documents.
              </p>
            </div>
          ) : null}
          <label className="block">
            <span className="text-xs font-semibold uppercase text-gray-500 dark:text-gray-400">Note</span>
            <textarea
              ref={noteRef}
              value={note}
              onChange={(event) => setNote(event.target.value)}
              rows={3}
              maxLength={2000}
              placeholder="Add a short note for your own review or for a lawyer later."
              className="mt-1 w-full rounded-md border border-[var(--lakai-border)] bg-[var(--lakai-surface)] px-3 py-2 text-sm text-[var(--lakai-text)] outline-none focus:border-[var(--lakai-primary)] focus:ring-2 focus:ring-[var(--lakai-primary)]/20"
            />
          </label>
          {status === 'needs_attention' ? (
            <label className="block">
              <span className="text-xs font-semibold uppercase text-gray-500 dark:text-gray-400">What needs attention?</span>
              <input
                type="text"
                value={attentionReason}
                onChange={(event) => setAttentionReason(event.target.value)}
                maxLength={500}
                placeholder="Example: waiting for bank statements or review with lawyer."
                className="mt-1 min-h-10 w-full rounded-md border border-[var(--lakai-border)] bg-[var(--lakai-surface)] px-3 py-2 text-sm text-[var(--lakai-text)] outline-none focus:border-[var(--lakai-primary)] focus:ring-2 focus:ring-[var(--lakai-primary)]/20"
              />
            </label>
          ) : null}
        </div>
      </details>

      <section className="mt-4 rounded-lg border border-[var(--lakai-border)] bg-[var(--lakai-surface)]">
        <div className="p-3">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <p className="text-sm font-semibold text-[var(--lakai-text)]">Packet folders</p>
              <p className="mt-1 text-xs text-[var(--lakai-text-muted)]">
                Drag documents into a folder, preview them, or remove the packet link without deleting the case document.
              </p>
            </div>
            {canContribute ? (
              <div className="flex flex-wrap gap-2">
                {missingStandardFolders.length ? (
                  <button
                    type="button"
                    disabled={Boolean(folderAction)}
                    onClick={async () => {
                      for (const folder of missingStandardFolders) {
                        const created = await onCreateFolder(requirement, folder);
                        if (!created) break;
                      }
                    }}
                    className="inline-flex min-h-9 min-w-9 items-center justify-center rounded-md border border-[var(--lakai-border)] bg-[var(--lakai-surface-muted)] text-[var(--lakai-text)] transition hover:bg-white disabled:cursor-not-allowed disabled:opacity-60 dark:hover:bg-white/10"
                    title="Add standard folders"
                  >
                    {folderAction === `create:${requirementId}` ? <Loader2 className="animate-spin" size={14} aria-hidden="true" /> : <FolderPlus size={14} aria-hidden="true" />}
                    <span className="sr-only">Add standard folders</span>
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={() => {
                    if (newFolderOpen && !newFolderParent) {
                      resetFolderForm();
                    } else {
                      openFolderForm();
                    }
                  }}
                  className="inline-flex min-h-9 min-w-9 items-center justify-center rounded-md border border-[var(--lakai-border)] bg-[var(--lakai-surface-muted)] text-[var(--lakai-text)] transition hover:bg-white dark:hover:bg-white/10"
                  title="Add custom folder"
                >
                  <FolderPlus size={14} aria-hidden="true" />
                  <span className="sr-only">Add custom folder</span>
                </button>
              </div>
            ) : null}
          </div>

          {missingStandardFolders.length ? (
            <div className="mt-3 rounded-md border border-dashed border-[var(--lakai-border)] bg-[var(--lakai-surface-muted)] p-2">
              <p className="text-xs font-semibold uppercase text-[var(--lakai-text-muted)]">Suggested standard folders</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {missingStandardFolders.slice(0, 8).map((folder) => (
                  <span key={folder.label} className="rounded-full border border-[var(--lakai-border)] bg-[var(--lakai-surface)] px-2.5 py-1 text-xs text-[var(--lakai-text-muted)]">
                    {folder.label}
                  </span>
                ))}
                {missingStandardFolders.length > 8 ? (
                  <span className="rounded-full border border-[var(--lakai-border)] bg-[var(--lakai-surface)] px-2.5 py-1 text-xs text-[var(--lakai-text-muted)]">
                    +{missingStandardFolders.length - 8} more
                  </span>
                ) : null}
              </div>
              <p className="mt-2 text-xs text-[var(--lakai-text-muted)]">
                These are organization folders, not legal conclusions. You can add only the ones that help your packet.
              </p>
            </div>
          ) : null}

          {newFolderOpen ? (
            <div className="mt-3 rounded-md border border-[var(--lakai-border)] bg-[var(--lakai-surface-muted)] p-3">
              <div className="mb-2 flex items-center justify-between gap-2">
                <p className="text-xs font-semibold uppercase text-[var(--lakai-text-muted)]">
                  {newFolderParent?.label ? `Subfolder under ${newFolderParent.label}` : 'Custom folder'}
                </p>
                <button
                  type="button"
                  onClick={resetFolderForm}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-full text-[var(--lakai-text-muted)] transition hover:bg-[var(--lakai-surface)] hover:text-[var(--lakai-text)]"
                  title="Close folder form"
                >
                  <X size={14} aria-hidden="true" />
                  <span className="sr-only">Close folder form</span>
                </button>
              </div>
              <div className="grid gap-2 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] md:items-end">
              <label className="block">
                <span className="text-xs font-semibold uppercase text-gray-500 dark:text-gray-400">Folder name</span>
                <input
                  type="text"
                  value={newFolderLabel}
                  onChange={(event) => setNewFolderLabel(event.target.value)}
                  maxLength={120}
                  placeholder="Example: Chase checking or 2025"
                  className="mt-1 min-h-10 w-full rounded-md border border-[var(--lakai-border)] bg-[var(--lakai-surface)] px-3 py-2 text-sm text-[var(--lakai-text)] outline-none focus:border-[var(--lakai-primary)] focus:ring-2 focus:ring-[var(--lakai-primary)]/20"
                />
              </label>
              <label className="block">
                <span className="text-xs font-semibold uppercase text-gray-500 dark:text-gray-400">Description</span>
                <input
                  type="text"
                  value={newFolderDescription}
                  onChange={(event) => setNewFolderDescription(event.target.value)}
                  maxLength={240}
                  placeholder="Optional"
                  className="mt-1 min-h-10 w-full rounded-md border border-[var(--lakai-border)] bg-[var(--lakai-surface)] px-3 py-2 text-sm text-[var(--lakai-text)] outline-none focus:border-[var(--lakai-primary)] focus:ring-2 focus:ring-[var(--lakai-primary)]/20"
                />
              </label>
              <button
                type="button"
                disabled={!newFolderLabel.trim() || Boolean(folderAction)}
                onClick={async () => {
                  const created = await onCreateFolder(requirement, {
                    label: newFolderLabel.trim(),
                    description: newFolderDescription.trim() || undefined,
                    ...(newFolderParent?.id ? {
                      parent_folder_id: newFolderParent.id,
                      parent_folder_label: newFolderParent.label,
                    } : {}),
                  });
                  if (created) {
                    resetFolderForm();
                  }
                }}
                className="inline-flex min-h-10 items-center justify-center gap-2 rounded-md bg-[var(--lakai-primary)] px-3 py-2 text-xs font-semibold text-white transition hover:bg-[var(--lakai-primary-strong)] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {folderAction === `create:${requirementId}` ? <Loader2 className="animate-spin" size={14} aria-hidden="true" /> : <FolderPlus size={14} aria-hidden="true" />}
                Save folder
              </button>
              </div>
            </div>
          ) : null}

          <div className="mt-3 divide-y divide-[var(--lakai-border)]">
            {folderCards.map((card) => renderFolderTile(card))}
          </div>
        </div>
      </section>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-gray-500 dark:text-gray-400">
          Financial packets may contain sensitive personal and financial information. Review carefully before sharing, serving, or filing.
        </p>
        <button
          type="button"
          disabled={!canContribute || !changed || rowSaving}
          onClick={() => onSave(packetId, requirementId, { status, user_note: note, attention_reason: attentionReason })}
          className="inline-flex min-h-11 items-center gap-2 rounded-md bg-sky-700 px-4 py-2 text-sm font-semibold text-white hover:bg-sky-800 disabled:cursor-not-allowed disabled:opacity-60 dark:bg-sky-600 dark:hover:bg-sky-500"
        >
          {rowSaving ? <Loader2 className="animate-spin" size={16} aria-hidden="true" /> : <Save size={16} aria-hidden="true" />}
          Save item
        </button>
      </div>
    </article>
  );
}

export default function PacketsPage() {
  const { caseId, packetId } = useParams();
  const navigate = useNavigate();
  const { getAccessToken } = useEvidenceAuth();
  const { recordFingerprint } = useApiStatus();
  const { activeCase } = useCaseContext();
  const { canContribute } = useOperatorMode();
  const [state, setState] = useState({
    loading: true,
    templatesLoading: true,
    creating: null,
    savingRequirement: null,
    error: null,
    notice: null,
    templates: [],
    packets: [],
    packet: null,
    fingerprint: null,
  });
  const [showCreateFlow, setShowCreateFlow] = useState(false);
  const [documentPicker, setDocumentPicker] = useState({
    open: false,
    requirement: null,
    mode: 'existing',
    loading: false,
    linking: false,
    search: '',
    documents: [],
    selectedFileIds: [],
    folderId: '',
    localUploading: false,
    localUploadItems: [],
    connectorsLoading: false,
    connectorAction: null,
    connectorError: null,
    connectors: [],
    driveSearch: '',
    driveLoading: false,
    driveAction: null,
    driveItems: [],
    drivePath: [{ id: 'root', name: 'My Drive' }],
    driveSelectedIds: [],
    driveImportFailures: [],
  });
  const [unlinking, setUnlinking] = useState(null);
  const [movingLink, setMovingLink] = useState(null);
  const [folderAction, setFolderAction] = useState(null);
  const [activeSection, setActiveSection] = useState(null);
  const [requirementDraftStatuses, setRequirementDraftStatuses] = useState({});
  const [preview, setPreview] = useState({
    open: false,
    loading: false,
    error: null,
    document: null,
    previewUrl: null,
    previewContentType: null,
  });
  const [artifactPreview, setArtifactPreview] = useState({
    open: false,
    artifact: null,
    selectedCitation: null,
  });
  const [exportingArtifactId, setExportingArtifactId] = useState(null);
  const [packetExport, setPacketExport] = useState(emptyPacketExportState);
  const packetExportRequestRef = useRef({
    requestId: 0,
    controller: null,
    packetId: null,
  });
  const exportingPacket = packetExport.phase === PACKET_EXPORT_PHASE.PREPARING;
  const currentPacketExportRevision = useMemo(
    () => packetExportRevision(state.packet),
    [state.packet],
  );

  useEffect(() => () => {
    if (preview.previewUrl) {
      URL.revokeObjectURL(preview.previewUrl);
    }
  }, [preview.previewUrl]);

  useEffect(() => () => {
    if (packetExport.downloadUrl) {
      URL.revokeObjectURL(packetExport.downloadUrl);
    }
  }, [packetExport.downloadUrl]);

  useEffect(() => {
    packetExportRequestRef.current.controller?.abort();
    packetExportRequestRef.current = {
      requestId: packetExportRequestRef.current.requestId + 1,
      controller: null,
      packetId: null,
    };
    setPacketExport(emptyPacketExportState());
    return () => {
      packetExportRequestRef.current.controller?.abort();
    };
  }, [caseId, currentPacketExportRevision, packetId]);

  useEffect(() => {
    if (!documentPicker.open || documentPicker.mode !== 'existing') {
      return undefined;
    }
    const timeoutId = window.setTimeout(async () => {
      setDocumentPicker((current) => ({ ...current, loading: true }));
      try {
        const token = await getAccessToken();
        const result = await evidenceApi.getDocuments(
          caseId,
          {
            limit: 50,
            offset: 0,
            q: documentPicker.search || undefined,
            sort_by: 'updated_at',
            sort_dir: 'desc',
          },
          { token },
        );
        recordFingerprint(result, 'Packet document picker');
        setDocumentPicker((current) => ({
          ...current,
          loading: false,
          documents: result.data?.documents || [],
        }));
      } catch (error) {
        setDocumentPicker((current) => ({ ...current, loading: false }));
        setState((current) => ({ ...current, error }));
      }
    }, 350);
    return () => window.clearTimeout(timeoutId);
  }, [caseId, documentPicker.mode, documentPicker.open, documentPicker.search, getAccessToken, recordFingerprint]);

  const loadPackets = useCallback(async () => {
    setState((current) => ({ ...current, loading: true, error: null }));
    try {
      const token = await getAccessToken();
      const [packetsResult, templatesResult] = await Promise.all([
        evidenceApi.getPackets(caseId, { token }),
        evidenceApi.getPacketTemplates({}, { token }),
      ]);
      recordFingerprint(packetsResult, 'Packets');
      const packets = packetsResult.data?.packets || [];
      const templates = templatesResult.data?.templates || [];
      let packet = null;
      let fingerprint = packetsResult.requestFingerprintId;
      if (packetId) {
        const packetResult = await evidenceApi.getPacket(caseId, packetId, { token });
        recordFingerprint(packetResult, 'Packet detail');
        packet = packetResult.data?.packet || null;
        fingerprint = packetResult.requestFingerprintId;
      }
      setState((current) => ({
        ...current,
        loading: false,
        templatesLoading: false,
        error: null,
        packets,
        templates,
        packet,
        fingerprint,
      }));
    } catch (error) {
      setState((current) => ({ ...current, loading: false, templatesLoading: false, error }));
    }
  }, [caseId, packetId, getAccessToken, recordFingerprint]);

  useEffect(() => {
    loadPackets();
  }, [loadPackets]);

  const selectedPacket = state.packet;
  const selectedPacketId = selectedPacket?.packet_id;
  const coverage = useMemo(() => coverageFromPacket(selectedPacket), [selectedPacket]);
  const groupedRequirements = useMemo(
    () => groupRequirements(selectedPacket?.requirements || []),
    [selectedPacket?.requirements],
  );
  const packetSectionKeys = useMemo(
    () => groupedRequirements.map(({ group }) => group).filter(Boolean),
    [groupedRequirements],
  );
  const activeGoogleConnection = useMemo(() => {
    const google = documentPicker.connectors.find((provider) => provider.provider === 'google_drive');
    return google?.connections?.find((connection) => (
      connection.status === 'active' &&
      (connection.can_browse || connection.owned_by_current_user)
    )) || null;
  }, [documentPicker.connectors]);

  useEffect(() => {
    setRequirementDraftStatuses({});
  }, [selectedPacketId]);

  const handleRequirementStatusDraftChange = useCallback((requirementId, nextStatus) => {
    if (!requirementId) {
      return;
    }
    setRequirementDraftStatuses((current) => ({
      ...current,
      [requirementId]: nextStatus,
    }));
  }, []);

  useEffect(() => {
    if (!selectedPacketId || !packetSectionKeys.length) {
      setActiveSection(null);
      return undefined;
    }
    setActiveSection((current) => (current && packetSectionKeys.includes(current) ? current : packetSectionKeys[0]));
    if (typeof window === 'undefined' || !('IntersectionObserver' in window)) {
      return undefined;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((first, second) => first.boundingClientRect.top - second.boundingClientRect.top);
        const nextSection = visible[0]?.target?.dataset?.packetSection;
        if (nextSection) {
          setActiveSection(nextSection);
        }
      },
      { rootMargin: '-20% 0px -65% 0px', threshold: [0, 0.1, 0.4] },
    );
    packetSectionKeys.forEach((group) => {
      const element = document.getElementById(packetSectionAnchorId(group));
      if (element) {
        observer.observe(element);
      }
    });
    return () => observer.disconnect();
  }, [packetSectionKeys, selectedPacketId]);

  function startPacketWorkflow() {
    setShowCreateFlow(true);
  }

  function closePacketWorkflow() {
    if (!state.creating) {
      setShowCreateFlow(false);
    }
  }

  async function createPacket(template) {
    if (!canContribute) {
      return;
    }
    setState((current) => ({ ...current, creating: template.template_id, error: null, notice: null }));
    try {
      const token = await getAccessToken();
      const result = await evidenceApi.createPacket(
        caseId,
        {
          template_id: template.template_id,
          template_version: template.version,
          name: template.name,
          purpose: 'Organize documents and notes for financial disclosure review.',
          jurisdiction_context: template.jurisdiction || {},
        },
        { token },
      );
      recordFingerprint(result, 'Create packet');
      const packet = result.data?.packet;
      setState((current) => ({
        ...current,
        creating: null,
        notice: result.data?.message || 'Packet checklist created.',
        fingerprint: result.requestFingerprintId,
      }));
      setShowCreateFlow(false);
      if (packet?.packet_id) {
        navigate(evidenceCasePath(activeCase, `/packets/${packet.packet_id}`));
      } else {
        await loadPackets();
      }
    } catch (error) {
      setState((current) => ({ ...current, creating: null, error }));
    }
  }

  async function saveRequirement(nextPacketId, requirementId, payload) {
    if (!canContribute) {
      return;
    }
    setState((current) => ({ ...current, savingRequirement: requirementId, error: null, notice: null }));
    try {
      const token = await getAccessToken();
      const result = await evidenceApi.updatePacketRequirement(caseId, nextPacketId, requirementId, payload, { token });
      recordFingerprint(result, 'Update packet item');
      setRequirementDraftStatuses((current) => {
        if (!Object.prototype.hasOwnProperty.call(current, requirementId)) {
          return current;
        }
        const next = { ...current };
        delete next[requirementId];
        return next;
      });
      setState((current) => ({
        ...current,
        savingRequirement: null,
        packet: result.data?.packet || current.packet,
        notice: result.data?.message || 'Packet checklist item updated.',
        fingerprint: result.requestFingerprintId,
      }));
    } catch (error) {
      setState((current) => ({ ...current, savingRequirement: null, error }));
    }
  }

  async function loadPickerDocuments(nextSearch = documentPicker.search) {
    setDocumentPicker((current) => ({ ...current, loading: true }));
    try {
      const token = await getAccessToken();
      const result = await evidenceApi.getDocuments(
        caseId,
        {
          limit: 50,
          offset: 0,
          q: nextSearch || undefined,
          sort_by: 'updated_at',
          sort_dir: 'desc',
        },
        { token },
      );
      recordFingerprint(result, 'Packet document picker');
      setDocumentPicker((current) => ({
        ...current,
        loading: false,
        documents: result.data?.documents || [],
      }));
    } catch (error) {
      setDocumentPicker((current) => ({ ...current, loading: false }));
      setState((current) => ({ ...current, error }));
    }
  }

  function openDocumentPicker(requirement, options = {}) {
    const files = Array.isArray(options.files) ? options.files : [];
    setDocumentPicker({
      open: true,
      requirement,
      mode: options.mode || 'existing',
      loading: false,
      linking: false,
      search: '',
      documents: [],
      selectedFileIds: [],
      folderId: options.folderId || '',
      localUploading: false,
      localUploadItems: files.length ? localUploadItemsFromFiles(files) : [],
      localUploadError: null,
      localUploadNotice: files.length ? 'Files selected. Only real files are uploaded and linked to this packet item.' : null,
      connectorsLoading: false,
      connectorAction: null,
      connectorError: null,
      connectors: [],
      driveSearch: '',
      driveLoading: false,
      driveAction: null,
      driveItems: [],
      drivePath: [{ id: 'root', name: 'My Drive' }],
      driveSelectedIds: [],
      driveImportFailures: [],
    });
  }

  function dropFilesOnPacketFolder(requirement, folderId, files) {
    if (!files?.length) {
      return;
    }
    openDocumentPicker(requirement, { folderId, mode: 'local_upload', files });
  }

  function closePacketPreview() {
    setPreview((current) => {
      if (current.previewUrl) {
        URL.revokeObjectURL(current.previewUrl);
      }
      return {
        open: false,
        loading: false,
        error: null,
        document: null,
        previewUrl: null,
        previewContentType: null,
      };
    });
  }

  function closePacketArtifactPreview() {
    setArtifactPreview({ open: false, artifact: null, selectedCitation: null });
  }

  function previewPacketArtifact(artifact) {
    setArtifactPreview({
      open: true,
      artifact,
      selectedCitation: null,
    });
  }

  function openPacketArtifactCitation(citation) {
    const target = packetCitationOpenTarget(citation);
    if (target?.type === 'document' && target.documentId) {
      previewPacketDocument(
        {
          file_id: target.documentId,
          original_filename: packetCitationLabel(citation),
          source_label: packetCitationLabel(citation),
        },
        { file_id: target.documentId },
      );
      return;
    }
    setArtifactPreview((current) => ({
      ...current,
      selectedCitation: citation,
    }));
  }

  async function exportPacketArtifact(requirementOrArtifact, maybeArtifact = null) {
    const requirement = maybeArtifact ? requirementOrArtifact : null;
    const artifact = maybeArtifact || requirementOrArtifact;
    const artifactId = artifactRecordId(artifact);
    const requirementId = requirement?.requirement_id || artifact?.requirement_id || artifact?.packet_requirement_id || '';
    if (!artifactId || !requirementId || !packetId) {
      setState((current) => ({
        ...current,
        error: new Error('This generated artifact does not include enough packet metadata to export yet.'),
      }));
      return;
    }
    const confirmed = window.confirm('This downloads a generated answer artifact with source-reference metadata. It is not source evidence and will not be propagated. Continue?');
    if (!confirmed) {
      return;
    }
    setExportingArtifactId(artifactId);
    setState((current) => ({ ...current, error: null, notice: null }));
    try {
      const token = await getAccessToken();
      const result = await evidenceApi.exportPacketQueryAnswerArtifact(
        caseId,
        packetId,
        requirementId,
        artifactId,
        { acknowledge_sensitive_export: true },
        { token },
      );
      const blobUrl = window.URL.createObjectURL(result.blob);
      const anchor = document.createElement('a');
      anchor.href = blobUrl;
      anchor.download = downloadFileName(result.fileName, 'packet-answer-artifact.zip');
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.URL.revokeObjectURL(blobUrl);
      recordFingerprint(result, 'Packet query answer artifact export');
      setState((current) => ({
        ...current,
        notice: 'Generated answer artifact downloaded as a ZIP. Keep it as packet review material, not source evidence.',
      }));
    } catch (error) {
      setState((current) => ({ ...current, error }));
    } finally {
      setExportingArtifactId(null);
    }
  }

  async function exportSelectedPacket({ skipConfirmation = false } = {}) {
    if (!selectedPacket?.packet_id) {
      return;
    }
    if (packetExportRequestRef.current.controller) {
      return;
    }
    if (!skipConfirmation) {
      const confirmed = window.confirm(
        'This exports the packet as a ZIP for review. It may include sensitive financial, family, child, employment, tax, banking, debt, business, and private household information. Review the ZIP carefully before sharing, serving, or filing. Continue?',
      );
      if (!confirmed) {
        return;
      }
    }
    const requestId = packetExportRequestRef.current.requestId + 1;
    const controller = new AbortController();
    const requestedPacketId = selectedPacket.packet_id;
    packetExportRequestRef.current = {
      requestId,
      controller,
      packetId: requestedPacketId,
    };
    setPacketExport(preparingPacketExportState());
    setState((current) => ({ ...current, error: null, notice: null }));
    try {
      const token = await getAccessToken();
      const preflightResult = await evidenceApi.getPacketExportPreflight(
        caseId,
        selectedPacket.packet_id,
        { token, signal: controller.signal },
      );
      if (
        packetExportRequestRef.current.requestId !== requestId
        || packetExportRequestRef.current.packetId !== requestedPacketId
      ) {
        return;
      }
      recordFingerprint(preflightResult, 'Packet export preflight');
      const preflightAssessment = assessPacketExportPreflight(preflightResult.data);
      if (!preflightAssessment.canExport) {
        setPacketExport(preflightAssessment);
        return;
      }
      setPacketExport(preflightAssessment);
      const result = await evidenceApi.exportPacket(
        caseId,
        selectedPacket.packet_id,
        { acknowledge_sensitive_export: true },
        { token, signal: controller.signal },
      );
      if (
        packetExportRequestRef.current.requestId !== requestId
        || packetExportRequestRef.current.packetId !== requestedPacketId
      ) {
        return;
      }
      recordFingerprint(result, 'Packet export');
      const assessment = await assessPacketExportResult(result, preflightAssessment.summary);
      if (!assessment.canDownload) {
        setPacketExport(assessment);
        return;
      }
      setPacketExport({
        ...assessment,
        downloadUrl: window.URL.createObjectURL(result.blob),
        fileName: downloadFileName(result.fileName, `${selectedPacket.name || 'packet'}-export.zip`),
      });
    } catch (error) {
      if (
        controller.signal.aborted
        || packetExportRequestRef.current.requestId !== requestId
        || packetExportRequestRef.current.packetId !== requestedPacketId
      ) {
        return;
      }
      setPacketExport(packetExportStateFromError(error));
    } finally {
      if (packetExportRequestRef.current.requestId === requestId) {
        packetExportRequestRef.current = {
          requestId,
          controller: null,
          packetId: requestedPacketId,
        };
      }
    }
  }

  function downloadPreparedPacket() {
    if (!packetExport.downloadUrl) {
      return;
    }
    const anchor = document.createElement('a');
    anchor.href = packetExport.downloadUrl;
    anchor.download = packetExport.fileName || `${selectedPacket?.name || 'packet'}-export.zip`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
  }

  function reviewAffectedPacketExportItems() {
    const affectedName = (packetExport.issues || [])
      .map((issue) => String(issue?.display_name || '').trim())
      .find(Boolean);
    const query = affectedName ? `?q=${encodeURIComponent(affectedName)}` : '';
    navigate(evidenceCasePath(caseId, `/documents${query}`));
  }

  async function previewPacketDocument(document, link = null) {
    const fileId = documentFileId(document) || link?.file_id || '';
    const startingDocument = {
      ...(document || {}),
      file_id: fileId || document?.file_id,
      original_filename: documentDisplayName(document || link?.document || {}),
    };
    setPreview((current) => {
      if (current.previewUrl) {
        URL.revokeObjectURL(current.previewUrl);
      }
      return {
        open: true,
        loading: Boolean(fileId),
        error: fileId ? null : new Error('This packet link does not include a document id to preview yet.'),
        document: startingDocument,
        previewUrl: null,
        previewContentType: startingDocument.media_type || null,
      };
    });
    if (!fileId) {
      return;
    }
    try {
      const token = await getAccessToken();
      const detailResult = await evidenceApi.getDocument(caseId, fileId, { token });
      recordFingerprint(detailResult, 'Packet document detail preview');
      const detailDocument = detailResult.data?.document || detailResult.data || startingDocument;
      let nextPreviewUrl = null;
      let nextContentType = detailDocument?.media_type || startingDocument.media_type || null;
      let previewError = null;
      try {
        const previewResult = await evidenceApi.previewDocument(caseId, fileId, { token });
        recordFingerprint(previewResult, 'Packet document raw preview');
        nextPreviewUrl = URL.createObjectURL(previewResult.blob);
        nextContentType = previewResult.contentType || nextContentType;
      } catch (error) {
        previewError = error;
      }
      setPreview((current) => {
        if (!current.open) {
          if (nextPreviewUrl) URL.revokeObjectURL(nextPreviewUrl);
          return current;
        }
        if (current.previewUrl) {
          URL.revokeObjectURL(current.previewUrl);
        }
        return {
          open: true,
          loading: false,
          error: previewError,
          document: detailDocument,
          previewUrl: nextPreviewUrl,
          previewContentType: nextContentType,
        };
      });
    } catch (error) {
      setPreview((current) => ({
        ...current,
        loading: false,
        error,
      }));
    }
  }

  async function movePacketDocumentLink(requirement, linkPayload, targetFolderId) {
    const linkId = linkPayload?.linkId || linkRecordId(linkPayload);
    if (!canContribute || !selectedPacket?.packet_id || !requirement?.requirement_id || !linkId) {
      return;
    }
    const nextFolderId = targetFolderId || '';
    if ((linkPayload.fromFolderId || '') === nextFolderId) {
      setState((current) => ({
        ...current,
        notice: 'This document is already in that packet folder.',
      }));
      return;
    }
    setMovingLink(linkId);
    try {
      const token = await getAccessToken();
      const result = await evidenceApi.updatePacketRequirementDocumentLink(
        caseId,
        selectedPacket.packet_id,
        requirement.requirement_id,
        linkId,
        { folder_id: nextFolderId || null },
        { token },
      );
      recordFingerprint(result, 'Move packet document link');
      setState((current) => ({
        ...current,
        packet: result.data?.packet || current.packet,
        notice: result.data?.message || `${linkPayload.documentName || 'Document'} moved to the selected packet folder. The case document was not deleted or duplicated.`,
        fingerprint: result.requestFingerprintId,
      }));
    } catch (error) {
      const unavailable = error?.status === 404 || error?.status === 405;
      setState((current) => ({
        ...current,
        error: unavailable
          ? new Error('Moving linked documents between packet folders is not available from the API yet. The document stayed in its current packet folder.')
          : error,
      }));
    } finally {
      setMovingLink(null);
    }
  }

  async function movePacketFolder(requirement, folderPayload, targetFolderId) {
    const folderId = folderPayload?.folderId || '';
    const nextParentFolderId = targetFolderId || null;
    if (!canContribute || !selectedPacket?.packet_id || !requirement?.requirement_id || !folderId) {
      return;
    }
    if ((folderPayload.fromParentFolderId || '') === (targetFolderId || '')) {
      return;
    }
    setFolderAction(`move:${folderId}`);
    setState((current) => ({ ...current, error: null, notice: null }));
    try {
      const token = await getAccessToken();
      const result = await evidenceApi.updatePacketRequirementFolder(
        caseId,
        selectedPacket.packet_id,
        requirement.requirement_id,
        folderId,
        { parent_folder_id: nextParentFolderId },
        { token },
      );
      recordFingerprint(result, 'Move packet folder');
      setState((current) => ({
        ...current,
        packet: result.data?.packet || current.packet,
        notice: `${folderPayload.folderLabel || 'Packet folder'} moved. Linked documents stayed in this packet and in Documents.`,
        fingerprint: result.requestFingerprintId,
      }));
    } catch (error) {
      setState((current) => ({ ...current, error }));
    } finally {
      setFolderAction(null);
    }
  }

  async function startProcessingAfterPacketDocuments(token) {
    if (!canContribute) {
      return null;
    }
    try {
      const result = await evidenceApi.requestDocumentProcessing(
        caseId,
        {
          scope: 'copied_not_extracted',
          requested_action: 'text_extraction_and_search_indexing',
          reason: 'Automatically start processing after packet documents were added',
          max_documents: 250,
        },
        { token },
      );
      recordFingerprint(result, 'Packet document processing');
      return result.data || {};
    } catch (error) {
      const detail = error?.data || error?.detail;
      const noProcessingNeeded = error?.status === 409 && (
        String(detail?.error || '').toLowerCase().includes('no copied documents') ||
        String(detail?.user_status || '').toLowerCase().includes('no self-service processing')
      );
      if (noProcessingNeeded) {
        return null;
      }
      setState((current) => ({ ...current, error }));
      return null;
    }
  }

  function closeDocumentPicker() {
    if (!documentPicker.linking && !documentPicker.localUploading && !documentPicker.driveAction) {
      setDocumentPicker((current) => ({ ...current, open: false, requirement: null, selectedFileIds: [], folderId: '' }));
    }
  }

  function updatePickerSearch(search) {
    setDocumentPicker((current) => ({ ...current, search }));
  }

  async function loadPacketConnectors() {
    setDocumentPicker((current) => ({ ...current, connectorsLoading: true, connectorError: null }));
    try {
      const token = await getAccessToken();
      const result = await evidenceApi.getSourceConnectors(caseId, { token });
      recordFingerprint(result, 'Packet source connectors');
      setDocumentPicker((current) => ({
        ...current,
        connectorsLoading: false,
        connectors: result.data?.providers || [],
      }));
    } catch (error) {
      setDocumentPicker((current) => ({ ...current, connectorsLoading: false, connectorError: error }));
    }
  }

  async function connectGoogleDrive() {
    setDocumentPicker((current) => ({ ...current, connectorAction: 'google_drive', connectorError: null }));
    try {
      const token = await getAccessToken();
      const result = await evidenceApi.authorizeGoogleDrive(caseId, { display_name: 'Google Drive' }, { token });
      recordFingerprint(result, 'Authorize Google Drive from packet');
      window.location.assign(result.data.auth_url);
    } catch (error) {
      setDocumentPicker((current) => ({ ...current, connectorAction: null, connectorError: error }));
    }
  }

  async function browseDriveFolder(folderId = 'root', folderName = 'My Drive', nextPath = null) {
    if (!activeGoogleConnection?.source_connection_id) {
      await loadPacketConnectors();
      return;
    }
    setDocumentPicker((current) => ({ ...current, driveLoading: true, driveAction: null, connectorError: null }));
    try {
      const token = await getAccessToken();
      const result = await evidenceApi.browseGoogleDrive(
        caseId,
        activeGoogleConnection.source_connection_id,
        { folder_id: folderId, page_size: 100 },
        { token },
      );
      recordFingerprint(result, 'Packet Google Drive browse');
      setDocumentPicker((current) => ({
        ...current,
        driveLoading: false,
        driveItems: result.data?.files || [],
        drivePath: nextPath || [{ id: folderId, name: folderName || 'My Drive' }],
        driveSelectedIds: [],
      }));
    } catch (error) {
      setDocumentPicker((current) => ({ ...current, driveLoading: false, connectorError: error }));
    }
  }

  async function searchDriveFiles() {
    if (!activeGoogleConnection?.source_connection_id) {
      await loadPacketConnectors();
      return;
    }
    const query = documentPicker.driveSearch.trim();
    if (!query) {
      await browseDriveFolder('root', 'My Drive', [{ id: 'root', name: 'My Drive' }]);
      return;
    }
    setDocumentPicker((current) => ({ ...current, driveLoading: true, connectorError: null }));
    try {
      const token = await getAccessToken();
      const result = await evidenceApi.searchGoogleDrive(
        caseId,
        activeGoogleConnection.source_connection_id,
        { q: query, page_size: 50 },
        { token },
      );
      recordFingerprint(result, 'Packet Google Drive search');
      setDocumentPicker((current) => ({
        ...current,
        driveLoading: false,
        driveItems: result.data?.files || [],
        drivePath: [{ id: 'root', name: 'My Drive' }, { id: `search:${query}`, name: `Search: ${query}`, search: true }],
        driveSelectedIds: [],
      }));
    } catch (error) {
      setDocumentPicker((current) => ({ ...current, driveLoading: false, connectorError: error }));
    }
  }

  function setPickerMode(mode) {
    setDocumentPicker((current) => ({ ...current, mode }));
    if (mode === 'google_drive') {
      window.setTimeout(() => {
        loadPacketConnectors();
      }, 0);
    }
  }

  function togglePickerDocument(fileId) {
    if (!fileId) {
      return;
    }
    setDocumentPicker((current) => {
      const selected = current.selectedFileIds.includes(fileId)
        ? current.selectedFileIds.filter((item) => item !== fileId)
        : [...current.selectedFileIds, fileId];
      return { ...current, selectedFileIds: selected };
    });
  }

  async function createRequirementFolder(requirement, payload) {
    if (!canContribute || !selectedPacket?.packet_id || !requirement?.requirement_id) {
      return false;
    }
    setFolderAction(`create:${requirement.requirement_id}`);
    try {
      const token = await getAccessToken();
      const result = await evidenceApi.createPacketRequirementFolder(
        caseId,
        selectedPacket.packet_id,
        requirement.requirement_id,
        payload,
        { token },
      );
      recordFingerprint(result, 'Create packet folder');
      setState((current) => ({
        ...current,
        packet: result.data?.packet || current.packet,
        notice: result.data?.message || `Folder "${result.data?.folder?.label || payload.label}" added to this packet item.`,
        fingerprint: result.requestFingerprintId,
      }));
      return result.data?.folder || true;
    } catch (error) {
      setState((current) => ({ ...current, error }));
      return false;
    } finally {
      setFolderAction(null);
    }
  }

  async function updateRequirementFolder(requirement, folder, payload) {
    const folderId = packetFolderId(folder);
    if (!canContribute || !selectedPacket?.packet_id || !requirement?.requirement_id || !folderId) {
      return false;
    }
    setFolderAction(`update:${folderId}`);
    try {
      const token = await getAccessToken();
      const result = await evidenceApi.updatePacketRequirementFolder(
        caseId,
        selectedPacket.packet_id,
        requirement.requirement_id,
        folderId,
        payload,
        { token },
      );
      recordFingerprint(result, 'Update packet folder');
      setState((current) => ({
        ...current,
        packet: result.data?.packet || current.packet,
        notice: result.data?.message || 'Packet folder updated.',
        fingerprint: result.requestFingerprintId,
      }));
      return result.data?.folder || true;
    } catch (error) {
      setState((current) => ({ ...current, error }));
      return false;
    } finally {
      setFolderAction(null);
    }
  }

  async function deleteRequirementFolder(requirement, folder, folderLinks = []) {
    const folderId = packetFolderId(folder);
    if (!canContribute || !selectedPacket?.packet_id || !requirement?.requirement_id || !folderId) {
      return;
    }
    const linkedItems = Array.isArray(folderLinks) ? folderLinks.filter((link) => linkRecordId(link)) : [];
    if (linkedItems.length) {
      const confirmed = typeof window.confirm === 'function'
        ? window.confirm(`Remove "${folder.label || 'this folder'}"? The ${linkedItems.length} linked document(s) will stay in this packet item and in Documents. Only the folder grouping will be removed.`)
        : true;
      if (!confirmed) {
        return;
      }
    }
    setFolderAction(`delete:${folderId}`);
    try {
      const token = await getAccessToken();
      let latestMoveResult = null;
      for (const link of linkedItems) {
        latestMoveResult = await evidenceApi.updatePacketRequirementDocumentLink(
          caseId,
          selectedPacket.packet_id,
          requirement.requirement_id,
          linkRecordId(link),
          { folder_id: null },
          { token },
        );
      }
      const result = await evidenceApi.deletePacketRequirementFolder(
        caseId,
        selectedPacket.packet_id,
        requirement.requirement_id,
        folderId,
        { token },
      );
      recordFingerprint(result, 'Delete packet folder');
      setState((current) => ({
        ...current,
        packet: result.data?.packet || latestMoveResult?.data?.packet || current.packet,
        notice: linkedItems.length
          ? `${folder.label || 'Packet folder'} removed. The ${linkedItems.length} document link(s) stayed on this checklist item; case documents were not deleted.`
          : result.data?.message || 'Packet folder deleted. Case documents were not deleted.',
        fingerprint: result.requestFingerprintId,
      }));
    } catch (error) {
      setState((current) => ({ ...current, error }));
    } finally {
      setFolderAction(null);
    }
  }

  async function linkSelectedDocuments() {
    const requirement = documentPicker.requirement;
    if (!requirement || !documentPicker.selectedFileIds.length) {
      return;
    }
    setDocumentPicker((current) => ({ ...current, linking: true }));
    try {
      const token = await getAccessToken();
      const result = await evidenceApi.linkPacketRequirementDocuments(
        caseId,
        selectedPacket.packet_id,
        requirement.requirement_id,
        {
          file_ids: documentPicker.selectedFileIds,
          ...(documentPicker.folderId ? { folder_id: documentPicker.folderId } : {}),
        },
        { token },
      );
      recordFingerprint(result, 'Link packet documents');
      setState((current) => ({
        ...current,
        packet: result.data?.packet || current.packet,
        notice: result.data?.message || 'Selected documents linked to this checklist item.',
        fingerprint: result.requestFingerprintId,
      }));
      setDocumentPicker((current) => ({ ...current, open: false, requirement: null, linking: false, selectedFileIds: [], folderId: '' }));
    } catch (error) {
      setDocumentPicker((current) => ({ ...current, linking: false }));
      setState((current) => ({ ...current, error }));
    }
  }

  function updateLocalUploadItem(id, patch) {
    setDocumentPicker((current) => ({
      ...current,
      localUploadItems: current.localUploadItems.map((item) => (item.id === id ? { ...item, ...patch } : item)),
    }));
  }

  function setLocalFiles(files, options = {}) {
    setDocumentPicker((current) => ({
      ...current,
      localUploadItems: localUploadItemsFromFiles(files),
      localUploadError: options.error || null,
      localUploadNotice: options.notice || null,
    }));
  }

  async function uploadLocalFiles() {
    const requirement = documentPicker.requirement;
    const items = documentPicker.localUploadItems;
    if (!requirement || !items.length || !selectedPacket?.packet_id) {
      return;
    }
    setDocumentPicker((current) => ({ ...current, localUploading: true }));
    const uploadedItems = [];
    let reusedExistingCount = 0;
    try {
      const token = await getAccessToken();
      let workingPacket = selectedPacket;
      const selectedFolderId = documentPicker.folderId || '';

      const workingRequirement = () => (
        (workingPacket?.requirements || []).find((item) => item.requirement_id === requirement.requirement_id) || requirement
      );
      const folderRows = () => (
        Array.isArray(workingRequirement()?.user_folders) ? workingRequirement().user_folders : []
      );
      const folderById = (folderId) => folderRows().find((folder) => packetFolderId(folder) === folderId) || null;
      const childFolderByLabel = (parentFolderId, label) => folderRows().find((folder) => (
        folderLabelKey(folder.label) === folderLabelKey(label) &&
        (packetFolderParentId(folder) || '') === (parentFolderId || '')
      )) || null;
      const ensurePacketFolderPath = async (relativePath, fileName) => {
        let currentParentId = selectedFolderId;
        const parentFolder = currentParentId ? folderById(currentParentId) : null;
        const pathSegments = uploadFolderSegmentsForTarget(relativePath, fileName, parentFolder?.label || '');
        if (!pathSegments.length) {
          return currentParentId;
        }
        for (const segment of pathSegments) {
          const existingFolder = childFolderByLabel(currentParentId, segment);
          if (existingFolder) {
            currentParentId = packetFolderId(existingFolder);
            continue;
          }
          const parent = currentParentId ? folderById(currentParentId) : null;
          const result = await evidenceApi.createPacketRequirementFolder(
            caseId,
            selectedPacket.packet_id,
            requirement.requirement_id,
            {
              label: segment,
              parent_folder_id: currentParentId || undefined,
              parent_folder_label: parent?.label || undefined,
            },
            { token },
          );
          recordFingerprint(result, `Create packet upload folder: ${segment}`);
          workingPacket = result.data?.packet || workingPacket;
          const createdFolder = result.data?.folder || childFolderByLabel(currentParentId, segment);
          currentParentId = packetFolderId(createdFolder) || currentParentId;
        }
        return currentParentId;
      };

      for (const item of items) {
        const selectedFile = item.file;
        const relativePath = normalizeBrowserRelativePath(item.relativePath || selectedFile.webkitRelativePath, selectedFile.name);
        updateLocalUploadItem(item.id, { status: 'hashing', progress: 8, message: 'Creating file fingerprint.' });
        const contentHash = await sha256File(selectedFile);

        updateLocalUploadItem(item.id, { status: 'preparing', progress: 18, message: 'Preparing secure workspace upload.' });
        const presignResult = await evidenceApi.presignDocumentUpload(
          caseId,
          {
            file_name: selectedFile.name,
            content_type: selectedFile.type || 'application/octet-stream',
            content_length: selectedFile.size,
            content_hash: contentHash || undefined,
            content_hash_algorithm: contentHash ? 'sha256' : undefined,
            relative_path: relativePath && relativePath !== selectedFile.name ? relativePath : undefined,
            webkitRelativePath: relativePath && relativePath !== selectedFile.name ? relativePath : undefined,
            source_of_truth_mode: 'web_upload',
            source_provider: 'web_upload',
          },
          { token },
        );
        recordFingerprint(presignResult, `Packet presign upload: ${selectedFile.name}`);

        if (presignResult.data?.already_uploaded || presignResult.data?.duplicate) {
          const existingFileId = presignResult.data?.upload?.upload_id
            || presignResult.data?.next_action?.upload_id
            || presignResult.data?.document?.file_id
            || presignResult.data?.file_id;
          if (existingFileId) {
            uploadedItems.push({ fileId: existingFileId, relativePath, fileName: selectedFile.name });
            reusedExistingCount += 1;
          }
          updateLocalUploadItem(item.id, {
            status: 'already_uploaded',
            progress: 75,
            message: presignResult.data?.display_message || 'This file is already in Documents. Linking the existing copy to this packet item.',
          });
          continue;
        }

        const presign = presignResult.data?.presign;
        updateLocalUploadItem(item.id, { status: 'uploading', progress: 30, message: 'Uploading secure workspace copy.' });
        await uploadWithProgress(presign.upload_url, {
          method: presign.method || 'PUT',
          headers: presign.headers || { 'Content-Type': selectedFile.type || 'application/octet-stream' },
          file: selectedFile,
          onProgress: (percent) => updateLocalUploadItem(item.id, {
            progress: 30 + Math.round(Math.min(100, percent) * 0.35),
            message: 'Uploading secure workspace copy.',
          }),
        });

        updateLocalUploadItem(item.id, { status: 'registering', progress: 75, message: 'Registering file and starting processing.' });
        const registerResult = await evidenceApi.registerDocumentUpload(
          caseId,
          { upload_id: presignResult.data.upload.upload_id },
          { token },
        );
        recordFingerprint(registerResult, `Packet register upload: ${selectedFile.name}`);
        const uploadId = registerResult.data?.upload?.upload_id || presignResult.data?.upload?.upload_id;
        if (uploadId) {
          uploadedItems.push({ fileId: uploadId, relativePath, fileName: selectedFile.name });
        }
        updateLocalUploadItem(item.id, {
          status: 'registered',
          progress: 85,
          message: registerResult.data?.display_message || 'Secure copy registered. Linking to this packet item; processing continues in Documents.',
        });
      }

      if (uploadedItems.length) {
        const newUploadCount = uploadedItems.length - reusedExistingCount;
        const groupedUploads = new Map();
        for (const uploadedItem of uploadedItems) {
          const targetFolderId = await ensurePacketFolderPath(uploadedItem.relativePath, uploadedItem.fileName);
          const key = targetFolderId || '';
          if (!groupedUploads.has(key)) {
            groupedUploads.set(key, []);
          }
          groupedUploads.get(key).push(uploadedItem.fileId);
        }

        let latestLinkResult = null;
        for (const [targetFolderId, fileIds] of groupedUploads.entries()) {
          latestLinkResult = await evidenceApi.linkPacketRequirementDocuments(
            caseId,
            selectedPacket.packet_id,
            requirement.requirement_id,
            {
              file_ids: fileIds,
              ...(targetFolderId ? { folder_id: targetFolderId } : {}),
            },
            { token },
          );
          recordFingerprint(latestLinkResult, targetFolderId ? 'Link packet uploads to nested folder' : 'Link packet uploads');
          workingPacket = latestLinkResult.data?.packet || workingPacket;
        }
        const processingResult = newUploadCount > 0
          ? await startProcessingAfterPacketDocuments(token)
          : null;
        setState((current) => ({
          ...current,
          packet: workingPacket || latestLinkResult?.data?.packet || current.packet,
          notice: [
            reusedExistingCount
              ? `${reusedExistingCount} file(s) were already in Documents, so Evidence AI linked the existing workspace copy.`
              : 'Uploaded files were added to Documents and linked to this packet item.',
            groupedUploads.size > 1 || Array.from(groupedUploads.keys()).some(Boolean)
              ? 'Folder upload structure was preserved inside this packet item.'
              : null,
            newUploadCount > 0
              ? (processingResult?.job?.job_id || processingResult?.existing_job?.job_id
                ? 'New uploads started processing automatically.'
                : 'New uploads may continue processing in the background.')
              : null,
          ].filter(Boolean).join(' '),
          fingerprint: latestLinkResult?.requestFingerprintId,
        }));
        setDocumentPicker((current) => ({
          ...current,
          open: false,
          requirement: null,
          localUploading: false,
          localUploadItems: [],
          selectedFileIds: [],
          folderId: '',
        }));
      } else {
        setDocumentPicker((current) => ({ ...current, localUploading: false }));
      }
    } catch (error) {
      setDocumentPicker((current) => ({
        ...current,
        localUploading: false,
        localUploadItems: current.localUploadItems.map((item) => (
          ['ready', 'hashing', 'preparing', 'uploading', 'registering', 'registered'].includes(item.status)
            ? {
              ...item,
              status: 'failed',
              message: friendlyError(error),
            }
            : item
        )),
      }));
      setState((current) => ({ ...current, error }));
    }
  }

  function toggleDriveItem(driveItem) {
    if (!driveItem?.id || driveItem.mimeType === GOOGLE_FOLDER_MIME_TYPE) {
      return;
    }
    setDocumentPicker((current) => {
      const selected = current.driveSelectedIds.includes(driveItem.id)
        ? current.driveSelectedIds.filter((item) => item !== driveItem.id)
        : [...current.driveSelectedIds, driveItem.id];
      return { ...current, driveSelectedIds: selected };
    });
  }

  function toggleAllVisibleDriveFiles() {
    setDocumentPicker((current) => {
      const visibleFileIds = current.driveItems
        .filter((item) => item.mimeType !== GOOGLE_FOLDER_MIME_TYPE)
        .map((item) => item.id)
        .filter(Boolean);
      if (!visibleFileIds.length) {
        return current;
      }
      const visibleSet = new Set(visibleFileIds);
      const selectedSet = new Set(current.driveSelectedIds);
      const allSelected = visibleFileIds.every((fileId) => selectedSet.has(fileId));
      if (allSelected) {
        return {
          ...current,
          driveSelectedIds: current.driveSelectedIds.filter((fileId) => !visibleSet.has(fileId)),
        };
      }
      return {
        ...current,
        driveSelectedIds: Array.from(new Set([...current.driveSelectedIds, ...visibleFileIds])),
      };
    });
  }

  function previewDriveItem(item) {
    const previewUrl = item?.webViewLink || item?.webContentLink || item?.url;
    if (previewUrl) {
      window.open(previewUrl, '_blank', 'noopener,noreferrer');
      return;
    }
    setState((current) => ({
      ...current,
      notice: 'Preview is available after this Drive file is imported into Documents.',
    }));
  }

  async function importSelectedDriveItems() {
    const requirement = documentPicker.requirement;
    if (!requirement || !selectedPacket?.packet_id || !activeGoogleConnection?.source_connection_id) {
      return;
    }
    const selectedItems = documentPicker.driveItems.filter((item) => documentPicker.driveSelectedIds.includes(item.id));
    if (!selectedItems.length) {
      return;
    }
    setDocumentPicker((current) => ({ ...current, driveAction: 'import', connectorError: null, driveImportFailures: [] }));
    const importedFileIds = [];
    const importFailures = [];
    let alreadyInDocumentsCount = 0;
    let token;
    try {
      token = await getAccessToken();
    } catch (error) {
      setDocumentPicker((current) => ({ ...current, driveAction: null, connectorError: error }));
      return;
    }
    for (const item of selectedItems) {
      try {
        setDocumentPicker((current) => ({ ...current, driveAction: `import:${item.id}` }));
        const result = await evidenceApi.importGoogleDriveFile(
          caseId,
          activeGoogleConnection.source_connection_id,
          { drive_file_id: item.id, add_to_watch: true, register: true },
          { token },
        );
        recordFingerprint(result, 'Import packet Google Drive file');
        const uploadId = result.data?.upload?.upload_id;
        if (uploadId) {
          importedFileIds.push(uploadId);
          if (result.data?.already_uploaded || result.data?.duplicate) {
            alreadyInDocumentsCount += 1;
          }
        } else {
          importFailures.push({
            id: item.id,
            name: item.name || item.id,
            message: 'The file imported, but the response did not include a document id to link to this packet item.',
          });
        }
      } catch (error) {
        importFailures.push({
          id: item.id,
          name: item.name || item.id,
          message: googleDriveImportErrorMessage(error),
        });
      }
    }
    try {
      if (importedFileIds.length) {
        const linkResult = await evidenceApi.linkPacketRequirementDocuments(
          caseId,
          selectedPacket.packet_id,
          requirement.requirement_id,
          {
            file_ids: importedFileIds,
            ...(documentPicker.folderId ? { folder_id: documentPicker.folderId } : {}),
          },
          { token },
        );
        recordFingerprint(linkResult, 'Link packet Drive imports');
        const processingResult = await startProcessingAfterPacketDocuments(token);
        setState((current) => ({
          ...current,
          packet: linkResult.data?.packet || current.packet,
          notice: [
            `${importedFileIds.length} Google Drive file(s) were linked to this packet item.`,
            alreadyInDocumentsCount
              ? `${alreadyInDocumentsCount} file(s) were already in Documents, so Evidence AI linked the existing workspace copy instead of adding a duplicate.`
              : 'New Drive imports were added to Documents first.',
            importFailures.length
              ? `${importFailures.length} file(s) still need attention.`
              : processingResult?.job?.job_id || processingResult?.existing_job?.job_id
                ? 'Processing started automatically.'
                : 'Processing may continue in the background.',
          ].join(' '),
          fingerprint: linkResult.requestFingerprintId,
        }));
        setDocumentPicker((current) => ({
          ...current,
          driveAction: null,
          driveSelectedIds: importFailures.length ? importFailures.map((failure) => failure.id).filter(Boolean) : [],
          driveImportFailures: importFailures,
          ...(importFailures.length ? {} : { open: false, requirement: null, folderId: '' }),
        }));
      } else {
        setDocumentPicker((current) => ({ ...current, driveAction: null, driveImportFailures: importFailures }));
      }
    } catch (error) {
      setDocumentPicker((current) => ({ ...current, driveAction: null, connectorError: error }));
    }
  }

  async function unlinkDocument(requirement, link) {
    const linkId = link?.packet_requirement_link_id;
    if (!requirement?.requirement_id || !linkId) {
      return;
    }
    setUnlinking(linkId);
    try {
      const token = await getAccessToken();
      const result = await evidenceApi.unlinkPacketRequirementDocument(
        caseId,
        selectedPacket.packet_id,
        requirement.requirement_id,
        linkId,
        { token },
      );
      recordFingerprint(result, 'Unlink packet document');
      setState((current) => ({
        ...current,
        packet: result.data?.packet || current.packet,
        notice: result.data?.message || 'Document removed from this packet item. It stayed in your case Documents library.',
        fingerprint: result.requestFingerprintId,
      }));
    } catch (error) {
      setState((current) => ({ ...current, error }));
    } finally {
      setUnlinking(null);
    }
  }

  if (selectedPacket) {
    return (
      <div>
        <PageHeader
          title={selectedPacket.name || 'Packet'}
          translateTitle={false}
          description="Track what you have, what still needs attention, and what may not apply."
          actions={(
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => exportSelectedPacket()}
                disabled={exportingPacket}
                aria-busy={exportingPacket}
                className="inline-flex min-h-11 items-center gap-2 rounded-md bg-[var(--lakai-primary)] px-3 py-2 text-sm font-semibold text-[var(--lakai-primary-text)] shadow-sm transition hover:bg-[var(--lakai-primary-strong)] disabled:cursor-not-allowed disabled:opacity-60"
                title="Export this packet as a ZIP for review"
              >
                {exportingPacket ? <Loader2 className="animate-spin motion-reduce:animate-none" size={16} aria-hidden="true" /> : <Download size={16} aria-hidden="true" />}
                {exportingPacket ? 'Preparing export' : 'Export packet'}
              </button>
              <Link
                to={evidenceCasePath(activeCase, '/packets')}
                className="inline-flex min-h-11 items-center gap-2 rounded-md border border-gray-300 bg-white px-3 py-2 text-sm font-semibold text-gray-800 hover:bg-gray-100 dark:border-gray-700 dark:bg-[#101820] dark:text-gray-100 dark:hover:bg-white/10"
              >
                <ArrowLeft size={16} aria-hidden="true" />
                Packets
              </Link>
              <button
                type="button"
                onClick={loadPackets}
                className="inline-flex min-h-11 items-center gap-2 rounded-md border border-gray-300 bg-white px-3 py-2 text-sm font-semibold text-gray-800 hover:bg-gray-100 dark:border-gray-700 dark:bg-[#101820] dark:text-gray-100 dark:hover:bg-white/10"
              >
                <RefreshCw size={16} aria-hidden="true" />
                Refresh
              </button>
            </div>
          )}
        />

        <PacketExportPanel
          state={packetExport}
          onDownload={downloadPreparedPacket}
          onRetry={() => exportSelectedPacket({ skipConfirmation: true })}
          onReviewAffected={reviewAffectedPacketExportItems}
          onDismiss={() => setPacketExport(emptyPacketExportState())}
        />

        {state.error ? <div className="mb-5"><ErrorPanel title="Packet request failed" error={{ message: friendlyError(state.error) }} onRetry={loadPackets} /></div> : null}
        {state.notice ? (
          <div
            role="status"
            aria-live="polite"
            className="mb-5 rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-sm font-medium text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-100"
          >
            {state.notice}
          </div>
        ) : null}

        <PacketDocumentPicker
          open={documentPicker.open}
          requirement={documentPicker.requirement}
          mode={documentPicker.mode}
          onModeChange={setPickerMode}
          documents={documentPicker.documents}
          loading={documentPicker.loading}
          selectedFileIds={documentPicker.selectedFileIds}
          search={documentPicker.search}
          onSearchChange={updatePickerSearch}
          onRefresh={() => loadPickerDocuments(documentPicker.search)}
          onToggle={togglePickerDocument}
          onPreviewDocument={previewPacketDocument}
          onClose={closeDocumentPicker}
          onLink={linkSelectedDocuments}
          linking={documentPicker.linking}
          canContribute={canContribute}
          selectedFolderId={documentPicker.folderId}
          onSelectedFolderChange={(folderId) => setDocumentPicker((current) => ({ ...current, folderId }))}
          localUploadItems={documentPicker.localUploadItems}
          localUploadError={documentPicker.localUploadError}
          localUploadNotice={documentPicker.localUploadNotice}
          localUploading={documentPicker.localUploading}
          onLocalFilesChange={setLocalFiles}
          onUploadLocalFiles={uploadLocalFiles}
          connectorsLoading={documentPicker.connectorsLoading}
          connectorError={documentPicker.connectorError}
          connectorAction={documentPicker.connectorAction}
          activeGoogleConnection={activeGoogleConnection}
          onConnectGoogleDrive={connectGoogleDrive}
          driveSearch={documentPicker.driveSearch}
          onDriveSearchChange={(driveSearch) => setDocumentPicker((current) => ({ ...current, driveSearch }))}
          driveLoading={documentPicker.driveLoading}
          driveItems={documentPicker.driveItems}
          drivePath={documentPicker.drivePath}
          driveSelectedIds={documentPicker.driveSelectedIds}
          driveImportFailures={documentPicker.driveImportFailures}
          driveAction={documentPicker.driveAction}
          onDriveSearch={searchDriveFiles}
          onBrowseDriveRoot={browseDriveFolder}
          onToggleDriveItem={toggleDriveItem}
          onToggleAllDriveFiles={toggleAllVisibleDriveFiles}
          onPreviewDriveItem={previewDriveItem}
          onImportDriveItems={importSelectedDriveItems}
        />
        <PacketDocumentPreviewDialog
          open={preview.open}
          document={preview.document}
          previewUrl={preview.previewUrl}
          previewContentType={preview.previewContentType}
          previewError={preview.error}
          previewLoading={preview.loading}
          caseId={caseId}
          onClose={closePacketPreview}
        />
        <PacketArtifactPreviewDialog
          open={artifactPreview.open}
          artifact={artifactPreview.artifact}
          selectedCitation={artifactPreview.selectedCitation}
          exportingArtifactId={exportingArtifactId}
          onOpenCitation={openPacketArtifactCitation}
          onClearCitation={() => setArtifactPreview((current) => ({ ...current, selectedCitation: null }))}
          onExportArtifact={exportPacketArtifact}
          onClose={closePacketArtifactPreview}
        />

        <div className="mt-5 grid gap-5 xl:grid-cols-[minmax(0,1fr)_340px]">
          <section className="space-y-5">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <h3 className="text-lg font-semibold text-gray-950 dark:text-white">Checklist</h3>
                <p className="mt-1 text-sm text-gray-600 dark:text-gray-400">
                  Update each item with a status, note, folders, and linked documents. This is a planning checklist, not a legal completeness review.
                </p>
              </div>
              <div className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-5">
                {REQUIREMENT_STATUS_OPTIONS.map((option) => (
                  <div key={option.value} className="rounded-md border border-gray-200 bg-white p-2 dark:border-gray-800 dark:bg-[#101820]">
                    <div className="text-xs font-semibold text-gray-500 dark:text-gray-400">{option.label}</div>
                    <div className="text-lg font-semibold text-gray-950 dark:text-white">
                      {formatCount(coverage.counts?.[option.value] || 0)}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {groupedRequirements.map(({ group, items }) => (
              <section
                key={group}
                id={packetSectionAnchorId(group)}
                data-packet-section={group}
                className="scroll-mt-5 space-y-3"
              >
                <div className="flex items-center gap-2">
                  <FileText size={16} className="text-gray-500 dark:text-gray-400" aria-hidden="true" />
                  <h4 className="text-sm font-semibold uppercase text-gray-600 dark:text-gray-300">{group}</h4>
                </div>
                {items.map((requirement) => (
                  <RequirementEditor
                    key={`${requirement.requirement_id}:${requirement.status}:${requirement.updated_at || ''}`}
                    requirement={requirement}
                    packetId={selectedPacket.packet_id}
                    canContribute={canContribute}
                    saving={state.savingRequirement}
                    folderAction={folderAction}
                    unlinking={unlinking}
                    onSave={saveRequirement}
                    onCreateFolder={createRequirementFolder}
                    onDeleteFolder={deleteRequirementFolder}
                    onUpdateFolder={updateRequirementFolder}
                    onOpenDocumentPicker={openDocumentPicker}
                    onDropFiles={dropFilesOnPacketFolder}
                    onUnlinkDocument={unlinkDocument}
                    onPreviewDocument={previewPacketDocument}
                    onPreviewArtifact={previewPacketArtifact}
                    onExportArtifact={exportPacketArtifact}
                    exportingArtifactId={exportingArtifactId}
                    onMoveDocumentLink={movePacketDocumentLink}
                    onMoveFolder={movePacketFolder}
                    movingLink={movingLink}
                    onStatusDraftChange={handleRequirementStatusDraftChange}
                  />
                ))}
              </section>
            ))}
          </section>

          <PacketChecklistGuide
            groupedRequirements={groupedRequirements}
            activeSection={activeSection}
            requirementDraftStatuses={requirementDraftStatuses}
          />
        </div>

        {Array.isArray(selectedPacket.events) && selectedPacket.events.length ? (
          <section className="mt-5 rounded-lg border border-gray-200 bg-white p-4 shadow-sm dark:border-gray-800 dark:bg-[#101820]">
            <h3 className="text-base font-semibold text-gray-950 dark:text-white">Recent packet activity</h3>
            <div className="mt-3 space-y-2">
              {selectedPacket.events.slice(0, 8).map((event) => (
                <div key={event.case_packet_event_id || `${event.event_type}-${event.created_at}`} className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-gray-200 bg-gray-50 px-3 py-2 text-sm dark:border-gray-800 dark:bg-white/5">
                  <span className="font-medium text-gray-800 dark:text-gray-200">{event.message || humanizeKey(event.event_type)}</span>
                  <span className="text-xs text-gray-500 dark:text-gray-400">{formatDateTime(event.created_at)}</span>
                </div>
              ))}
            </div>
          </section>
        ) : null}

        <RequestFingerprint fingerprint={state.fingerprint} />
      </div>
    );
  }

  return (
    <div>
      <PageHeader
        title="Packets"
        description="Organize document groups, notes, and checklist items for review or lawyer handoff."
        actions={(
          <div className="flex flex-wrap items-center gap-2">
            {canContribute ? (
              <button
                type="button"
                onClick={startPacketWorkflow}
                aria-haspopup="dialog"
                aria-expanded={showCreateFlow}
                className="inline-flex min-h-11 items-center gap-2 rounded-full bg-[var(--lakai-primary)] px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-[var(--lakai-primary-strong)]"
              >
                <Plus size={16} aria-hidden="true" />
                Add packet
              </button>
            ) : null}
            <button
              type="button"
              onClick={loadPackets}
              className="inline-flex min-h-11 items-center gap-2 rounded-md border border-gray-300 bg-white px-3 py-2 text-sm font-semibold text-gray-800 hover:bg-gray-100 dark:border-gray-700 dark:bg-[#101820] dark:text-gray-100 dark:hover:bg-white/10"
            >
              <RefreshCw size={16} aria-hidden="true" />
              Refresh
            </button>
          </div>
        )}
      />

      <PacketCreateDialog
        open={showCreateFlow && canContribute}
        templates={state.templates}
        creating={state.creating}
        onCreate={createPacket}
        canContribute={canContribute}
        onClose={closePacketWorkflow}
        onRefresh={loadPackets}
        templatesLoading={state.templatesLoading || state.loading}
      />

      {state.error ? <div className="mb-5"><ErrorPanel title="Packets failed" error={{ message: friendlyError(state.error) }} onRetry={loadPackets} /></div> : null}
      {state.notice ? (
        <div
          role="status"
          aria-live="polite"
          className="mb-5 rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-sm font-medium text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-100"
        >
          {state.notice}
        </div>
      ) : null}

      <div className="mb-5 grid gap-4 md:grid-cols-3">
        <section className="rounded-lg border border-gray-200 bg-white p-4 shadow-sm dark:border-gray-800 dark:bg-[#101820]">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase text-gray-500 dark:text-gray-400">Packets</p>
              <p className="mt-2 text-2xl font-semibold text-gray-950 dark:text-white">{formatCount(state.packets.length)}</p>
            </div>
            <PackageCheck className="text-gray-400" size={22} aria-hidden="true" />
          </div>
        </section>
        <section className="rounded-lg border border-gray-200 bg-white p-4 shadow-sm dark:border-gray-800 dark:bg-[#101820]">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase text-gray-500 dark:text-gray-400">Templates</p>
              <p className="mt-2 text-2xl font-semibold text-gray-950 dark:text-white">{formatCount(state.templates.length)}</p>
            </div>
            <ClipboardCheck className="text-gray-400" size={22} aria-hidden="true" />
          </div>
        </section>
        <section className="rounded-lg border border-amber-200 bg-amber-50 p-4 shadow-sm dark:border-amber-900/60 dark:bg-amber-950/30">
          <div className="flex items-start gap-3">
            <Info className="mt-0.5 shrink-0 text-amber-700 dark:text-amber-300" size={18} aria-hidden="true" />
            <p className="text-sm text-amber-950 dark:text-amber-100">
              Packet completion means checklist coverage only. Review carefully before sharing, serving, or filing anything.
            </p>
          </div>
        </section>
      </div>

      {state.loading ? (
        <EmptyState title="Loading packets" description="Checking packet templates and packet checklists for this case." />
      ) : state.packets.length ? (
        <section className="mb-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-base font-semibold text-gray-950 dark:text-white">Your packets</h3>
            {canContribute ? (
              <button
                type="button"
                onClick={startPacketWorkflow}
                aria-haspopup="dialog"
                aria-expanded={showCreateFlow}
                className="inline-flex min-h-11 items-center gap-2 rounded-full bg-[var(--lakai-primary)] px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-[var(--lakai-primary-strong)]"
              >
                <Plus size={16} aria-hidden="true" />
                Add packet
              </button>
            ) : null}
          </div>
          <div className="grid gap-4">
            {state.packets.map((packet) => (
              <PacketCard key={packet.packet_id} packet={packet} caseId={caseId} />
            ))}
          </div>
        </section>
      ) : (
        <div className="mb-5">
          <EmptyState
            title="Create a packet"
            description="Create a packet to organize documents, notes, and checklist items for a specific case purpose."
            action={canContribute ? (
              <button
                type="button"
                onClick={startPacketWorkflow}
                aria-haspopup="dialog"
                aria-expanded={showCreateFlow}
                className="inline-flex min-h-11 items-center gap-2 rounded-full bg-[var(--lakai-primary)] px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-[var(--lakai-primary-strong)]"
              >
                <Plus size={16} aria-hidden="true" />
                Add packet
              </button>
            ) : null}
          />
        </div>
      )}

      <RequestFingerprint fingerprint={state.fingerprint} />
    </div>
  );
}
