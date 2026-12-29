import React, { useEffect, useState } from 'react';
import { createTicket, getSupportData, updateTicketStatus } from '../../lib/firestoreStore';
import { askLiveSupportAgent } from '../../lib/liveAgentsApi';
import { parseUserFriendlyError } from '../../lib/firebase';
import { EmptyState, ErrorNotice, StatusLabel, SuccessNotice, type HwStatus } from './shared';
import { Send, Plus, BookOpen, LifeBuoy, MessageSquare } from 'lucide-react';

interface HwSupportProps {
  uid: string;
  role: 'admin' | 'customer';
  displayName: string;
}

function answerFromArticles(question: string, articles: any[]): string {
  const words = question
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3);

  if (!articles.length) {
    return 'There are no help articles loaded yet. Please open a support ticket and our team will reply.';
  }

  let best: { article: any; score: number } | null = null;
  for (const a of articles) {
    const haystack = `${a.title} ${a.category} ${a.content}`.toLowerCase();
    const score = words.reduce((acc, w) => acc + (haystack.includes(w) ? 1 : 0), 0);
    if (score > 0 && (!best || score > best.score)) {
      best = { article: a, score };
    }
  }

  if (!best) {
    const titles = articles.slice(0, 3).map((a) => `• ${a.title}`).join('\n');
    return `I could not find an exact match for that in our help articles.\n\nAvailable guides:\n${titles}\n\nYou can also open a support ticket and our team will help you directly.`;
  }

  return `From "${best.article.title}" (${best.article.category}):\n\n${best.article.content}`;
}

