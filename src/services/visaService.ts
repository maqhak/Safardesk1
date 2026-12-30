import { collection, getDocs, setDoc, doc, deleteDoc } from 'firebase/firestore';
import { db, isConfigPlaceholder } from './firebase';
import { logAuditEvent } from './userService';
import { UserProfile } from '../types/auth';
import { stripUndefinedDeep } from '../utils/firestoreSanitize';
import { cached, bust } from './queryCache';

const VISAS_COLLECTION = 'visas';
const VISA_IMPORTS_COLLECTION = 'visa_imports';
const LOCAL_STORAGE_VISAS_KEY = 'safardesk_visas_directory';
const LOCAL_STORAGE_VISA_IMPORTS_KEY = 'safardesk_visa_imports_v1';
const VISA_REQUESTS_COLLECTION = 'visaRequests';
const LOCAL_STORAGE_VISA_REQUESTS_KEY = 'safardesk_visa_requests_v1';

/** Fix #24: agent-submitted pilgrim visa applications (real records, not a toast). */
export interface VisaRequestDoc {
  id: string;
  agentId: string;
  agentName: string;
  pilgrimName: string;
  passportNumber: string;
  status: 'Submitted' | 'Approved' | 'Rejected';
  createdAt: string;
  createdBy: string;
}

export async function fetchVisaRequests(): Promise<VisaRequestDoc[]> {
  let firestoreRequests: VisaRequestDoc[] = [];
  try {
    if (!isConfigPlaceholder) {
      const snap = await getDocs(collection(db, VISA_REQUESTS_COLLECTION));
      firestoreRequests = snap.docs.map((d) => {
        const data = d.data() as VisaRequestDoc;
        return { ...data, id: (data as any).id || d.id };
      });
    }
  } catch (err) {
    console.warn('Could not read visa requests from Firestore:', err);
  }

  // Merge local-only requests — Firestore wins on conflict.
  let localRequests: VisaRequestDoc[] = [];
  const stored = localStorage.getItem(LOCAL_STORAGE_VISA_REQUESTS_KEY);
  if (stored) {
    try {
      localRequests = JSON.parse(stored);
    } catch {
      localRequests = [];
    }
  }
  const byId = new Map<string, VisaRequestDoc>();
  for (const r of localRequests) if (r?.id) byId.set(r.id, r);
  for (const r of firestoreRequests) if (r?.id) byId.set(r.id, r);
  return Array.from(byId.values());
}

export async function submitVisaRequest(
  actor: UserProfile,
  data: { agentId: string; agentName: string; pilgrimName: string; passportNumber: string }
): Promise<VisaRequestDoc> {
  const req: VisaRequestDoc = {
    id: `vreq-${Date.now()}`,
    agentId: data.agentId,
    agentName: data.agentName,
    pilgrimName: data.pilgrimName.trim(),
    passportNumber: data.passportNumber.trim().toUpperCase(),
    status: 'Submitted',
    createdAt: new Date().toISOString(),
    createdBy: actor.uid,
  };
  try {
    if (!isConfigPlaceholder) {
      await setDoc(doc(db, VISA_REQUESTS_COLLECTION, req.id), stripUndefinedDeep(req));
    }
  } catch (err) {
    console.warn('Could not sync visa request to Firestore:', err);
  }
  const existing = await fetchVisaRequests();
  try { localStorage.setItem(LOCAL_STORAGE_VISA_REQUESTS_KEY, JSON.stringify([req, ...existing.filter((r) => r.id !== req.id)])); } catch { /* quota: Firestore is source of truth */ }
  await logAuditEvent({
    action: 'SUBMIT_VISA_REQUEST',
    userId: actor.uid,
    userName: actor.name || 'User',
    userEmail: actor.email,
    userRole: actor.role,
    targetUserId: req.id,
    targetUserName: req.pilgrimName,
    details: { passportNumber: req.passportNumber, agentId: req.agentId },
  });
  return req;
}

