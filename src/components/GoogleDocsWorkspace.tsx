import React, { useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  ExternalLink,
  FilePlus2,
  FileText,
  LogOut,
  RefreshCw,
  Save,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  clearGoogleAccessToken,
  googleLogout,
  googleSignIn,
  initGoogleAuth,
} from '../lib/googleWorkspaceAuth';
import {
  GoogleAuthError,
  createGoogleDoc,
  getGoogleDoc,
  listGoogleDocs,
  replaceGoogleDocContent,
  trashGoogleDoc,
  type GoogleDocDetail,
  type GoogleDocSummary,
} from '../lib/googleDocsApi';
import { apiFetch } from '../lib/api';

interface GoogleDocsWorkspaceProps {
  onImportedToRag?: () => void;
  compact?: boolean;
}

const GoogleIcon = () => (
  <svg
    version="1.1"
    xmlns="http://www.w3.org/2000/svg"
    viewBox="0 0 48 48"
    className="w-4 h-4 shrink-0"
    aria-hidden="true"
  >
    <path
      fill="#EA4335"
      d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
    />
    <path
      fill="#4285F4"
      d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
    />
    <path
      fill="#FBBC05"
      d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
    />
    <path
      fill="#34A853"
      d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
    />
    <path fill="none" d="M0 0h48v48H0z" />
  </svg>
);

