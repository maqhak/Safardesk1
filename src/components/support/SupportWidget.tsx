import React, { useCallback, useEffect, useState } from 'react';
import { LifeBuoy, Send, X } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import {
  createSupportIssue,
  fetchMySupportIssues,
  type SupportIssue,
} from '../../services/supportService';

const CATEGORIES = [
  'Bug',
  'Data issue',
  'How to use',
  'Feature request',
  'Other',
] as const;

const STATUS_LABEL: Record<SupportIssue['status'], string> = {
  open: 'Open',
  'in-progress': 'In progress',
  resolved: 'Resolved',
  escalated: 'Escalated',
  closed: 'Closed',
};

/**
 * In-app support: the user messages an issue, the SafarDesk agents
 * pick it up from Firestore, resolve it, and reply in this thread.
 */
export const SupportWidget: React.FC = () => {
  const { user, userProfile, role } = useAuth();
  const [open, setOpen] = useState(false);
  const [category, setCategory] = useState<string>(CATEGORIES[0]);
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);
  const [issues, setIssues] = useState<SupportIssue[]>([]);

  const loadIssues = useCallback(async () => {
    if (!user) return;
    try {
      setIssues(await fetchMySupportIssues(user.uid));
    } catch {
      // Listing is best-effort; sending must still work.
    }
  }, [user]);

  useEffect(() => {
    if (open) void loadIssues();
  }, [open, loadIssues]);

  if (!user) return null;

  const submit = async () => {
    if (!title.trim() || !message.trim() || sending) return;
    setSending(true);
    setError('');
    setSent(false);
    try {
      await createSupportIssue({
        reporterUid: user.uid,
        reporterName: userProfile?.name ?? user.displayName ?? '',
        reporterEmail: userProfile?.email ?? user.email ?? '',
        reporterRole: role ?? '',
        category,
        title,
        message,
      });
      setTitle('');
      setMessage('');
      setSent(true);
      await loadIssues();
    } catch {
      setError('Could not send. Check your connection and try again.');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="print:hidden">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label="Support"
        className="fixed bottom-5 right-5 z-50 flex items-center gap-2 rounded-full bg-[#0e2c4c] px-4 py-3 text-sm font-semibold text-white shadow-lg hover:bg-[#123a63]"
      >
        <LifeBuoy className="h-5 w-5" />
        Support
      </button>

      {open && (
        <div className="fixed bottom-20 right-5 z-50 flex max-h-[75vh] w-[min(92vw,380px)] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
          <div className="flex items-center justify-between bg-[#0e2c4c] px-4 py-3 text-white">
            <span className="text-sm font-semibold">Support</span>
            <button
              type="button"
              aria-label="Close"
              onClick={() => setOpen(false)}
              className="rounded p-1 hover:bg-white/10"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="flex-1 space-y-3 overflow-y-auto px-4 py-3">
            <p className="text-xs text-slate-500">
              Describe the issue in English or Roman Urdu. Our team will
              resolve it and reply here in your language.
            </p>

            <label className="block text-xs font-semibold text-slate-700">
              Category
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-2 py-2 text-sm font-normal"
              >
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </label>

            <label className="block text-xs font-semibold text-slate-700">
              Title
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                maxLength={140}
                placeholder="Short summary"
                className="mt-1 w-full rounded-lg border border-slate-300 px-2 py-2 text-sm font-normal"
              />
            </label>

            <label className="block text-xs font-semibold text-slate-700">
              Message
              <textarea
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                rows={4}
                maxLength={4000}
                placeholder="What happened? / Kya masla hai, tafseel likhein"
                className="mt-1 w-full rounded-lg border border-slate-300 px-2 py-2 text-sm font-normal"
              />
            </label>

            {error && <p className="text-xs text-rose-600">{error}</p>}
            {sent && (
              <p className="text-xs font-semibold text-emerald-600">
                Sent. We are on it.
              </p>
            )}

            <button
              type="button"
              onClick={() => void submit()}
              disabled={sending || !title.trim() || !message.trim()}
              className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#0e2c4c] px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
            >
              <Send className="h-4 w-4" />
              {sending ? 'Sending…' : 'Send'}
            </button>

            {issues.length > 0 && (
              <div className="space-y-2 border-t border-slate-100 pt-3">
                <p className="text-xs font-semibold text-slate-700">
                  My issues
                </p>
                {issues.map((issue) => (
                  <div
                    key={issue.id}
                    className="rounded-lg border border-slate-200 px-3 py-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-sm font-semibold text-slate-800">
                        {issue.title}
                      </span>
                      <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">
                        {STATUS_LABEL[issue.status]}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-slate-500">
                      {issue.message}
                    </p>
                    {(issue.agentReply || issue.resolution) && (
                      <p className="mt-2 rounded bg-emerald-50 px-2 py-1.5 text-xs text-emerald-800">
                        {issue.agentReply ?? issue.resolution}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