export interface VisaDoc {
  id: string;
  pilgrimName: string;
  passportNumber: string;
  nationality: string;
  groupCode: string;
  groupName?: string;
  gender?: string;
  age?: number | string;
  visaIssueDate?: string;
  dateSource?: 'original' | 'auto';
  agentId?: string;
  status: 'Distributed' | 'Pending' | 'Approved';
  vendorId?: string; // Vendor company the visa was bought from
  shirkaId?: string; // Sub-Shirka (empty = vendor company itself)
  shirkaName?: string; // Denormalized Shirka display name
  createdAt: string;
  isDuplicate?: boolean;
  skipImport?: boolean;
}

export interface VisaImportBatchDoc {
  id: string;
  fileName: string;
  uploadedBy: string;
  uploadedAt: string;
  totalRows: number;
  importedRows: number;
  skippedDuplicates: number;
  vendorId?: string;
  shirkaId?: string;
  shirkaName?: string;
}

const INITIAL_VISAS: VisaDoc[] = [
  {
    id: 'visa-001',
    pilgrimName: 'Muhammad Ahmed Khan',
    passportNumber: 'AB1234567',
    nationality: 'Pakistani',
    groupCode: 'GRP-2026-01',
    groupName: 'Al-Haramain Group 01',
    gender: 'Male',
    age: 42,
    visaIssueDate: '2026-02-01',
    dateSource: 'original',
    status: 'Distributed',
    createdAt: '2026-02-01T00:00:00Z',
  },
  {
    id: 'visa-002',
    pilgrimName: 'Fatima Bibi',
    passportNumber: 'CD7654321',
    nationality: 'Pakistani',
    groupCode: 'GRP-2026-01',
    groupName: 'Al-Haramain Group 01',
    gender: 'Female',
    age: 39,
    visaIssueDate: '2026-02-02',
    dateSource: 'original',
    agentId: 'agt-001',
    status: 'Distributed',
    createdAt: '2026-02-05T00:00:00Z',
  },
];

async function fetchVisasRaw(): Promise<VisaDoc[]> {
  let firestoreVisas: VisaDoc[] = [];
  let firestoreFailed = false;

  try {
    if (!isConfigPlaceholder) {
      const snap = await getDocs(collection(db, VISAS_COLLECTION));
      firestoreVisas = snap.docs.map((d) => ({ ...d.data(), id: (d.data() as any).id || d.id } as VisaDoc));
    } else {
      firestoreFailed = true;
    }
  } catch (err) {
    console.warn('Could not read visas from Firestore:', err);
    firestoreFailed = true;
  }

  // Firestore is source of truth — on success, sync localStorage and return Firestore data only.
  // (This removes docs deleted from Firestore, fixing stale cache issues.)
  if (!firestoreFailed) {
    try {
      try { localStorage.setItem(LOCAL_STORAGE_VISAS_KEY, JSON.stringify(firestoreVisas)); } catch { /* quota: Firestore is source of truth */ }
    } catch { /* storage full/blocked */ }
    return firestoreVisas;
  }

  // Fallback: Firestore unreachable, use localStorage only.
  const stored = localStorage.getItem(LOCAL_STORAGE_VISAS_KEY);
  if (stored) {
    try {
      return JSON.parse(stored);
    } catch {
      return [];
    }
  }
  return [];
}

/** Cached: repeat visits within 90s don't re-download the whole collection. */
export function fetchVisas(): Promise<VisaDoc[]> {
  return cached('visas:all', fetchVisasRaw);
}

export async function saveVisasBatch(newVisas: VisaDoc[]): Promise<void> {
  bust('visas:all'); // fresh read after write
  const existing = await fetchVisas();
  const combined = [...newVisas, ...existing];
  try { localStorage.setItem(LOCAL_STORAGE_VISAS_KEY, JSON.stringify(combined)); } catch { /* quota: Firestore is source of truth */ }

  if (!isConfigPlaceholder) {
    try {
      await Promise.all(newVisas.map((v) => setDoc(doc(db, VISAS_COLLECTION, v.id), stripUndefinedDeep(v))));
    } catch (err: any) {
      console.warn('Could not save visa batch to Firestore:', err);
      // Surface Firestore errors so the user knows data may not be synced
      throw new Error(`Saved locally, but Firestore sync failed: ${err?.message || err}. Check your connection and Firestore rules.`);
    }
  }
  // Bust AGAIN after the write: the fetchVisas() above re-cached the pre-write
  // list, so a distribution running right after would not see the new visas
  // (VV lines fell back to 'Pilgrim' / '—'). This was the coded-import name bug.
  bust('visas:all');
}