export const GoogleDocsWorkspace: React.FC<GoogleDocsWorkspaceProps> = ({
  onImportedToRag,
  compact = false,
}) => {
  const [isCheckingAuth, setIsCheckingAuth] = useState(true);
  const [needsAuth, setNeedsAuth] = useState(true);
  const [googleUser, setGoogleUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  const [docs, setDocs] = useState<GoogleDocSummary[]>([]);
  const [loadingDocs, setLoadingDocs] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  const [selectedDoc, setSelectedDoc] = useState<GoogleDocSummary | null>(null);
  const [docDetail, setDocDetail] = useState<GoogleDocDetail | null>(null);
  const [draftText, setDraftText] = useState('');
  const [loadingDoc, setLoadingDoc] = useState(false);

  const [busyAction, setBusyAction] = useState<'save' | 'trash' | 'create' | 'import' | null>(null);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newContent, setNewContent] = useState('');

  const [confirmSaveOpen, setConfirmSaveOpen] = useState(false);
  const [confirmTrashDoc, setConfirmTrashDoc] = useState<GoogleDocSummary | null>(null);

  const handleAuthExpired = (message?: string) => {
    clearGoogleAccessToken();
    setToken(null);
    setGoogleUser(null);
    setNeedsAuth(true);
    setAuthNotice(message || 'Your Google session expired. Please sign in again to continue.');
  };

  const fetchDocsList = async (activeToken: string, query = searchQuery) => {
    setLoadingDocs(true);
    setNotice(null);
    try {
      const files = await listGoogleDocs(activeToken, query);
      setDocs(files);
    } catch (err: any) {
      if (err instanceof GoogleAuthError) {
        handleAuthExpired(err.message);
      } else {
        setNotice({ type: 'err', text: err?.message || 'Failed to load Google Docs.' });
      }
    } finally {
      setLoadingDocs(false);
    }
  };

  useEffect(() => {
    const unsubscribe = initGoogleAuth(
      (signedInUser, accessToken) => {
        setGoogleUser(signedInUser);
        setToken(accessToken);
        setNeedsAuth(false);
        setIsCheckingAuth(false);
        fetchDocsList(accessToken, '');
      },
      () => {
        setGoogleUser(null);
        setToken(null);
        setNeedsAuth(true);
        setIsCheckingAuth(false);
      }
    );
    return unsubscribe;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSignIn = async () => {
    setIsLoggingIn(true);
    setAuthNotice(null);
    try {
      const result = await googleSignIn();
      setGoogleUser(result.user);
      setToken(result.accessToken);
      setNeedsAuth(false);
      await fetchDocsList(result.accessToken, '');
    } catch (err: any) {
      setAuthNotice(
        err?.message?.includes('popup')
          ? 'Sign-in was cancelled or blocked. Please allow pop-ups and try again.'
          : err?.message || 'Unable to connect Google Docs. Please try again.'
      );
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleDisconnect = async () => {
    await googleLogout().catch(() => {});
    setGoogleUser(null);
    setToken(null);
    setDocs([]);
    setSelectedDoc(null);
    setDocDetail(null);
    setDraftText('');
    setNeedsAuth(true);
    setNotice(null);
  };

  const handleSelectDoc = async (doc: GoogleDocSummary) => {
    if (!token) {
      handleAuthExpired();
      return;
    }
    setSelectedDoc(doc);
    setLoadingDoc(true);
    setNotice(null);
    try {
      const detail = await getGoogleDoc(token, doc.id);
      setDocDetail(detail);
      setDraftText(detail.text);
    } catch (err: any) {
      if (err instanceof GoogleAuthError) {
        handleAuthExpired(err.message);
      } else {
        setNotice({ type: 'err', text: err?.message || 'Failed to read document content.' });
      }
    } finally {
      setLoadingDoc(false);
    }
  };

  const handleCreateDoc = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token || !newTitle.trim()) return;
    setBusyAction('create');
    setNotice(null);
    try {
      const created = await createGoogleDoc(token, newTitle.trim(), newContent);
      setShowCreateModal(false);
      setNewTitle('');
      setNewContent('');
      setNotice({ type: 'ok', text: `Created "${created.name}" in Google Docs.` });
      await fetchDocsList(token, searchQuery);
      await handleSelectDoc(created);
    } catch (err: any) {
      if (err instanceof GoogleAuthError) {
        handleAuthExpired(err.message);
      } else {
        setNotice({ type: 'err', text: err?.message || 'Could not create Google Doc.' });
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handleConfirmSave = async () => {
    if (!token || !selectedDoc) return;
    setBusyAction('save');
    setNotice(null);
    try {
      await replaceGoogleDocContent(token, selectedDoc.id, draftText);
      const refreshed = await getGoogleDoc(token, selectedDoc.id);
      setDocDetail(refreshed);
      setDraftText(refreshed.text);
      setConfirmSaveOpen(false);
      setNotice({ type: 'ok', text: `Saved updates to "${selectedDoc.name}".` });
    } catch (err: any) {
      setConfirmSaveOpen(false);
      if (err instanceof GoogleAuthError) {
        handleAuthExpired(err.message);
      } else {
        setNotice({ type: 'err', text: err?.message || 'Failed to update document.' });
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handleConfirmTrash = async () => {
    if (!token || !confirmTrashDoc) return;
    const target = confirmTrashDoc;
    setBusyAction('trash');
    setNotice(null);
    try {
      await trashGoogleDoc(token, target.id);
      setConfirmTrashDoc(null);
      if (selectedDoc?.id === target.id) {
        setSelectedDoc(null);
        setDocDetail(null);
        setDraftText('');
      }
      setNotice({ type: 'ok', text: `Moved "${target.name}" to Google Drive Trash.` });
      await fetchDocsList(token, searchQuery);
    } catch (err: any) {
      setConfirmTrashDoc(null);
      if (err instanceof GoogleAuthError) {
        handleAuthExpired(err.message);
      } else {
        setNotice({ type: 'err', text: err?.message || 'Failed to move document to Trash.' });
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handleImportToRag = async () => {
    if (!selectedDoc || !draftText.trim()) return;
    setBusyAction('import');
    setNotice(null);
    try {
      await apiFetch('/rag/documents', {
        method: 'POST',
        body: JSON.stringify({
          title: selectedDoc.name,
          category: 'Google Docs',
          visibility: 'public',
          sourceType: 'external',
          sourceRef: selectedDoc.webViewLink || `https://docs.google.com/document/d/${selectedDoc.id}/edit`,
          content: draftText,
        }),
      });
      setNotice({ type: 'ok', text: `Imported "${selectedDoc.name}" into the RAG Knowledge Base.` });
      onImportedToRag?.();
    } catch (err: any) {
      setNotice({ type: 'err', text: err?.message || 'Failed to import document into RAG.' });
    } finally {
      setBusyAction(null);
    }
  };

  if (isCheckingAuth) {
    return (
      <div className="bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] rounded-lg p-6 text-center text-xs text-slate-500 dark:text-slate-400">
        Checking Google Docs connection...
      </div>
    );
  }

  if (needsAuth) {
    return (
      <div className="bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] rounded-lg p-6 sm:p-8 flex flex-col items-center text-center">
        <div className="w-11 h-11 rounded-lg bg-[#EFF6FF] dark:bg-[#123263] border border-[#BFDBFE] dark:border-[#204D94] flex items-center justify-center mb-3">
          <FileText className="w-5 h-5 text-[#2563EB] dark:text-[#60A5FA]" />
        </div>
        <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
          Connect Google Docs &amp; Drive
        </h3>
        <p className="text-xs text-slate-600 dark:text-slate-300 max-w-md mt-1.5 leading-relaxed">
          Sign in with Google to browse, search, read, create, and update your real Google Docs, or import
          documents directly into the RAG Knowledge Base. Access requires your permission and stays active only
          while this tab is open.
        </p>

        {authNotice && (
          <div className="mt-3 max-w-md w-full px-3 py-2 rounded-md bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 text-xs text-amber-800 dark:text-amber-200 flex items-start gap-2 text-left">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <span>{authNotice}</span>
          </div>
        )}

        <button
          type="button"
          onClick={handleSignIn}
          disabled={isLoggingIn}
          className="mt-4 inline-flex items-center gap-2.5 h-10 px-5 rounded-md bg-white hover:bg-slate-50 text-[#1F1F1F] border border-[#747775]/60 text-[13px] font-medium shadow-xs transition-colors disabled:opacity-60"
        >
          <GoogleIcon />
          <span>{isLoggingIn ? 'Connecting...' : 'Sign in with Google'}</span>
        </button>
      </div>
    );
  }

  const isDirty = docDetail !== null && draftText !== docDetail.text;

  return (
    <div className="bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] rounded-lg overflow-hidden">
      {/* Toolbar */}
      <div className="px-3.5 py-2.5 border-b border-[#D4D8E0] dark:border-[#1B417D] flex flex-wrap items-center justify-between gap-2 bg-[#F4F5F7]/70 dark:bg-[#081C3D]">
        <div className="flex items-center gap-2 min-w-0">
          <FileText className="w-4 h-4 text-[#2563EB] dark:text-[#60A5FA] shrink-0" />
          <div className="min-w-0">
            <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">Google Docs</p>
            <p className="text-[10.5px] text-slate-500 dark:text-slate-400 truncate">
              Connected as {googleUser?.email || googleUser?.displayName || 'Google account'}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowCreateModal(true)}
            className="h-7 inline-flex items-center gap-1.5 px-2.5 rounded-md bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-[11px] font-medium"
          >
            <FilePlus2 className="w-3.5 h-3.5" />
            New Doc
          </button>
          <button
            type="button"
            onClick={() => token && fetchDocsList(token, searchQuery)}
            disabled={loadingDocs}
            className="h-7 inline-flex items-center gap-1.5 px-2.5 rounded-md border border-[#D4D8E0] dark:border-[#1B417D] bg-white dark:bg-[#123263] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#153A75] text-[11px] font-medium disabled:opacity-60"
          >
            <RefreshCw className={`w-3 h-3 ${loadingDocs ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={handleDisconnect}
            className="h-7 inline-flex items-center gap-1 px-2.5 rounded-md border border-[#D4D8E0] dark:border-[#1B417D] bg-white dark:bg-[#0D254C] text-slate-600 dark:text-slate-300 hover:text-red-600 dark:hover:text-red-400 text-[11px] font-medium"
          >
            <LogOut className="w-3 h-3" />
            Disconnect
          </button>
        </div>
      </div>

      {notice && (
        <div
          className={`px-3.5 py-2 border-b text-xs flex items-center justify-between gap-2 ${
            notice.type === 'ok'
              ? 'bg-blue-50 dark:bg-blue-950/40 border-blue-200 dark:border-blue-800/60 text-blue-800 dark:text-blue-200'
              : 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-800/60 text-red-700 dark:text-red-300'
          }`}
        >
          <span className="inline-flex items-center gap-1.5">
            {notice.type === 'ok' ? (
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            ) : (
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            )}
            {notice.text}
          </span>
          <button onClick={() => setNotice(null)} className="text-[11px] underline shrink-0">
            Dismiss
          </button>
        </div>
      )}

      {/* Main Split View */}
      <div className={`grid grid-cols-1 lg:grid-cols-12 ${compact ? 'min-h-[360px]' : 'min-h-[460px]'}`}>
        {/* Left: Document List */}
        <div className="lg:col-span-4 border-b lg:border-b-0 lg:border-r border-[#D4D8E0] dark:border-[#1B417D] flex flex-col">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (token) fetchDocsList(token, searchQuery);
            }}
            className="p-2.5 border-b border-[#D4D8E0] dark:border-[#1B417D] flex gap-1.5"
          >
            <div className="relative flex-1">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search your Google Docs..."
                className="w-full h-8 pl-8 pr-2.5 text-xs rounded-md bg-white dark:bg-[#071836] border border-[#D4D8E0] dark:border-[#1B417D] text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-[#2563EB]"
              />
            </div>
            <button
              type="submit"
              className="h-8 px-2.5 rounded-md border border-[#D4D8E0] dark:border-[#1B417D] text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#123263]"
            >
              Find
            </button>
          </form>

          <div className="flex-1 overflow-y-auto max-h-[420px] divide-y divide-slate-100 dark:divide-[#123263]">
            {loadingDocs ? (
              <div className="p-3 space-y-2">
                {[1, 2, 3, 4].map((i) => (
                  <div key={i} className="h-11 rounded-md bg-slate-100 dark:bg-[#081C3D] animate-pulse" />
                ))}
              </div>
            ) : docs.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                No Google Docs found{searchQuery ? ` matching "${searchQuery}"` : ''}.
              </div>
            ) : (
              docs.map((doc) => {
                const active = selectedDoc?.id === doc.id;
                return (
                  <button
                    key={doc.id}
                    type="button"
                    onClick={() => handleSelectDoc(doc)}
                    className={`w-full text-left px-3 py-2.5 transition-colors flex items-start justify-between gap-2 ${
                      active
                        ? 'bg-[#EFF6FF] dark:bg-[#123263]'
                        : 'hover:bg-slate-50 dark:hover:bg-[#123263]/60'
                    }`}
                  >
                    <div className="min-w-0">
                      <p
                        className={`text-xs font-medium truncate ${
                          active ? 'text-[#2563EB] dark:text-[#60A5FA]' : 'text-slate-900 dark:text-white'
                        }`}
                      >
                        {doc.name}
                      </p>
                      <p className="text-[10.5px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                        {doc.modifiedTime
                          ? `Updated ${new Date(doc.modifiedTime).toLocaleDateString()}`
                          : 'Google Doc'}
                      </p>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Right: Reader & Editor */}
        <div className="lg:col-span-8 flex flex-col">
          {!selectedDoc ? (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-xs text-slate-500 dark:text-slate-400">
              <FileText className="w-6 h-6 text-slate-400 mb-2" />
              <p className="font-medium text-slate-700 dark:text-slate-200">Select a Google Doc</p>
              <p className="mt-1 max-w-sm">
                Choose any document on the left to view, edit, move to Trash, or import into your RAG Knowledge Base.
              </p>
            </div>
          ) : loadingDoc ? (
            <div className="p-4 space-y-2.5 flex-1">
              <div className="h-6 w-48 rounded bg-slate-100 dark:bg-[#081C3D] animate-pulse" />
              <div className="h-64 rounded bg-slate-100 dark:bg-[#081C3D] animate-pulse" />
            </div>
          ) : (
            <>
              <div className="px-3.5 py-2.5 border-b border-[#D4D8E0] dark:border-[#1B417D] flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <h4 className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                    {docDetail?.title || selectedDoc.name}
                  </h4>
                  {isDirty && (
                    <p className="text-[10.5px] text-amber-600 dark:text-amber-400">Unsaved changes</p>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {selectedDoc.webViewLink && (
                    <a
                      href={selectedDoc.webViewLink}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="h-7 inline-flex items-center gap-1 px-2.5 rounded-md border border-[#D4D8E0] dark:border-[#1B417D] text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#123263]"
                    >
                      <ExternalLink className="w-3 h-3" />
                      Open
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={handleImportToRag}
                    disabled={busyAction !== null || !draftText.trim()}
                    className="h-7 inline-flex items-center gap-1 px-2.5 rounded-md border border-[#2563EB]/40 text-[11px] font-medium text-[#2563EB] dark:text-[#60A5FA] bg-[#EFF6FF] dark:bg-[#123263] hover:bg-blue-100 dark:hover:bg-[#153A75] disabled:opacity-50"
                  >
                    <Database className="w-3 h-3" />
                    {busyAction === 'import' ? 'Importing...' : 'Import to RAG'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmSaveOpen(true)}
                    disabled={busyAction !== null || !isDirty}
                    className="h-7 inline-flex items-center gap-1 px-2.5 rounded-md bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-[11px] font-medium disabled:opacity-50"
                  >
                    <Save className="w-3 h-3" />
                    Save Changes
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmTrashDoc(selectedDoc)}
                    disabled={busyAction !== null}
                    className="h-7 inline-flex items-center gap-1 px-2 rounded-md border border-red-200 dark:border-red-900/70 text-[11px] font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 disabled:opacity-50"
                    title="Move to Trash"
                    aria-label="Move document to Trash"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              </div>

              <div className="p-3.5 flex-1 flex flex-col">
                <textarea
                  value={draftText}
                  onChange={(e) => setDraftText(e.target.value)}
                  className="flex-1 min-h-[280px] w-full p-3 rounded-md bg-white dark:bg-[#071836] border border-[#D4D8E0] dark:border-[#1B417D] text-xs leading-relaxed text-slate-900 dark:text-slate-100 font-sans focus:outline-none focus:border-[#2563EB] resize-y"
                  placeholder="Document text content..."
                />
              </div>
            </>
          )}
        </div>
      </div>

      {/* Create New Doc Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 bg-[#041028]/70 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] rounded-lg max-w-md w-full p-5 shadow-xl">
            <div className="flex items-center justify-between pb-3 border-b border-[#D4D8E0] dark:border-[#1B417D]">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Create Google Doc</h3>
              <button
                onClick={() => setShowCreateModal(false)}
                className="text-slate-400 hover:text-slate-700 dark:hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateDoc} className="mt-3.5 space-y-3 text-xs">
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Title</label>
                <input
                  required
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="e.g., Q1 AI Capacity Plan"
                  className="w-full h-9 px-3 rounded-md bg-white dark:bg-[#071836] border border-[#D4D8E0] dark:border-[#1B417D] text-slate-900 dark:text-white focus:outline-none focus:border-[#2563EB]"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Initial Content (optional)
                </label>
                <textarea
                  rows={5}
                  value={newContent}
                  onChange={(e) => setNewContent(e.target.value)}
                  placeholder="Start typing document content..."
                  className="w-full p-2.5 rounded-md bg-white dark:bg-[#071836] border border-[#D4D8E0] dark:border-[#1B417D] text-slate-900 dark:text-white focus:outline-none focus:border-[#2563EB]"
                />
              </div>
              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="px-3.5 py-1.5 rounded-md border border-[#D4D8E0] dark:border-[#1B417D] text-slate-700 dark:text-slate-200"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busyAction === 'create'}
                  className="px-3.5 py-1.5 rounded-md bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-medium disabled:opacity-60"
                >
                  {busyAction === 'create' ? 'Creating...' : 'Create Document'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Explicit Confirmation Modal: Update / Overwrite Document Content */}
      {confirmSaveOpen && selectedDoc && (
        <div className="fixed inset-0 z-50 bg-[#041028]/70 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] rounded-lg max-w-md w-full p-5 shadow-xl">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Update Google Doc content?
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-300 mt-2 leading-relaxed">
              This will overwrite the body text of <strong className="text-slate-900 dark:text-white">"{selectedDoc.name}"</strong> in
              your Google Drive with the text currently in the editor.
            </p>
            <div className="mt-4 flex justify-end gap-2 text-xs">
              <button
                type="button"
                onClick={() => setConfirmSaveOpen(false)}
                className="px-3.5 py-1.5 rounded-md border border-[#D4D8E0] dark:border-[#1B417D] text-slate-700 dark:text-slate-200"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmSave}
                disabled={busyAction === 'save'}
                className="px-3.5 py-1.5 rounded-md bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-medium disabled:opacity-60"
              >
                {busyAction === 'save' ? 'Saving...' : 'Confirm Update'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Explicit Confirmation Modal: Move Document to Trash */}
      {confirmTrashDoc && (
        <div className="fixed inset-0 z-50 bg-[#041028]/70 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#0D254C] border border-[#D4D8E0] dark:border-[#1B417D] rounded-lg max-w-md w-full p-5 shadow-xl">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Move document to Trash?
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-300 mt-2 leading-relaxed">
              Are you sure you want to move <strong className="text-slate-900 dark:text-white">"{confirmTrashDoc.name}"</strong> to
              your Google Drive Trash? You can restore it later from Drive Trash before permanent deletion.
            </p>
            <div className="mt-4 flex justify-end gap-2 text-xs">
              <button
                type="button"
                onClick={() => setConfirmTrashDoc(null)}
                className="px-3.5 py-1.5 rounded-md border border-[#D4D8E0] dark:border-[#1B417D] text-slate-700 dark:text-slate-200"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmTrash}
                disabled={busyAction === 'trash'}
                className="px-3.5 py-1.5 rounded-md bg-red-600 hover:bg-red-700 text-white font-medium disabled:opacity-60"
              >
                {busyAction === 'trash' ? 'Moving...' : 'Move to Trash'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