export const HwSupport: React.FC<HwSupportProps> = ({ uid, role, displayName }) => {
  const [tab, setTab] = useState<'articles' | 'tickets' | 'chat'>('articles');
  const [articles, setArticles] = useState<any[]>([]);
  const [tickets, setTickets] = useState<any[]>([]);
  const [selectedArticle, setSelectedArticle] = useState<any | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [showTicketForm, setShowTicketForm] = useState(false);
  const [ticketForm, setTicketForm] = useState({ subject: '', category: 'Hardware', priority: 'medium', description: '' });
  const [sendingTicket, setSendingTicket] = useState(false);

  const [chatInput, setChatInput] = useState('');
  const [chatBusy, setChatBusy] = useState(false);
  const [messages, setMessages] = useState<Array<{ from: 'user' | 'assistant'; text: string }>>([
    {
      from: 'assistant',
      text: 'Hello! Ask me about CPU, RAM, storage, network packages, or billing in Ethiopian Birr (ETB). I answer directly from ACCTS help articles.',
    },
  ]);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await getSupportData(uid, role);
      const arts = res?.articles || [];
      setArticles(arts);
      setTickets(res?.tickets || []);
      if (!selectedArticle && arts.length) setSelectedArticle(arts[0]);
    } catch (err) {
      setError(parseUserFriendlyError(err, 'Could not load Support. Refresh the page and try again.'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [uid, role]);

  const handleCreateTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    setSendingTicket(true);
    setError(null);
    try {
      await createTicket(uid, displayName, ticketForm);
      setTicketForm({ subject: '', category: 'Hardware', priority: 'medium', description: '' });
      setShowTicketForm(false);
      setNotice('Your support ticket has been sent.');
      setTab('tickets');
      await load();
    } catch (err) {
      setError(parseUserFriendlyError(err, 'Could not send your ticket. Check all fields and try again.'));
    } finally {
      setSendingTicket(false);
    }
  };

  const handleTicketStatus = async (id: string, status: string) => {
    setError(null);
    try {
      await updateTicketStatus(id, status);
      setNotice('Ticket status updated.');
      await load();
    } catch (err) {
      setError(parseUserFriendlyError(err, 'Could not update the ticket.'));
    }
  };

  const handleAsk = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = chatInput.trim();
    if (!q || chatBusy) return;
    setChatInput('');
    setMessages((m) => [...m, { from: 'user', text: q }]);
    setChatBusy(true);
    try {
      const res = await askLiveSupportAgent({
        question: q,
        articles: articles.map((a) => ({
          id: String(a.id || ''),
          title: String(a.title || ''),
          category: String(a.category || 'General'),
          sourceRef: String(a.sourceRef || 'GUIDE'),
          content: String(a.content || ''),
          visibility: a.visibility ? String(a.visibility) : 'public',
        })),
      });
      setMessages((m) => [...m, { from: 'assistant', text: res.answer }]);
    } catch {
      const answer = answerFromArticles(q, articles);
      setMessages((m) => [...m, { from: 'assistant', text: answer }]);
    } finally {
      setChatBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight text-slate-900">
            {role === 'admin' ? 'Support' : 'Help'}
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Read plain guides, send or manage support tickets, or ask the assistant chat.
          </p>
        </div>
        <button
          onClick={() => setShowTicketForm(true)}
          className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-semibold whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          New ticket
        </button>
      </div>

      <ErrorNotice message={error} onDismiss={() => setError(null)} />
      <SuccessNotice message={notice} onDismiss={() => setNotice(null)} />

      <div className="flex flex-wrap gap-2">
        {[
          { key: 'articles', label: 'Help articles', icon: BookOpen },
          { key: 'tickets', label: `Support tickets (${tickets.length})`, icon: LifeBuoy },
          { key: 'chat', label: 'Assistant chat', icon: MessageSquare },
        ].map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.key}
              onClick={() => setTab(t.key as any)}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold ${
                tab === t.key ? 'bg-[#0F172A] text-white' : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
              }`}
            >
              <Icon className="w-4 h-4" />
              {t.label}
            </button>
          );
        })}
      </div>

      {loading ? (
        <div className="h-64 bg-white border border-slate-200 rounded-xl animate-pulse" />
      ) : tab === 'articles' ? (
        articles.length === 0 ? (
          <EmptyState title="No help articles yet" description="Help guides will appear here once added." />
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl divide-y divide-slate-100 overflow-hidden">
              {articles.map((a) => (
                <button
                  key={a.id}
                  onClick={() => setSelectedArticle(a)}
                  className={`w-full text-left p-4 hover:bg-slate-50 transition-colors ${
                    selectedArticle?.id === a.id ? 'bg-slate-100' : ''
                  }`}
                >
                  <p className="text-xs font-medium text-slate-500">{a.category}</p>
                  <p className="text-sm font-semibold text-slate-900 mt-1">{a.title}</p>
                </button>
              ))}
            </div>
            <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6">
              {selectedArticle ? (
                <div className="space-y-4">
                  <p className="text-xs font-semibold text-slate-500">
                    {selectedArticle.category} · {selectedArticle.sourceRef}
                  </p>
                  <h2 className="text-2xl font-semibold text-slate-900">{selectedArticle.title}</h2>
                  <p className="text-sm text-slate-700 leading-7 whitespace-pre-line">{selectedArticle.content}</p>
                </div>
              ) : (
                <p className="text-sm text-slate-600">Select an article on the left to read it.</p>
              )}
            </div>
          </div>
        )
      ) : tab === 'tickets' ? (
        tickets.length === 0 ? (
          <EmptyState
            title="No support tickets yet"
            description="Need help with a server, package, or bill? Open a new ticket and our team will reply."
            actionLabel="New ticket"
            onAction={() => setShowTicketForm(true)}
          />
        ) : (
          <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100">
            {tickets.map((t) => (
              <div key={t.id} className="p-6 flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    <span className="font-semibold text-slate-700">{t.category}</span>
                    <span>·</span>
                    <span>{t.customerName}</span>
                    <span>·</span>
                    <StatusLabel status={t.tone as HwStatus} customWord={t.label} />
                  </div>
                  <h3 className="text-base font-semibold text-slate-900">{t.subject}</h3>
                  <p className="text-sm text-slate-600 leading-relaxed">{t.description}</p>
                </div>
                {role === 'admin' && (
                  <select
                    value={t.status}
                    onChange={(e) => handleTicketStatus(t.id, e.target.value)}
                    className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 shrink-0"
                    aria-label="Update ticket status"
                  >
                    <option value="open">Open</option>
                    <option value="in_progress">In progress</option>
                    <option value="escalated">Urgent</option>
                    <option value="resolved">Solved</option>
                  </select>
                )}
              </div>
            ))}
          </div>
        )
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl flex flex-col h-[520px] overflow-hidden">
          <div className="flex-1 overflow-y-auto p-6 space-y-4">
            {messages.map((m, idx) => (
              <div key={idx} className={`flex ${m.from === 'user' ? 'justify-end' : 'justify-start'}`}>
                <div
                  className={`max-w-2xl rounded-xl px-4 py-3 text-sm leading-relaxed whitespace-pre-line ${
                    m.from === 'user' ? 'bg-[#0F172A] text-white' : 'bg-slate-100 text-slate-800'
                  }`}
                >
                  {m.text}
                </div>
              </div>
            ))}
            {chatBusy && <p className="text-xs text-slate-500">Checking help articles...</p>}
          </div>
          <form onSubmit={handleAsk} className="p-4 border-t border-slate-200 flex gap-3">
            <input
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              placeholder="Ask about packages, servers, storage, or billing..."
              className="flex-1 rounded-lg border border-slate-300 px-4 py-2.5 text-sm focus:outline-none focus:border-[#2563EB]"
            />
            <button
              type="submit"
              disabled={chatBusy || !chatInput.trim()}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-sm font-semibold disabled:opacity-50"
            >
              <Send className="w-4 h-4" />
              Send
            </button>
          </form>
        </div>
      )}

      {showTicketForm && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <form onSubmit={handleCreateTicket} className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 shadow-xl space-y-4">
            <h3 className="text-xl font-semibold text-slate-900">New support ticket</h3>
            <label className="block text-sm">
              <span className="font-medium text-slate-700">Subject</span>
              <input
                required
                value={ticketForm.subject}
                onChange={(e) => setTicketForm({ ...ticketForm, subject: e.target.value })}
                placeholder="Short summary of your question"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
              />
            </label>
            <div className="grid grid-cols-2 gap-3 text-sm">
              <label className="block">
                <span className="font-medium text-slate-700">Topic</span>
                <select
                  value={ticketForm.category}
                  onChange={(e) => setTicketForm({ ...ticketForm, category: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 bg-white"
                >
                  <option>Hardware</option>
                  <option>Storage</option>
                  <option>Connectivity</option>
                  <option>Billing</option>
                  <option>Account</option>
                </select>
              </label>
              <label className="block">
                <span className="font-medium text-slate-700">Priority</span>
                <select
                  value={ticketForm.priority}
                  onChange={(e) => setTicketForm({ ...ticketForm, priority: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 bg-white"
                >
                  <option value="low">Low</option>
                  <option value="medium">Normal</option>
                  <option value="high">High</option>
                  <option value="urgent">Urgent</option>
                </select>
              </label>
            </div>
            <label className="block text-sm">
              <span className="font-medium text-slate-700">Details</span>
              <textarea
                required
                rows={4}
                value={ticketForm.description}
                onChange={(e) => setTicketForm({ ...ticketForm, description: e.target.value })}
                placeholder="Tell us what happened and what you need help with."
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
              />
            </label>
            <div className="flex justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setShowTicketForm(false)}
                className="px-4 py-2.5 rounded-lg border border-slate-300 text-sm font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={sendingTicket}
                className="px-5 py-2.5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-semibold disabled:opacity-50"
              >
                {sendingTicket ? 'Sending...' : 'Send ticket'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