export async function saveVisaImportBatch(batch: VisaImportBatchDoc): Promise<void> {
  const stored = localStorage.getItem(LOCAL_STORAGE_VISA_IMPORTS_KEY);
  const existing: VisaImportBatchDoc[] = stored ? JSON.parse(stored) : [];
  try { localStorage.setItem(LOCAL_STORAGE_VISA_IMPORTS_KEY, JSON.stringify([batch, ...existing])); } catch { /* quota: Firestore is source of truth */ }

  if (!isConfigPlaceholder) {
    try {
      await setDoc(doc(db, VISA_IMPORTS_COLLECTION, batch.id), stripUndefinedDeep(batch));
    } catch (err) {
      console.warn('Could not save visa import batch to Firestore:', err);
    }
  }
}

/**
 * Delete visas by their IDs (leftover undistributed stock, or a distributed
 * mutamer). Deleting a DISTRIBUTED mutamer also removes its agent (customer)
 * and vendor ledger entries and updates the VV/distribution totals
 * (F&S, 26/12/2026) — the cascade runs first so a failure there aborts the
 * delete instead of leaving orphan ledger entries behind.
 */
export async function deleteVisasBatch(visaIds: string[]): Promise<void> {
  if (visaIds.length === 0) return;
  const allVisas = await fetchVisas();
  const deletedVisas = allVisas.filter((v) => visaIds.includes(v.id));
  const distributed = deletedVisas.filter(
    (v) => v.status === 'Distributed' || (v as any).distributionId || v.agentId
  );
  if (distributed.length > 0) {
    const { removeDeletedVisasFromLedgers } = await import('./visaDistributionService');
    await removeDeletedVisasFromLedgers(distributed);
  }
  bust('visas:all'); // fresh read after write

  // Update localStorage
  const stored = localStorage.getItem(LOCAL_STORAGE_VISAS_KEY);
  if (stored) {
    try {
      const existing: VisaDoc[] = JSON.parse(stored);
      const remaining = existing.filter((v) => !visaIds.includes(v.id));
      try { localStorage.setItem(LOCAL_STORAGE_VISAS_KEY, JSON.stringify(remaining)); } catch { /* quota: Firestore is source of truth */ }
    } catch {
      // fallback
    }
  }

  // Delete from Firestore
  if (!isConfigPlaceholder) {
    try {
      await Promise.all(visaIds.map((id) => deleteDoc(doc(db, VISAS_COLLECTION, id))));
    } catch (err) {
      console.warn('Could not delete visas from Firestore:', err);
      throw err;
    }
  }
}

/** Update a visa record (Owner/Staff). Patch is sanitized; audit fields stamped. */
export async function updateVisa(
  visaId: string,
  patch: Partial<VisaDoc>,
  actor: UserProfile
): Promise<VisaDoc> {
  bust('visas:all'); // fresh read after write
  const visas = await fetchVisas();
  const visa = visas.find((v) => v.id === visaId);
  if (!visa) throw new Error('Visa not found.');

  const updated: VisaDoc = {
    ...visa,
    ...stripUndefinedDeep(patch),
    updatedAt: new Date().toISOString(),
    updatedBy: actor.name || actor.email,
  } as VisaDoc;

  const next = visas.map((v) => (v.id === visaId ? updated : v));
  try { localStorage.setItem(LOCAL_STORAGE_VISAS_KEY, JSON.stringify(next)); } catch { /* quota: Firestore is source of truth */ }

  if (!isConfigPlaceholder) {
    try {
      await setDoc(doc(db, VISAS_COLLECTION, visaId), stripUndefinedDeep(updated));
    } catch (err: any) {
      console.warn('Could not update visa in Firestore:', err);
      throw new Error(`Saved locally, but Firestore sync failed: ${err?.message || err}.`);
    }
  }
  bust('visas:all');

  await logAuditEvent({
    action: 'UPDATE_VISA',
    userId: actor.uid,
    userName: actor.name || 'User',
    userEmail: actor.email,
    userRole: actor.role,
    targetUserId: visaId,
    targetUserName: visa.passportNumber,
    details: { patch: Object.keys(patch) },
  });

  return updated;
}
