import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  ChevronDown,
  ChevronRight,
  Cpu,
  Database,
  FileText,
  Globe,
  Play,
  Plus,
  RefreshCw,
  Search,
  Settings2,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import { GoogleDocsWorkspace } from './GoogleDocsWorkspace';

type RagTab = 'sources' | 'ingestion' | 'retrieval';
type LegacyRagTab = RagTab | 'pipeline' | 'config' | 'corpus' | 'gdocs';

interface RagKnowledgeModuleProps {
  initialTab?: LegacyRagTab;
}

function mapInitialTab(tab?: LegacyRagTab): RagTab {
  if (tab === 'config' || tab === 'ingestion') return 'ingestion';
  if (tab === 'pipeline' || tab === 'retrieval') return 'retrieval';
  return 'sources';
}

export const RagKnowledgeModule: React.FC<RagKnowledgeModuleProps> = ({ initialTab = 'sources' }) => {
  const [activeTab, setActiveTab] = useState<RagTab>(() => mapInitialTab(initialTab));
  const [sourceSubView, setSourceSubView] = useState<'files' | 'external' | 'gdocs'>(
    initialTab === 'gdocs' ? 'gdocs' : 'files'
  );
  const [showAdvanced, setShowAdvanced] = useState(false);

  const [overview, setOverview] = useState<any>(null);
  const [pipelineOverview, setPipelineOverview] = useState<any>(null);
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Tab 1: Knowledge Sources (Files, Internal Docs, External URL)
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);
  const [busyUpload, setBusyUpload] = useState(false);
  const [uploadMeta, setUploadMeta] = useState({
    sourceType: 'external' as 'external' | 'internal',
    sourceName: '',
    category: 'External Intelligence',
    visibility: 'public' as 'public' | 'internal',
  });
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [docForm, setDocForm] = useState({
    title: '',
    category: 'Platform Policy',
    visibility: 'public',
    sourceRef: '',
    content: '',
  });
  const [extForm, setExtForm] = useState({
    name: '',
    category: 'External Intelligence',
    visibility: 'public',
    endpointUrl: '',
    inlineContent: '',
  });

  // Tab 2: Ingestion & Processing Config
  const [cfgForm, setCfgForm] = useState({
    chunkSizeChars: 480,
    chunkOverlapChars: 80,
    retrievalMode: 'hybrid' as 'hybrid' | 'bm25' | 'vector',
    topKCandidates: 10,
    finalTopK: 4,
    minScoreThreshold: 0.15,
    maxContextTokens: 1600,
    enableQueryExpansion: true,
    enableReranker: true,
    useGeminiEmbeddings: false,
  });
  const [busyReindex, setBusyReindex] = useState(false);

  // Tab 3: Retrieval & Monitoring
  const [queryText, setQueryText] = useState(
    'How does prompt caching reduce token spend and how does multi-model failover preserve SLA availability?'
  );
  const [sourceScope, setSourceScope] = useState<'all' | 'internal' | 'external'>('all');
  const [retrievalMode, setRetrievalMode] = useState<'hybrid' | 'bm25' | 'vector'>('hybrid');
  const [pipelineResult, setPipelineResult] = useState<any>(null);
  const [rawChunkResult, setRawChunkResult] = useState<any>(null);
  const [busyPipeline, setBusyPipeline] = useState(false);
  const [busyChunks, setBusyChunks] = useState(false);

  useEffect(() => {
    setActiveTab(mapInitialTab(initialTab));
    if (initialTab === 'gdocs') setSourceSubView('gdocs');
  }, [initialTab]);

  const load = async () => {
    const [ov, pov] = await Promise.all([
      apiFetch<any>('/rag/overview'),
      apiFetch<any>('/rag/pipeline/overview'),
    ]);
    setOverview(ov);
    setPipelineOverview(pov);
    if (pov?.config) {
      setCfgForm({
        chunkSizeChars: pov.config.chunk_size_chars,
        chunkOverlapChars: pov.config.chunk_overlap_chars,
        retrievalMode: pov.config.retrieval_mode,
        topKCandidates: pov.config.top_k_candidates,
        finalTopK: pov.config.final_top_k,
        minScoreThreshold: pov.config.min_score_threshold,
        maxContextTokens: pov.config.max_context_tokens,
        enableQueryExpansion: Boolean(pov.config.enable_query_expansion),
        enableReranker: Boolean(pov.config.enable_reranker),
        useGeminiEmbeddings: Boolean(pov.config.use_gemini_embeddings),
      });
      setRetrievalMode(pov.config.retrieval_mode);
    }
  };

  useEffect(() => {
    load().catch(() => {});
  }, []);

  const readFileAsBase64 = (file: File): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const result = typeof reader.result === 'string' ? reader.result : '';
        const commaIdx = result.indexOf(',');
        resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
      };
      reader.onerror = () => reject(new Error(`Failed to read file "${file.name}".`));
      reader.readAsDataURL(file);
    });

  const handleQueueFiles = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const incoming = Array.from(fileList);
    setSelectedFiles((prev) => {
      const seen = new Set(prev.map((f) => `${f.name}:${f.size}`));
      const merged = [...prev];
      for (const f of incoming) {
        if (!seen.has(`${f.name}:${f.size}`)) merged.push(f);
      }
      return merged;
    });
  };

  const handleUploadSelectedFiles = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedFiles.length === 0) return;
    setBusyUpload(true);
    setBanner(null);
    try {
      let totalChunks = 0;
      for (const file of selectedFiles) {
        const contentBase64 = await readFileAsBase64(file);
        const res = await apiFetch<any>('/rag/upload', {
          method: 'POST',
          body: JSON.stringify({
            fileName: file.name,
            mimeType: file.type || undefined,
            contentBase64,
            sourceType: uploadMeta.sourceType,
            sourceName: uploadMeta.sourceName.trim() || undefined,
            category: uploadMeta.category.trim() || undefined,
            visibility: uploadMeta.visibility,
          }),
        });
        totalChunks += Number(res.chunksCreated || 0);
      }
      const count = selectedFiles.length;
      setSelectedFiles([]);
      if (fileInputRef.current) fileInputRef.current.value = '';
      setBanner({ type: 'ok', text: `Uploaded and indexed ${count} file(s) into ${totalChunks} chunk(s).` });
      await load();
    } catch (err: any) {
      setBanner({ type: 'err', text: err?.message || 'File upload ingestion failed.' });
    } finally {
      setBusyUpload(false);
    }
  };

  const handleIngestInternalDoc = async (e: React.FormEvent) => {
    e.preventDefault();
    setBanner(null);
    try {
      const res = await apiFetch<any>('/rag/documents', {
        method: 'POST',
        body: JSON.stringify({ ...docForm, sourceType: 'internal' }),
      });
      setDocForm({ title: '', category: 'Platform Policy', visibility: 'public', sourceRef: '', content: '' });
      setBanner({ type: 'ok', text: `Indexed internal document (${res.chunksCreated} chunks).` });
      await load();
    } catch (err: any) {
      setBanner({ type: 'err', text: err?.message || 'Document ingestion failed.' });
    }
  };

  const handleSyncExternal = async (e: React.FormEvent) => {
    e.preventDefault();
    setBanner(null);
    try {
      const res = await apiFetch<any>('/rag/external-sources', {
        method: 'POST',
        body: JSON.stringify(extForm),
      });
      setExtForm({ name: '', category: 'External Intelligence', visibility: 'public', endpointUrl: '', inlineContent: '' });
      setBanner({ type: 'ok', text: `Synced external source (${res.chunksCreated} chunks).` });
      await load();
    } catch (err: any) {
      setBanner({ type: 'err', text: err?.message || 'External source sync failed.' });
    }
  };

  const handleDeleteDocument = async (id: string, title: string) => {
    setBanner(null);
    try {
      await apiFetch(`/rag/documents/${id}`, { method: 'DELETE' });
      setBanner({ type: 'ok', text: `Removed "${title}" and its indexed chunks.` });
      await load();
    } catch (err: any) {
      setBanner({ type: 'err', text: err?.message || 'Failed to delete document.' });
    }
  };

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setBanner(null);
    try {
      await apiFetch('/rag/pipeline/config', {
        method: 'PUT',
        body: JSON.stringify(cfgForm),
      });
      setBanner({ type: 'ok', text: 'Ingestion and retrieval settings saved.' });
      await load();
    } catch (err: any) {
      setBanner({ type: 'err', text: err?.message || 'Failed to save configuration.' });
    }
  };

  const handleReindexCorpus = async () => {
    setBusyReindex(true);
    setBanner(null);
    try {
      const res = await apiFetch<any>('/rag/pipeline/reindex', {
        method: 'POST',
        body: JSON.stringify({
          chunkSizeChars: cfgForm.chunkSizeChars,
          chunkOverlapChars: cfgForm.chunkOverlapChars,
          useGeminiEmbeddings: cfgForm.useGeminiEmbeddings,
        }),
      });
      setBanner({
        type: 'ok',
        text: `Re-indexed ${res.documentsProcessed} document(s) into ${res.totalChunks} chunk(s).`,
      });
      await load();
    } catch (err: any) {
      setBanner({ type: 'err', text: err?.message || 'Re-indexing failed.' });
    } finally {
      setBusyReindex(false);
    }
  };

  const handleRunPipeline = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!queryText.trim()) return;
    setBusyPipeline(true);
    setBanner(null);
    setRawChunkResult(null);
    try {
      const res = await apiFetch('/rag/pipeline/run', {
        method: 'POST',
        body: JSON.stringify({ query: queryText, sourceScope, retrievalMode }),
      });
      setPipelineResult(res);
      await load();
    } catch (err: any) {
      setBanner({ type: 'err', text: err?.message || 'Pipeline execution failed.' });
    } finally {
      setBusyPipeline(false);
    }
  };

  const handleInspectChunks = async () => {
    if (!queryText.trim()) return;
    setBusyChunks(true);
    setBanner(null);
    try {
      const res = await apiFetch('/rag/query', {
        method: 'POST',
        body: JSON.stringify({ query: queryText, sourceScope, limit: 6 }),
      });
      setRawChunkResult(res);
      await load();
    } catch (err: any) {
      setBanner({ type: 'err', text: err?.message || 'Search failed.' });
    } finally {
      setBusyChunks(false);
    }
  };

  if (!overview || !pipelineOverview) {
    return (
      <div className="h-64 bg-white dark:bg-[#1B1836] border border-[#E6E4F0] dark:border-[#2C2854] rounded-lg animate-pulse" />
    );
  }

  const embStats = pipelineOverview.embeddingStats || {};
  const runMetrics = pipelineOverview.metrics || {};

  return (
    <div className="space-y-3">
      {/* Compact 4-KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
        <div className="bg-white dark:bg-[#1B1836] border border-[#E6E4F0] dark:border-[#2C2854] rounded-lg px-3.5 py-2.5">
          <p className="text-[11px] text-slate-500 dark:text-slate-400">Indexed Documents</p>
          <p className="text-lg font-bold tabular-nums text-slate-900 dark:text-white mt-0.5">
            {(overview.documents || []).length}
          </p>
          <p className="text-[10.5px] text-slate-500 dark:text-slate-400">
            {(overview.sources || []).length} connected source(s)
          </p>
        </div>
        <div className="bg-white dark:bg-[#1B1836] border border-[#E6E4F0] dark:border-[#2C2854] rounded-lg px-3.5 py-2.5">
          <p className="text-[11px] text-slate-500 dark:text-slate-400">Embedded Chunks</p>
          <p className="text-lg font-bold tabular-nums text-slate-900 dark:text-white mt-0.5">
            {embStats.embedded_chunks ?? overview.stats?.total_chunks ?? 0}
            <span className="text-xs font-normal text-slate-400">/{overview.stats?.total_chunks || 0}</span>
          </p>
          <p className="text-[10.5px] text-slate-500 dark:text-slate-400">
            Internal {overview.stats?.internal_chunks || 0} · External {overview.stats?.external_chunks || 0}
          </p>
        </div>
        <div className="bg-white dark:bg-[#1B1836] border border-[#E6E4F0] dark:border-[#2C2854] rounded-lg px-3.5 py-2.5">
          <p className="text-[11px] text-slate-500 dark:text-slate-400">RAG Groundedness</p>
          <p className="text-lg font-bold tabular-nums text-[#6355F6] dark:text-[#A8A0FC] mt-0.5">
            {runMetrics.total_runs > 0 ? `${runMetrics.avg_groundedness_pct}%` : 'Ready'}
          </p>
          <p className="text-[10.5px] text-slate-500 dark:text-slate-400">
            {runMetrics.total_runs || 0} pipeline run(s)
          </p>
        </div>
        <div className="bg-white dark:bg-[#1B1836] border border-[#E6E4F0] dark:border-[#2C2854] rounded-lg px-3.5 py-2.5">
          <p className="text-[11px] text-slate-500 dark:text-slate-400">Retrieval Strategy</p>
          <p className="text-lg font-bold uppercase text-slate-900 dark:text-white mt-0.5">
            {pipelineOverview.config?.retrieval_mode || 'hybrid'}
          </p>
          <p className="text-[10.5px] text-slate-500 dark:text-slate-400">
            Avg latency {runMetrics.avg_latency_ms || 0}ms
          </p>
        </div>
      </div>

      {/* Strictly 3 Main Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-white dark:bg-[#1B1836] border border-[#E6E4F0] dark:border-[#2C2854] rounded-lg px-2.5 py-2">
        <div className="flex flex-wrap gap-1">
          {(
            [
              { id: 'sources', label: 'Knowledge Sources', icon: Database },
              { id: 'ingestion', label: 'Ingestion & Processing', icon: Settings2 },
              { id: 'retrieval', label: 'Retrieval & Monitoring', icon: Activity },
            ] as Array<{ id: RagTab; label: string; icon: any }>
          ).map((t) => {
            const Icon = t.icon;
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                  active
                    ? 'bg-[#6355F6] text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#242046]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {t.label}
              </button>
            );
          })}
        </div>
        <button
          type="button"
          onClick={() => load().catch(() => {})}
          className="h-7 inline-flex items-center gap-1 px-2.5 rounded-md border border-[#E6E4F0] dark:border-[#2C2854] text-[11px] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#242046]"
        >
          <RefreshCw className="w-3 h-3" />
          Refresh
        </button>
      </div>

      {banner && (
        <div
          className={`px-3.5 py-2 rounded-lg border text-xs flex items-center justify-between gap-2 ${
            banner.type === 'ok'
              ? 'bg-blue-50 dark:bg-blue-950/40 border-blue-200 dark:border-blue-800/60 text-blue-800 dark:text-blue-200'
              : 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-800/60 text-red-700 dark:text-red-300'
          }`}
        >
          <span>{banner.text}</span>
          <button onClick={() => setBanner(null)} className="underline text-[11px]">
            Dismiss
          </button>
        </div>
      )}

      {/* TAB 1: KNOWLEDGE SOURCES */}
      {activeTab === 'sources' && (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-1.5">
            {[
              { id: 'files', label: 'Upload Documents', icon: Upload },
              { id: 'external', label: 'Connect External Source', icon: Globe },
              { id: 'gdocs', label: 'Google Docs Integration', icon: FileText },
            ].map((s) => {
              const Icon = s.icon;
              const active = sourceSubView === s.id;
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setSourceSubView(s.id as any)}
                  className={`h-8 inline-flex items-center gap-1.5 px-3 rounded-md border text-xs font-medium transition-colors ${
                    active
                      ? 'bg-[#F2F0FD] dark:bg-[#242046] border-[#6355F6] text-[#6355F6] dark:text-[#A8A0FC]'
                      : 'bg-white dark:bg-[#1B1836] border-[#E6E4F0] dark:border-[#2C2854] text-slate-700 dark:text-slate-300 hover:border-[#6355F6]/60'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {s.label}
                </button>
              );
            })}
          </div>

          {sourceSubView === 'files' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
              <div className="lg:col-span-6 bg-white dark:bg-[#1B1836] border border-[#E6E4F0] dark:border-[#2C2854] rounded-lg p-3.5 space-y-3">
                <h3 className="text-xs font-semibold text-slate-900 dark:text-white">
                  Upload Files (.md, .txt, .csv, .json, .pdf)
                </h3>
                <form onSubmit={handleUploadSelectedFiles} className="space-y-2.5 text-xs">
                  <div
                    onDragOver={(e) => {
                      e.preventDefault();
                      setIsDraggingFiles(true);
                    }}
                    onDragLeave={() => setIsDraggingFiles(false)}
                    onDrop={(e) => {
                      e.preventDefault();
                      setIsDraggingFiles(false);
                      handleQueueFiles(e.dataTransfer.files);
                    }}
                    onClick={() => fileInputRef.current?.click()}
                    className={`cursor-pointer border border-dashed rounded-md p-5 text-center transition-colors ${
                      isDraggingFiles
                        ? 'border-[#6355F6] bg-blue-50/70 dark:bg-blue-950/40'
                        : 'border-[#C4CAD4] dark:border-[#363169] bg-slate-50 dark:bg-[#14122B] hover:border-[#6355F6]'
                    }`}
                  >
                    <input
                      ref={fileInputRef}
                      type="file"
                      multiple
                      accept=".txt,.md,.markdown,.csv,.tsv,.json,.html,.htm,.xml,.log,.yaml,.yml,.pdf"
                      onChange={(e) => handleQueueFiles(e.target.files)}
                      className="hidden"
                    />
                    <Upload className="w-5 h-5 mx-auto mb-1.5 text-[#6355F6] dark:text-[#A8A0FC]" />
                    <p className="font-medium text-slate-900 dark:text-white">
                      Drop files here or click to browse
                    </p>
                    <p className="text-[10.5px] text-slate-500 dark:text-slate-400 mt-0.5">
                      Up to 2 MB per file · Automatically extracted, chunked, and embedded
                    </p>
                  </div>

                  {selectedFiles.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {selectedFiles.map((f, idx) => (
                        <span
                          key={`${f.name}-${idx}`}
                          className="inline-flex items-center gap-1.5 px-2 py-1 rounded bg-slate-100 dark:bg-[#131129] text-[11px] font-mono"
                        >
                          {f.name}
                          <button
                            type="button"
                            onClick={() => setSelectedFiles((prev) => prev.filter((_, i) => i !== idx))}
                            className="text-slate-400 hover:text-red-500"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-2">
                    <select
                      value={uploadMeta.sourceType}
                      onChange={(e) => setUploadMeta({ ...uploadMeta, sourceType: e.target.value as any })}
                      className="h-8 px-2.5 rounded-md bg-white dark:bg-[#14122B] border border-[#E6E4F0] dark:border-[#2C2854]"
                    >
                      <option value="external">External Source</option>
                      <option value="internal">Internal Document</option>
                    </select>
                    <select
                      value={uploadMeta.visibility}
                      onChange={(e) => setUploadMeta({ ...uploadMeta, visibility: e.target.value as any })}
                      className="h-8 px-2.5 rounded-md bg-white dark:bg-[#14122B] border border-[#E6E4F0] dark:border-[#2C2854]"
                    >
                      <option value="public">Public (Customers + Staff)</option>
                      <option value="internal">Internal (Staff Only)</option>
                    </select>
                  </div>

                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={busyUpload || selectedFiles.length === 0}
                      className="h-8 px-4 rounded-md bg-[#6355F6] hover:bg-[#5143E0] text-white font-medium disabled:opacity-50"
                    >
                      {busyUpload ? 'Uploading...' : 'Upload & Index'}
                    </button>
                  </div>
                </form>
              </div>

              <div className="lg:col-span-6 bg-white dark:bg-[#1B1836] border border-[#E6E4F0] dark:border-[#2C2854] rounded-lg p-3.5 space-y-2.5">
                <h3 className="text-xs font-semibold text-slate-900 dark:text-white">
                  Paste Internal Policy / Document
                </h3>
                <form onSubmit={handleIngestInternalDoc} className="space-y-2 text-xs">
                  <input
                    required
                    value={docForm.title}
                    onChange={(e) => setDocForm({ ...docForm, title: e.target.value })}
                    placeholder="Document title"
                    className="w-full h-8 px-2.5 rounded-md bg-white dark:bg-[#14122B] border border-[#E6E4F0] dark:border-[#2C2854]"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      value={docForm.visibility}
                      onChange={(e) => setDocForm({ ...docForm, visibility: e.target.value })}
                      className="h-8 px-2.5 rounded-md bg-white dark:bg-[#14122B] border border-[#E6E4F0] dark:border-[#2C2854]"
                    >
                      <option value="public">Public (Customers + Staff)</option>
                      <option value="internal">Internal (Staff Only)</option>
                    </select>
                    <input
                      value={docForm.sourceRef}
                      onChange={(e) => setDocForm({ ...docForm, sourceRef: e.target.value })}
                      placeholder="docs/ref.md"
                      className="h-8 px-2.5 rounded-md bg-white dark:bg-[#14122B] border border-[#E6E4F0] dark:border-[#2C2854] font-mono"
                    />
                  </div>
                  <textarea
                    required
                    rows={4}
                    value={docForm.content}
                    onChange={(e) => setDocForm({ ...docForm, content: e.target.value })}
                    placeholder="Paste documentation or policy content..."
                    className="w-full p-2.5 rounded-md bg-white dark:bg-[#14122B] border border-[#E6E4F0] dark:border-[#2C2854]"
                  />
                  <div className="flex justify-end">
                    <button
                      type="submit"
                      className="h-8 inline-flex items-center gap-1 px-4 rounded-md bg-[#6355F6] hover:bg-[#5143E0] text-white font-medium"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Index Document
                    </button>
                  </div>
                </form>
              </div>
            </div>
          )}

          {sourceSubView === 'external' && (
            <div className="bg-white dark:bg-[#1B1836] border border-[#E6E4F0] dark:border-[#2C2854] rounded-lg p-3.5 space-y-2.5">
              <h3 className="text-xs font-semibold text-slate-900 dark:text-white">
                Connect External Knowledge Source
              </h3>
              <form onSubmit={handleSyncExternal} className="space-y-2.5 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <input
                    required
                    value={extForm.name}
                    onChange={(e) => setExtForm({ ...extForm, name: e.target.value })}
                    placeholder="Source name"
                    className="h-8 px-2.5 rounded-md bg-white dark:bg-[#14122B] border border-[#E6E4F0] dark:border-[#2C2854]"
                  />
                  <input
                    value={extForm.endpointUrl}
                    onChange={(e) => setExtForm({ ...extForm, endpointUrl: e.target.value })}
                    placeholder="https://example.com/docs"
                    className="h-8 px-2.5 rounded-md bg-white dark:bg-[#14122B] border border-[#E6E4F0] dark:border-[#2C2854] font-mono"
                  />
                  <select
                    value={extForm.visibility}
                    onChange={(e) => setExtForm({ ...extForm, visibility: e.target.value })}
                    className="h-8 px-2.5 rounded-md bg-white dark:bg-[#14122B] border border-[#E6E4F0] dark:border-[#2C2854]"
                  >
                    <option value="public">Public (Customers + Staff)</option>
                    <option value="internal">Internal (Staff Only)</option>
                  </select>
                </div>
                <textarea
                  rows={3}
                  value={extForm.inlineContent}
                  onChange={(e) => setExtForm({ ...extForm, inlineContent: e.target.value })}
                  placeholder="Optional inline content to index immediately..."
                  className="w-full p-2.5 rounded-md bg-white dark:bg-[#14122B] border border-[#E6E4F0] dark:border-[#2C2854]"
                />
                <div className="flex justify-end">
                  <button
                    type="submit"
                    className="h-8 px-4 rounded-md bg-[#6355F6] hover:bg-[#5143E0] text-white font-medium"
                  >
                    Validate &amp; Sync Source
                  </button>
                </div>
              </form>
            </div>
          )}

          {sourceSubView === 'gdocs' && (
            <GoogleDocsWorkspace compact onImportedToRag={() => load().catch(() => {})} />
          )}

          {/* Indexed Documents & Permissions Table */}
          <div className="bg-white dark:bg-[#1B1836] border border-[#E6E4F0] dark:border-[#2C2854] rounded-lg overflow-hidden">
            <div className="px-3.5 py-2.5 border-b border-[#E6E4F0] dark:border-[#2C2854] flex items-center justify-between">
              <h3 className="text-xs font-semibold text-slate-900 dark:text-white">
                Indexed Documents &amp; Access Permissions
              </h3>
              <span className="text-[10.5px] text-slate-500 dark:text-slate-400">
                {(overview.documents || []).length} total
              </span>
            </div>
            <div className="overflow-x-auto max-h-80 overflow-y-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[#E6E4F0] dark:border-[#2C2854] bg-slate-50/70 dark:bg-[#131129] text-[11px] text-slate-500 dark:text-slate-400">
                    <th className="py-2 px-3 font-medium">Document</th>
                    <th className="py-2 px-3 font-medium">Source</th>
                    <th className="py-2 px-3 font-medium">Access</th>
                    <th className="py-2 px-3 font-medium text-right">Chunks</th>
                    <th className="py-2 px-3 font-medium text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-[#242046]">
                  {(overview.documents || []).map((d: any) => (
                    <tr key={d.id}>
                      <td className="py-2 px-3">
                        <p className="font-medium text-slate-900 dark:text-white">{d.title}</p>
                        <p className="font-mono text-[10.5px] text-slate-500 dark:text-slate-400">{d.source_ref}</p>
                      </td>
                      <td className="py-2 px-3 font-mono text-[11px] text-slate-600 dark:text-slate-300">
                        {d.source_type}
                      </td>
                      <td className="py-2 px-3 text-[11px] text-slate-600 dark:text-slate-300">
                        {d.visibility === 'internal' ? 'Staff Only' : 'Public'}
                      </td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums">{d.chunk_count}</td>
                      <td className="py-2 px-3 text-right">
                        <button
                          type="button"
                          onClick={() => handleDeleteDocument(d.id, d.title)}
                          title="Delete document"
                          className="p-1 text-slate-400 hover:text-red-600 dark:hover:text-red-400 rounded"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: INGESTION & PROCESSING (Secondary settings tucked inside expandable Advanced Settings) */}
      {activeTab === 'ingestion' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
          <div className="lg:col-span-8 bg-white dark:bg-[#1B1836] border border-[#E6E4F0] dark:border-[#2C2854] rounded-lg p-3.5 space-y-3">
            <h3 className="text-xs font-semibold text-slate-900 dark:text-white">
              Chunking, Embedding &amp; Vector Indexing
            </h3>
            <form onSubmit={handleSaveConfig} className="space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-slate-600 dark:text-slate-300 mb-1">Chunk Size (chars)</label>
                  <input
                    type="number"
                    min={180}
                    max={2000}
                    value={cfgForm.chunkSizeChars}
                    onChange={(e) => setCfgForm({ ...cfgForm, chunkSizeChars: Number(e.target.value) })}
                    className="w-full h-8 px-2.5 rounded-md border border-[#E6E4F0] dark:border-[#2C2854] bg-white dark:bg-[#14122B] font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-slate-600 dark:text-slate-300 mb-1">Chunk Overlap (chars)</label>
                  <input
                    type="number"
                    min={0}
                    max={400}
                    value={cfgForm.chunkOverlapChars}
                    onChange={(e) => setCfgForm({ ...cfgForm, chunkOverlapChars: Number(e.target.value) })}
                    className="w-full h-8 px-2.5 rounded-md border border-[#E6E4F0] dark:border-[#2C2854] bg-white dark:bg-[#14122B] font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-slate-600 dark:text-slate-300 mb-1">Retrieval Mode</label>
                  <select
                    value={cfgForm.retrievalMode}
                    onChange={(e) => setCfgForm({ ...cfgForm, retrievalMode: e.target.value as any })}
                    className="w-full h-8 px-2.5 rounded-md border border-[#E6E4F0] dark:border-[#2C2854] bg-white dark:bg-[#14122B]"
                  >
                    <option value="hybrid">Hybrid (BM25 + Vector)</option>
                    <option value="bm25">BM25 Lexical Only</option>
                    <option value="vector">Dense Vector Only</option>
                  </select>
                </div>
              </div>

              {/* Expandable Advanced Settings */}
              <div className="border border-[#E6E4F0] dark:border-[#2C2854] rounded-md overflow-hidden">
                <button
                  type="button"
                  onClick={() => setShowAdvanced((prev) => !prev)}
                  className="w-full px-3 py-2 flex items-center justify-between text-[11.5px] font-medium text-slate-700 dark:text-slate-200 bg-slate-50/70 dark:bg-[#131129]"
                >
                  <span className="inline-flex items-center gap-1.5">
                    {showAdvanced ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                    Advanced Settings
                  </span>
                  <span className="text-[10.5px] text-slate-400">Top-K, thresholds, reranker &amp; embeddings</span>
                </button>
                {showAdvanced && (
                  <div className="p-3 space-y-3 border-t border-[#E6E4F0] dark:border-[#2C2854]">
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      <div>
                        <label className="block text-[11px] text-slate-600 dark:text-slate-300 mb-1">Top-K Candidates</label>
                        <input
                          type="number"
                          min={2}
                          max={30}
                          value={cfgForm.topKCandidates}
                          onChange={(e) => setCfgForm({ ...cfgForm, topKCandidates: Number(e.target.value) })}
                          className="w-full h-8 px-2 rounded-md border border-[#E6E4F0] dark:border-[#2C2854] bg-white dark:bg-[#14122B] font-mono tabular-nums"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-600 dark:text-slate-300 mb-1">Final Top-K</label>
                        <input
                          type="number"
                          min={1}
                          max={12}
                          value={cfgForm.finalTopK}
                          onChange={(e) => setCfgForm({ ...cfgForm, finalTopK: Number(e.target.value) })}
                          className="w-full h-8 px-2 rounded-md border border-[#E6E4F0] dark:border-[#2C2854] bg-white dark:bg-[#14122B] font-mono tabular-nums"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-600 dark:text-slate-300 mb-1">Min Score</label>
                        <input
                          type="number"
                          step="0.05"
                          min={0}
                          max={5}
                          value={cfgForm.minScoreThreshold}
                          onChange={(e) => setCfgForm({ ...cfgForm, minScoreThreshold: Number(e.target.value) })}
                          className="w-full h-8 px-2 rounded-md border border-[#E6E4F0] dark:border-[#2C2854] bg-white dark:bg-[#14122B] font-mono tabular-nums"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-600 dark:text-slate-300 mb-1">Max Tokens</label>
                        <input
                          type="number"
                          step="100"
                          min={200}
                          max={8000}
                          value={cfgForm.maxContextTokens}
                          onChange={(e) => setCfgForm({ ...cfgForm, maxContextTokens: Number(e.target.value) })}
                          className="w-full h-8 px-2 rounded-md border border-[#E6E4F0] dark:border-[#2C2854] bg-white dark:bg-[#14122B] font-mono tabular-nums"
                        />
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-4 text-[11.5px]">
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={cfgForm.enableQueryExpansion}
                          onChange={(e) => setCfgForm({ ...cfgForm, enableQueryExpansion: e.target.checked })}
                        />
                        Query expansion
                      </label>
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={cfgForm.enableReranker}
                          onChange={(e) => setCfgForm({ ...cfgForm, enableReranker: e.target.checked })}
                        />
                        Cross-signal reranker
                      </label>
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={cfgForm.useGeminiEmbeddings}
                          onChange={(e) => setCfgForm({ ...cfgForm, useGeminiEmbeddings: e.target.checked })}
                        />
                        Cloud embedding model
                      </label>
                    </div>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="submit"
                  className="h-8 px-4 rounded-md bg-[#0B2545] dark:bg-[#6355F6] text-white font-medium hover:bg-[#133660] dark:hover:bg-[#5143E0]"
                >
                  Save Settings
                </button>
                <button
                  type="button"
                  disabled={busyReindex}
                  onClick={handleReindexCorpus}
                  className="h-8 inline-flex items-center gap-1.5 px-4 rounded-md border border-[#E6E4F0] dark:border-[#2C2854] text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-[#242046] font-medium disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${busyReindex ? 'animate-spin' : ''}`} />
                  {busyReindex ? 'Re-indexing...' : 'Re-index All Documents'}
                </button>
              </div>
            </form>
          </div>

          <div className="lg:col-span-4 bg-white dark:bg-[#1B1836] border border-[#E6E4F0] dark:border-[#2C2854] rounded-lg p-3.5 space-y-2 text-xs">
            <h4 className="font-semibold text-slate-900 dark:text-white inline-flex items-center gap-1.5">
              <Cpu className="w-3.5 h-3.5 text-[#6355F6] dark:text-[#A8A0FC]" />
              Ingestion Status
            </h4>
            <div className="divide-y divide-slate-100 dark:divide-[#242046]">
              <div className="flex justify-between py-2">
                <span className="text-slate-500 dark:text-slate-400">Total Chunks</span>
                <span className="font-mono tabular-nums font-semibold">{embStats.total_chunks || 0}</span>
              </div>
              <div className="flex justify-between py-2">
                <span className="text-slate-500 dark:text-slate-400">Vector Indexed</span>
                <span className="font-mono tabular-nums font-semibold">{embStats.embedded_chunks || 0}</span>
              </div>
              <div className="flex justify-between py-2">
                <span className="text-slate-500 dark:text-slate-400">Local Projections</span>
                <span className="font-mono tabular-nums">{embStats.local_vectors || 0}</span>
              </div>
              <div className="flex justify-between py-2">
                <span className="text-slate-500 dark:text-slate-400">Failover Runs</span>
                <span className="font-mono tabular-nums">{runMetrics.failover_runs || 0}</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: RETRIEVAL & MONITORING */}
      {activeTab === 'retrieval' && (
        <div className="space-y-3">
          <div className="bg-white dark:bg-[#1B1836] border border-[#E6E4F0] dark:border-[#2C2854] rounded-lg p-3.5 space-y-3">
            <h3 className="text-xs font-semibold text-slate-900 dark:text-white">
              Search Testing, Strategy &amp; Cited Retrieval
            </h3>
            <form onSubmit={handleRunPipeline} className="flex flex-wrap gap-2 text-xs">
              <select
                value={sourceScope}
                onChange={(e) => setSourceScope(e.target.value as any)}
                className="h-8 px-2.5 rounded-md border border-[#E6E4F0] dark:border-[#2C2854] bg-white dark:bg-[#14122B]"
              >
                <option value="all">All Sources</option>
                <option value="internal">Internal Only</option>
                <option value="external">External Only</option>
              </select>
              <select
                value={retrievalMode}
                onChange={(e) => setRetrievalMode(e.target.value as any)}
                className="h-8 px-2.5 rounded-md border border-[#E6E4F0] dark:border-[#2C2854] bg-white dark:bg-[#14122B]"
              >
                <option value="hybrid">Hybrid (BM25 + Vector)</option>
                <option value="bm25">BM25 Only</option>
                <option value="vector">Vector Only</option>
              </select>
              <input
                value={queryText}
                onChange={(e) => setQueryText(e.target.value)}
                placeholder="Enter a test query..."
                className="flex-1 min-w-[220px] h-8 px-3 rounded-md border border-[#E6E4F0] dark:border-[#2C2854] bg-white dark:bg-[#14122B]"
              />
              <button
                type="button"
                disabled={busyChunks}
                onClick={handleInspectChunks}
                className="h-8 inline-flex items-center gap-1 px-3 rounded-md border border-[#E6E4F0] dark:border-[#2C2854] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#242046]"
              >
                <Search className="w-3.5 h-3.5" />
                {busyChunks ? 'Searching...' : 'Test Chunks'}
              </button>
              <button
                type="submit"
                disabled={busyPipeline}
                className="h-8 inline-flex items-center gap-1 px-3.5 rounded-md bg-[#6355F6] hover:bg-[#5143E0] text-white font-medium disabled:opacity-50"
              >
                <Play className="w-3.5 h-3.5" />
                {busyPipeline ? 'Running...' : 'Run Pipeline'}
              </button>
            </form>

            {pipelineResult && (
              <div className="p-3 rounded-md bg-slate-50 dark:bg-[#131129] border border-[#E6E4F0] dark:border-[#2C2854] space-y-2 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                  <span className="font-semibold text-slate-900 dark:text-white">
                    Grounded Answer ({pipelineResult.groundednessScore ?? pipelineResult.groundedness_score ?? 0}% accuracy)
                  </span>
                  <span className="font-mono tabular-nums">{pipelineResult.totalLatencyMs || 0}ms</span>
                </div>
                <p className="text-slate-800 dark:text-slate-200 whitespace-pre-wrap leading-relaxed">
                  {pipelineResult.answer}
                </p>
                {(pipelineResult.citations || pipelineResult.retrievedChunks || []).length > 0 && (
                  <div className="pt-2 border-t border-[#E6E4F0] dark:border-[#2C2854] flex flex-wrap gap-2 text-[10.5px]">
                    {(pipelineResult.citations || pipelineResult.retrievedChunks || []).map((c: any, idx: number) => (
                      <span key={idx} className="font-mono text-[#6355F6] dark:text-[#A8A0FC]">
                        [{idx + 1}] {c.title || c.documentTitle || 'Source'}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            )}

            {rawChunkResult && (
              <div className="space-y-1.5 text-xs">
                {(rawChunkResult.chunks || rawChunkResult.results || []).map((ch: any, idx: number) => (
                  <div
                    key={idx}
                    className="p-2.5 rounded-md bg-slate-50 dark:bg-[#131129] border border-[#E6E4F0] dark:border-[#2C2854]"
                  >
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-semibold text-slate-900 dark:text-white">{ch.title}</span>
                      <span className="font-mono text-slate-500 dark:text-slate-400">
                        {ch.sourceType || ch.source_type} · score {Number(ch.score || 0).toFixed(2)}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-1 line-clamp-2">
                      {ch.content || ch.snippet}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Pipeline History & Audit Log */}
          <div className="bg-white dark:bg-[#1B1836] border border-[#E6E4F0] dark:border-[#2C2854] rounded-lg overflow-hidden">
            <div className="px-3.5 py-2.5 border-b border-[#E6E4F0] dark:border-[#2C2854]">
              <h3 className="text-xs font-semibold text-slate-900 dark:text-white">
                Pipeline Execution History &amp; Audit Logs
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[#E6E4F0] dark:border-[#2C2854] bg-slate-50/70 dark:bg-[#131129] text-[11px] text-slate-500 dark:text-slate-400">
                    <th className="py-2 px-3 font-medium">Query</th>
                    <th className="py-2 px-3 font-medium">Strategy</th>
                    <th className="py-2 px-3 font-medium text-right">Chunks</th>
                    <th className="py-2 px-3 font-medium text-right">Accuracy</th>
                    <th className="py-2 px-3 font-medium text-right">Latency</th>
                    <th className="py-2 px-3 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-[#242046]">
                  {(pipelineOverview.recentRuns || []).length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-6 text-center text-slate-500 dark:text-slate-400">
                        No pipeline executions logged yet.
                      </td>
                    </tr>
                  ) : (
                    (pipelineOverview.recentRuns || []).map((r: any) => (
                      <tr key={r.id}>
                        <td className="py-2 px-3 max-w-sm truncate font-medium text-slate-900 dark:text-white">
                          {r.query_text}
                        </td>
                        <td className="py-2 px-3 font-mono text-[11px] text-slate-600 dark:text-slate-300">
                          {r.retrieval_mode} · {r.source_scope}
                        </td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums">
                          {r.reranked_chunks}/{r.candidate_chunks}
                        </td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums text-[#6355F6] dark:text-[#A8A0FC] font-semibold">
                          {r.groundedness_score}%
                        </td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums">{r.total_latency_ms}ms</td>
                        <td className="py-2 px-3 font-medium text-emerald-600 dark:text-emerald-400">
                          {r.failover_triggered ? 'failover' : r.status}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
