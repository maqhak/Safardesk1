import {
  addDoc,
  collection,
  getDocs,
  limit,
  query,
  serverTimestamp,
  where,
} from 'firebase/firestore';
import { db } from './firebase';
import { TENANT_KEY } from '../config';

export type SupportIssueStatus =
  | 'open'
  | 'in-progress'
  | 'resolved'
  | 'escalated'
  | 'closed';

export interface SupportIssue {
  id: string;
  tenantKey: string;
  reporterUid: string;
  reporterName: string;
  reporterEmail: string;
  reporterRole: string;
  category: string;
  title: string;
  message: string;
  pageUrl: string;
  status: SupportIssueStatus;
  agentReply?: string;
  resolution?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface NewSupportIssue {
  reporterUid: string;
  reporterName: string;
  reporterEmail: string;
  reporterRole: string;
  category: string;
  title: string;
  message: string;
}

/**
 * Support issues live in the tenant's own Firestore project.
 * The SafarDesk agents (outside the app) watch this collection,
 * fix, test, deploy, and write back status + agentReply.
 * Deploy credentials never ship in the client.
 */
export async function createSupportIssue(
  input: NewSupportIssue,
): Promise<string> {
  const ref = await addDoc(collection(db, 'support_issues'), {
    tenantKey: TENANT_KEY,
    reporterUid: input.reporterUid,
    reporterName: input.reporterName,
    reporterEmail: input.reporterEmail,
    reporterRole: input.reporterRole,
    category: input.category,
    title: input.title.trim(),
    message: input.message.trim(),
    pageUrl: window.location.pathname + window.location.search,
    userAgent: navigator.userAgent,
    status: 'open' as SupportIssueStatus,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  return ref.id;
}

export async function fetchMySupportIssues(
  reporterUid: string,
): Promise<SupportIssue[]> {
  const q = query(
    collection(db, 'support_issues'),
    where('reporterUid', '==', reporterUid),
    limit(25),
  );
  const snap = await getDocs(q);
  const issues = snap.docs.map((d) => {
    const data = d.data() as Record<string, unknown>;
    const toIso = (v: unknown): string | undefined => {
      if (v && typeof v === 'object' && 'toDate' in v) {
        return (v as { toDate: () => Date }).toDate().toISOString();
      }
      return typeof v === 'string' ? v : undefined;
    };
    return {
      id: d.id,
      tenantKey: String(data.tenantKey ?? ''),
      reporterUid: String(data.reporterUid ?? ''),
      reporterName: String(data.reporterName ?? ''),
      reporterEmail: String(data.reporterEmail ?? ''),
      reporterRole: String(data.reporterRole ?? ''),
      category: String(data.category ?? ''),
      title: String(data.title ?? ''),
      message: String(data.message ?? ''),
      pageUrl: String(data.pageUrl ?? ''),
      status: (data.status as SupportIssueStatus) ?? 'open',
      agentReply:
        typeof data.agentReply === 'string' ? data.agentReply : undefined,
      resolution:
        typeof data.resolution === 'string' ? data.resolution : undefined,
      createdAt: toIso(data.createdAt),
      updatedAt: toIso(data.updatedAt),
    } satisfies SupportIssue;
  });
  return issues.sort((a, b) =>
    (b.createdAt ?? '').localeCompare(a.createdAt ?? ''),
  );
}
