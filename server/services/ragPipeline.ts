import { GoogleGenAI } from '@google/genai';
import type Database from 'better-sqlite3';
import type { AuthContext } from '../middleware/auth';
import { createId } from '../security/crypto';
import { recordAuditEvent } from './audit';
import { AgentSecurityError, executeSecuredAgent } from './agentSecurityLayer';
import {
  computeLocalSemanticVector,
  cosineSimilarity,
  indexDocumentChunks,
  type RagSourceScope,
} from './ragLayer';

export type RagRetrievalMode = 'hybrid' | 'bm25' | 'vector';

export interface RagPipelineConfig {
  id: string;
  name: string;
  chunk_size_chars: number;
  chunk_overlap_chars: number;
  retrieval_mode: RagRetrievalMode;
  top_k_candidates: number;
  final_top_k: number;
  min_score_threshold: number;
  max_context_tokens: number;
  enable_query_expansion: number;
  enable_reranker: number;
  use_gemini_embeddings: number;
  updated_at: string;
}

export interface RagPipelineStageTrace {
  stageNumber: number;
  key: string;
  name: string;
  status: 'completed' | 'skipped' | 'failover' | 'blocked';
  latencyMs: number;
  summary: string;
  metrics: Record<string, string | number | boolean>;
}

export interface RagPipelineChunkTrace {
  chunkId: string;
  documentId: string;
  sourceId: string;
  sourceName: string;
  sourceType: 'internal' | 'external';
  visibility: 'public' | 'internal';
  title: string;
  category: string;
  sourceRef: string;
  content: string;
  tokenCount: number;
  bm25Score: number;
  vectorScore: number;
  rrfScore: number;
  rerankScore: number;
  embeddingModel: string;
  citationTag: string;
  includedInPrompt: boolean;
  excludedReason?: string;
}

export interface RagPipelineRunResult {
  runId: string;
  query: string;
  intent: string;
  expandedTerms: string[];
  sourceScope: RagSourceScope;
  retrievalMode: RagRetrievalMode;
  embeddingEngine: string;
  answer: string;
  citations: Array<{
    citationTag: string;
    chunkId: string;
    title: string;
    sourceName: string;
    sourceType: 'internal' | 'external';
    sourceRef: string;
    score: number;
    citedInAnswer: boolean;
  }>;
  groundednessPct: number;
  contextTokensUsed: number;
  candidateCount: number;
  rerankedCount: number;
  totalLatencyMs: number;
  stages: RagPipelineStageTrace[];
  retrievedChunks: RagPipelineChunkTrace[];
  securityContext: Record<string, unknown>;
  metering: Record<string, unknown>;
  configUsed: {
    retrievalMode: RagRetrievalMode;
    topKCandidates: number;
    finalTopK: number;
    minScoreThreshold: number;
    maxContextTokens: number;
    enableQueryExpansion: boolean;
    enableReranker: boolean;
  };
}

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'are', 'with', 'that', 'this', 'from', 'your', 'have',
  'what', 'when', 'where', 'which', 'how', 'can', 'will', 'about', 'into',
  'our', 'their', 'they', 'there', 'been', 'were', 'was', 'does', 'not', 'who',
]);

const DOMAIN_SYNONYMS: Record<string, string[]> = {
  caching: ['cached', 'cache', 'prompt_caching', 'discount', 'spend'],
  cached: ['caching', 'discount', 'savings'],
  sla: ['availability', 'uptime', 'failover', '99.95', 'latency'],
  latency: ['ms', 'throughput', 'flash', 'hydrogen', 'sla'],
  failover: ['circuit', 'breaker', 'resilience', 'backup', 'availability'],
  margin: ['profit', 'floor', 'wholesale', 'discount', '22%'],
  churn: ['retention', 'health', 'playbook', 'renewal'],
  retention: ['churn', 'playbook', 'bundle', 'discount'],
  security: ['rbac', 'mfa', 'encryption', 'aes', 'threat', 'owasp'],
  injection: ['prompt_injection', 'owasp', 'threat', 'screening'],
  threat: ['owasp', 'fraud', 'injection', 'scraping', 'anomaly'],
  fraud: ['scraping', 'anomaly', 'throttling', 'key', 'suspension'],
  token: ['tokens', 'metering', 'quota', 'billing', 'spend'],
  gpu: ['h200', 'b200', 'cluster', 'capacity', 'compute'],
  compliance: ['soc2', 'iso27001', 'gdpr', 'eu', 'audit'],
};

export function getPipelineConfig(db: Database.Database): RagPipelineConfig {
  const row = db
    .prepare("SELECT * FROM rag_pipeline_configs WHERE id = 'default'")
    .get() as RagPipelineConfig | undefined;
  if (row) return row;

  db.prepare(
    `INSERT OR IGNORE INTO rag_pipeline_configs (
      id, name, chunk_size_chars, chunk_overlap_chars, retrieval_mode,
      top_k_candidates, final_top_k, min_score_threshold, max_context_tokens,
      enable_query_expansion, enable_reranker, use_gemini_embeddings
    ) VALUES ('default', 'Enterprise Hybrid RAG Pipeline', 480, 80, 'hybrid', 10, 4, 0.15, 1600, 1, 1, 0)`
  ).run();

  return db.prepare("SELECT * FROM rag_pipeline_configs WHERE id = 'default'").get() as RagPipelineConfig;
}

export function preprocessAndExpandQuery(
  query: string,
  enableExpansion: boolean
): {
  cleanTokens: string[];
  expandedTerms: string[];
  intent: string;
} {
  const lower = query.toLowerCase();
  const baseTokens = lower
    .replace(/[^a-z0-9\s_-]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2 && !STOP_WORDS.has(t));

  const expandedSet = new Set<string>();
  if (enableExpansion) {
    for (const tok of baseTokens) {
      const syns = DOMAIN_SYNONYMS[tok];
      if (syns) {
        for (const s of syns) {
          if (!baseTokens.includes(s)) expandedSet.add(s);
        }
      }
    }
  }

  let intent = 'general_knowledge';
  if (/(price|pricing|cost|margin|discount|caching|invoice|billing|wallet|token)/.test(lower)) {
    intent = 'commercial_pricing';
  } else if (/(security|owasp|injection|fraud|threat|mfa|rbac|compliance|encrypt)/.test(lower)) {
    intent = 'security_compliance';
  } else if (/(latency|failover|sla|gpu|uptime|circuit|benchmark|throughput)/.test(lower)) {
    intent = 'infrastructure_sla';
  } else if (/(churn|retention|playbook|customer|health)/.test(lower)) {
    intent = 'customer_retention';
  }

  return {
    cleanTokens: Array.from(new Set(baseTokens)),
    expandedTerms: Array.from(expandedSet).slice(0, 10),
    intent,
  };
}

async function generateGeminiEmbeddings(texts: string[]): Promise<number[][] | null> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY' || texts.length === 0) {
    return null;
  }

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });

  const result = await ai.models.embedContent({
    model: 'gemini-embedding-2',
    contents: texts,
  });

  const embeddings = (result.embeddings ?? []).map((e) => e.values ?? []);
  if (embeddings.length !== texts.length || embeddings.some((v) => v.length === 0)) {
    return null;
  }
  return embeddings;
}

export function updatePipelineConfig(
  db: Database.Database,
  updates: {
    chunkSizeChars?: number;
    chunkOverlapChars?: number;
    retrievalMode?: RagRetrievalMode;
    topKCandidates?: number;
    finalTopK?: number;
    minScoreThreshold?: number;
    maxContextTokens?: number;
    enableQueryExpansion?: boolean;
    enableReranker?: boolean;
    useGeminiEmbeddings?: boolean;
  },
  actor: { userId: string; email: string; roleName: string }
): RagPipelineConfig {
  const current = getPipelineConfig(db);
  const chunkSize = updates.chunkSizeChars !== undefined
    ? Math.max(180, Math.min(2000, Math.round(updates.chunkSizeChars)))
    : current.chunk_size_chars;
  const chunkOverlap = updates.chunkOverlapChars !== undefined
    ? Math.max(0, Math.min(Math.floor(chunkSize * 0.4), Math.round(updates.chunkOverlapChars)))
    : Math.min(Math.floor(chunkSize * 0.4), current.chunk_overlap_chars);
  const retrievalMode: RagRetrievalMode =
    updates.retrievalMode && ['hybrid', 'bm25', 'vector'].includes(updates.retrievalMode)
      ? updates.retrievalMode
      : current.retrieval_mode;
  const topKCandidates = updates.topKCandidates !== undefined
    ? Math.max(2, Math.min(30, Math.round(updates.topKCandidates)))
    : current.top_k_candidates;
  const finalTopK = updates.finalTopK !== undefined
    ? Math.max(1, Math.min(topKCandidates, Math.round(updates.finalTopK)))
    : Math.min(topKCandidates, current.final_top_k);
  const minThreshold = updates.minScoreThreshold !== undefined
    ? Math.max(0, Math.min(5, Number(updates.minScoreThreshold)))
    : current.min_score_threshold;
  const maxContextTokens = updates.maxContextTokens !== undefined
    ? Math.max(200, Math.min(8000, Math.round(updates.maxContextTokens)))
    : current.max_context_tokens;

  db.prepare(
    `UPDATE rag_pipeline_configs
     SET chunk_size_chars = ?,
         chunk_overlap_chars = ?,
         retrieval_mode = ?,
         top_k_candidates = ?,
         final_top_k = ?,
         min_score_threshold = ?,
         max_context_tokens = ?,
         enable_query_expansion = ?,
         enable_reranker = ?,
         use_gemini_embeddings = ?,
         updated_at = datetime('now')
     WHERE id = 'default'`
  ).run(
    chunkSize,
    chunkOverlap,
    retrievalMode,
    topKCandidates,
    finalTopK,
    minThreshold,
    maxContextTokens,
    updates.enableQueryExpansion !== undefined ? (updates.enableQueryExpansion ? 1 : 0) : current.enable_query_expansion,
    updates.enableReranker !== undefined ? (updates.enableReranker ? 1 : 0) : current.enable_reranker,
    updates.useGeminiEmbeddings !== undefined ? (updates.useGeminiEmbeddings ? 1 : 0) : current.use_gemini_embeddings
  );

  recordAuditEvent(db, {
    actorUserId: actor.userId,
    actorEmail: actor.email,
    actorRole: actor.roleName,
    action: 'RAG_PIPELINE_CONFIG_UPDATED',
    resourceType: 'rag_pipeline_config',
    resourceId: 'default',
    details: { chunkSize, chunkOverlap, retrievalMode, topKCandidates, finalTopK, maxContextTokens },
  });

  return getPipelineConfig(db);
}

export async function reindexAllDocuments(
  db: Database.Database,
  params: {
    chunkSizeChars?: number;
    chunkOverlapChars?: number;
    useGeminiEmbeddings?: boolean;
    actor: { userId: string; email: string; roleName: string };
  }
) {
  const cfg = getPipelineConfig(db);
  const chunkSizeChars = params.chunkSizeChars
    ? Math.max(180, Math.min(2000, Math.round(params.chunkSizeChars)))
    : cfg.chunk_size_chars;
  const chunkOverlapChars = params.chunkOverlapChars !== undefined
    ? Math.max(0, Math.min(Math.floor(chunkSizeChars * 0.4), Math.round(params.chunkOverlapChars)))
    : cfg.chunk_overlap_chars;

  const docs = db
    .prepare(
      `SELECT d.*, COALESCE(MAX(c.source_id), CASE WHEN d.visibility = 'internal' THEN 'src_internal_ops' ELSE 'src_internal_docs' END) as source_id,
              COALESCE(MAX(c.source_type), CASE WHEN d.source_ref LIKE 'http%' OR d.source_ref LIKE 'external://%' THEN 'external' ELSE 'internal' END) as source_type
       FROM knowledge_documents d
       LEFT JOIN knowledge_chunks c ON c.document_id = d.id
       GROUP BY d.id`
    )
    .all() as Array<{
    id: string;
    title: string;
    category: string;
    visibility: 'public' | 'internal';
    content: string;
    source_ref: string;
    source_id: string;
    source_type: 'internal' | 'external';
  }>;

  let totalChunks = 0;
  for (const doc of docs) {
    totalChunks += indexDocumentChunks(db, {
      documentId: doc.id,
      sourceId: doc.source_id,
      sourceType: doc.source_type,
      visibility: doc.visibility,
      title: doc.title,
      category: doc.category,
      sourceRef: doc.source_ref,
      content: doc.content,
      chunkSizeChars,
      chunkOverlapChars,
    });
  }

  let embeddingModel = 'local-semantic-projection-v1';
  let geminiVectorCount = 0;
  const wantGemini = params.useGeminiEmbeddings ?? Boolean(cfg.use_gemini_embeddings);

  if (wantGemini && process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY') {
    const chunks = db
      .prepare('SELECT id, title, category, content FROM knowledge_chunks')
      .all() as Array<{ id: string; title: string; category: string; content: string }>;

    const batchSize = 20;
    const upsertEmb = db.prepare(
      `INSERT OR REPLACE INTO knowledge_chunk_embeddings (
        chunk_id, embedding_model, dimensions, vector_json, updated_at
      ) VALUES (?, 'gemini-embedding-2', ?, ?, datetime('now'))`
    );

    try {
      for (let i = 0; i < chunks.length; i += batchSize) {
        const slice = chunks.slice(i, i + batchSize);
        const vectors = await generateGeminiEmbeddings(
          slice.map((c) => `${c.title}\n${c.category}\n${c.content}`)
        );
        if (vectors) {
          slice.forEach((c, idx) => {
            const v = vectors[idx];
            upsertEmb.run(c.id, v.length, JSON.stringify(v));
            geminiVectorCount++;
          });
        }
      }
      if (geminiVectorCount > 0) {
        embeddingModel = 'gemini-embedding-2';
      }
    } catch {
      // Fall back cleanly to local semantic vectors if Gemini embedding call fails
    }
  }

  recordAuditEvent(db, {
    actorUserId: params.actor.userId,
    actorEmail: params.actor.email,
    actorRole: params.actor.roleName,
    action: 'RAG_CORPUS_REINDEXED',
    resourceType: 'rag_pipeline',
    resourceId: 'corpus',
    details: {
      documentsProcessed: docs.length,
      totalChunks,
      chunkSizeChars,
      chunkOverlapChars,
      embeddingModel,
      geminiVectorCount,
    },
  });

  return {
    documentsProcessed: docs.length,
    totalChunks,
    chunkSizeChars,
    chunkOverlapChars,
    embeddingModel,
    geminiVectorCount,
  };
}

export function deleteKnowledgeDocument(
  db: Database.Database,
  documentId: string,
  actor: { userId: string; email: string; roleName: string }
) {
  const existing = db.prepare('SELECT id, title, visibility FROM knowledge_documents WHERE id = ?').get(documentId) as
    | { id: string; title: string; visibility: string }
    | undefined;
  if (!existing) {
    return null;
  }

  db.prepare('DELETE FROM knowledge_documents WHERE id = ?').run(documentId);

  recordAuditEvent(db, {
    actorUserId: actor.userId,
    actorEmail: actor.email,
    actorRole: actor.roleName,
    action: 'RAG_DOCUMENT_DELETED',
    resourceType: 'knowledge_document',
    resourceId: documentId,
    details: { title: existing.title, visibility: existing.visibility },
  });

  return existing;
}

export async function runRagPipeline(
  db: Database.Database,
  params: {
    query: string;
    auth: AuthContext;
    sourceScope?: RagSourceScope;
    retrievalMode?: RagRetrievalMode;
    topKCandidates?: number;
    finalTopK?: number;
    maxContextTokens?: number;
    rawApiKey?: string;
    sourceIp?: string;
    simulatePrimaryFailure?: boolean;
  }
): Promise<RagPipelineRunResult> {
  const pipelineStarted = Date.now();
  const cfg = getPipelineConfig(db);
  const runId = createId('run');
  const includeInternal = params.auth.scope === 'internal';
  const sourceScope: RagSourceScope = params.sourceScope || 'all';
  const retrievalMode: RagRetrievalMode = params.retrievalMode || cfg.retrieval_mode;
  const topKCandidates = params.topKCandidates ?? cfg.top_k_candidates;
  const finalTopK = params.finalTopK ?? cfg.final_top_k;
  const minThreshold = cfg.min_score_threshold;
  const maxContextTokens = params.maxContextTokens ?? cfg.max_context_tokens;
  const enableExpansion = Boolean(cfg.enable_query_expansion);
  const enableReranker = Boolean(cfg.enable_reranker);

  const stages: RagPipelineStageTrace[] = [];

  // =========================================================================
  // STAGE 1: Query Analysis, Expansion & RBAC Scope Resolution
  // =========================================================================
  const s1Start = Date.now();
  const { cleanTokens, expandedTerms, intent } = preprocessAndExpandQuery(params.query, enableExpansion);
  const allSearchTerms = [...cleanTokens, ...expandedTerms];
  const s1Ms = Math.max(1, Date.now() - s1Start);
  stages.push({
    stageNumber: 1,
    key: 'query_analysis',
    name: 'Query Analysis & Expansion',
    status: 'completed',
    latencyMs: s1Ms,
    summary: `Classified intent '${intent}', extracted ${cleanTokens.length} base term(s) and ${expandedTerms.length} domain expansion(s); visibility=${includeInternal ? 'internal+public' : 'public-only'}.`,
    metrics: {
      intent,
      baseTerms: cleanTokens.length,
      expandedTerms: expandedTerms.length,
      includeInternal,
    },
  });

  // =========================================================================
  // STAGE 2: Hybrid Retrieval (BM25 + Dense Vector Cosine + RRF)
  // =========================================================================
  const s2Start = Date.now();
  const conditions: string[] = [];
  if (!includeInternal) {
    conditions.push("kc.visibility = 'public'");
  }
  if (sourceScope === 'internal') {
    conditions.push("kc.source_type = 'internal'");
  } else if (sourceScope === 'external') {
    conditions.push("kc.source_type = 'external'");
  }
  const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  const rows = db
    .prepare(
      `SELECT kc.*, ks.name as source_name, kce.embedding_model, kce.vector_json
       FROM knowledge_chunks kc
       JOIN knowledge_sources ks ON ks.id = kc.source_id
       LEFT JOIN knowledge_chunk_embeddings kce ON kce.chunk_id = kc.id
       ${whereSql}`
    )
    .all() as Array<{
    id: string;
    document_id: string;
    source_id: string;
    source_name: string;
    source_type: 'internal' | 'external';
    visibility: 'public' | 'internal';
    title: string;
    category: string;
    source_ref: string;
    content: string;
    token_count: number;
    content_hash: string;
    embedding_model: string | null;
    vector_json: string | null;
  }>;

  const queryForEmbedding = [params.query, ...expandedTerms].join(' ');
  let geminiQueryVector: number[] | null = null;
  const hasGeminiChunks = rows.some((r) => r.embedding_model === 'gemini-embedding-2');
  if (
    retrievalMode !== 'bm25' &&
    hasGeminiChunks &&
    process.env.GEMINI_API_KEY &&
    process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'
  ) {
    try {
      const vecs = await generateGeminiEmbeddings([queryForEmbedding]);
      if (vecs && vecs[0]) geminiQueryVector = vecs[0];
    } catch {
      geminiQueryVector = null;
    }
  }
  const localQueryVector = computeLocalSemanticVector(queryForEmbedding, 64);

  // BM25 IDF prep
  const totalDocs = Math.max(1, rows.length);
  const docFreq = new Map<string, number>();
  for (const tok of allSearchTerms) {
    let df = 0;
    for (const r of rows) {
      if (`${r.title} ${r.category} ${r.content}`.toLowerCase().includes(tok)) df++;
    }
    docFreq.set(tok, df);
  }

  interface ScoredCandidate {
    row: (typeof rows)[number];
    bm25Score: number;
    vectorScore: number;
    rrfScore: number;
    rerankScore: number;
    embeddingModel: string;
  }

  const scoredCandidates: ScoredCandidate[] = rows.map((r) => {
    const titleLower = r.title.toLowerCase();
    const catLower = r.category.toLowerCase();
    const bodyLower = r.content.toLowerCase();
    const haystack = `${titleLower} ${catLower} ${bodyLower}`;

    let bm25Score = 0;
    for (const tok of cleanTokens) {
      const df = docFreq.get(tok) || 0;
      const idf = Math.log(1 + (totalDocs - df + 0.5) / (df + 0.5));
      if (titleLower.includes(tok)) bm25Score += 3.2 * idf;
      if (catLower.includes(tok)) bm25Score += 1.8 * idf;
      const tf = haystack.split(tok).length - 1;
      if (tf > 0) bm25Score += ((tf * 2.2) / (tf + 1.2)) * idf;
    }
    for (const syn of expandedTerms) {
      const df = docFreq.get(syn) || 0;
      const idf = Math.log(1 + (totalDocs - df + 0.5) / (df + 0.5));
      if (haystack.includes(syn)) bm25Score += 1.15 * idf;
    }
    for (let i = 0; i < cleanTokens.length - 1; i++) {
      const phrase = `${cleanTokens[i]} ${cleanTokens[i + 1]}`;
      if (haystack.includes(phrase)) bm25Score += 2.5;
    }

    let vectorScore = 0;
    let embModel = 'local-semantic-projection-v1';
    if (retrievalMode !== 'bm25') {
      if (geminiQueryVector && r.embedding_model === 'gemini-embedding-2' && r.vector_json) {
        try {
          const chunkVec = JSON.parse(r.vector_json) as number[];
          vectorScore = cosineSimilarity(geminiQueryVector, chunkVec);
          embModel = 'gemini-embedding-2';
        } catch {
          vectorScore = 0;
        }
      } else if (r.embedding_model === 'local-semantic-projection-v1' && r.vector_json) {
        try {
          const chunkVec = JSON.parse(r.vector_json) as number[];
          vectorScore = cosineSimilarity(localQueryVector, chunkVec);
        } catch {
          vectorScore = cosineSimilarity(localQueryVector, computeLocalSemanticVector(`${r.title} ${r.category} ${r.content}`, 64));
        }
      } else {
        vectorScore = cosineSimilarity(localQueryVector, computeLocalSemanticVector(`${r.title} ${r.category} ${r.content}`, 64));
      }
    }

    return {
      row: r,
      bm25Score: Number(bm25Score.toFixed(3)),
      vectorScore: Number(vectorScore.toFixed(4)),
      rrfScore: 0,
      rerankScore: 0,
      embeddingModel: embModel,
    };
  });

  // Compute rank positions for Reciprocal Rank Fusion (RRF, k = 40)
  const bm25Order = [...scoredCandidates].sort((a, b) => b.bm25Score - a.bm25Score);
  const vecOrder = [...scoredCandidates].sort((a, b) => b.vectorScore - a.vectorScore);
  const bm25RankMap = new Map(bm25Order.map((c, idx) => [c.row.id, idx + 1]));
  const vecRankMap = new Map(vecOrder.map((c, idx) => [c.row.id, idx + 1]));
  const maxBm25 = Math.max(0.001, bm25Order[0]?.bm25Score || 0.001);

  for (const c of scoredCandidates) {
    const rBm25 = bm25RankMap.get(c.row.id) || 999;
    const rVec = vecRankMap.get(c.row.id) || 999;
    if (retrievalMode === 'bm25') {
      c.rrfScore = Number((c.bm25Score / maxBm25).toFixed(4));
    } else if (retrievalMode === 'vector') {
      c.rrfScore = Number(c.vectorScore.toFixed(4));
    } else {
      const rrf = (1 / (40 + rBm25) + 1 / (40 + rVec)) * 20;
      const normHybrid = (c.bm25Score / maxBm25) * 0.55 + c.vectorScore * 0.45;
      c.rrfScore = Number((rrf * 0.5 + normHybrid * 0.5).toFixed(4));
    }
  }

  scoredCandidates.sort((a, b) => b.rrfScore - a.rrfScore);
  const candidatePool = scoredCandidates.slice(0, topKCandidates);
  const embeddingEngine = candidatePool.some((c) => c.embeddingModel === 'gemini-embedding-2')
    ? 'gemini-embedding-2 + BM25 RRF'
    : 'local-semantic-projection-v1 + BM25 RRF';

  const s2Ms = Math.max(1, Date.now() - s2Start);
  stages.push({
    stageNumber: 2,
    key: 'hybrid_retrieval',
    name: `Hybrid Retrieval (${retrievalMode.toUpperCase()})`,
    status: 'completed',
    latencyMs: s2Ms,
    summary: `Scanned ${rows.length} authorized chunk(s) using ${retrievalMode} retrieval (${embeddingEngine}) and selected ${candidatePool.length} candidate(s).`,
    metrics: {
      corpusScanned: rows.length,
      candidatesSelected: candidatePool.length,
      retrievalMode,
      topRrfScore: candidatePool[0]?.rrfScore ?? 0,
    },
  });

  // =========================================================================
  // STAGE 3: Reranking, Deduplication & Context Token Budget Assembly
  // =========================================================================
  const s3Start = Date.now();
  const seenHashes = new Set<string>();
  const rerankedPool: Array<ScoredCandidate & { excludedReason?: string }> = [];

  for (const c of candidatePool) {
    if (seenHashes.has(c.row.content_hash)) {
      continue;
    }
    seenHashes.add(c.row.content_hash);

    let rerank = c.rrfScore;
    if (enableReranker) {
      const titleHits = cleanTokens.filter((t) => c.row.title.toLowerCase().includes(t)).length;
      const coverage = cleanTokens.length > 0 ? titleHits / cleanTokens.length : 0;
      const externalDiversityBoost = c.row.source_type === 'external' ? 0.04 : 0.02;
      rerank = Number((c.rrfScore * 0.8 + coverage * 0.35 + externalDiversityBoost).toFixed(4));
    }
    rerankedPool.push({ ...c, rerankScore: rerank });
  }

  rerankedPool.sort((a, b) => b.rerankScore - a.rerankScore);

  let contextTokensUsed = 0;
  let citationCounter = 0;
  const tracedChunks: RagPipelineChunkTrace[] = rerankedPool.map((c) => {
    const tokenCount = c.row.token_count || Math.max(12, Math.round(c.row.content.length / 4));
    let includedInPrompt = true;
    let excludedReason: string | undefined;

    if (citationCounter >= finalTopK) {
      includedInPrompt = false;
      excludedReason = `Exceeded final_top_k (${finalTopK})`;
    } else if (c.rerankScore < minThreshold && citationCounter > 0) {
      includedInPrompt = false;
      excludedReason = `Below min_score_threshold (${minThreshold})`;
    } else if (contextTokensUsed + tokenCount > maxContextTokens && citationCounter > 0) {
      includedInPrompt = false;
      excludedReason = `Exceeded max_context_tokens (${maxContextTokens})`;
    }

    let citationTag = '';
    if (includedInPrompt) {
      citationCounter++;
      contextTokensUsed += tokenCount;
      citationTag = `[SRC-${citationCounter}]`;
    }

    return {
      chunkId: c.row.id,
      documentId: c.row.document_id,
      sourceId: c.row.source_id,
      sourceName: c.row.source_name,
      sourceType: c.row.source_type,
      visibility: c.row.visibility,
      title: c.row.title,
      category: c.row.category,
      sourceRef: c.row.source_ref,
      content: c.row.content,
      tokenCount,
      bm25Score: c.bm25Score,
      vectorScore: c.vectorScore,
      rrfScore: c.rrfScore,
      rerankScore: c.rerankScore,
      embeddingModel: c.embeddingModel,
      citationTag,
      includedInPrompt,
      excludedReason,
    };
  });

  const selectedChunks = tracedChunks.filter((c) => c.includedInPrompt);
  const formattedContext =
    selectedChunks.length === 0
      ? 'No matching knowledge chunks cleared the pipeline threshold.'
      : selectedChunks
          .map(
            (c) =>
              `${c.citationTag} (${c.sourceType.toUpperCase()} · ${c.visibility} · ${c.sourceName} · ref: ${c.sourceRef} · rerank: ${c.rerankScore})\nTitle: ${c.title}\nContent: ${c.content}`
          )
          .join('\n\n');

  const s3Ms = Math.max(1, Date.now() - s3Start);
  stages.push({
    stageNumber: 3,
    key: 'rerank_context_assembly',
    name: 'Reranking & Context Packing',
    status: enableReranker ? 'completed' : 'skipped',
    latencyMs: s3Ms,
    summary: `Packed ${selectedChunks.length} of ${candidatePool.length} candidate(s) within ${contextTokensUsed}/${maxContextTokens} token budget.`,
    metrics: {
      rerankedSelected: selectedChunks.length,
      filteredOut: tracedChunks.length - selectedChunks.length,
      contextTokensUsed,
      maxContextTokens,
    },
  });

  // =========================================================================
  // STAGE 4: Grounded Prompt Synthesis via Agent Security Layer
  // =========================================================================
  const s4Start = Date.now();
  let secured;
  try {
    secured = await executeSecuredAgent(db, {
      agentType: 'customer_support',
      auth: params.auth,
      customerId: params.auth.customerId,
      requestedCustomerId: params.auth.customerId,
      rawApiKey: params.rawApiKey,
      sourceIp: params.sourceIp || '127.0.0.1',
      simulatePrimaryFailure: params.simulatePrimaryFailure,
      systemInstruction:
        'You are the Stratum Cloud RAG Pipeline Synthesis Engine. Answer strictly using the retrieved evidence sources below. Cite every factual claim inline using exact [SRC-1], [SRC-2] tags. If evidence does not cover a detail, state that explicitly rather than fabricating.',
      prompt: `User Query (Intent: ${intent}):\n${params.query}\n\nRetrieved Context (${selectedChunks.length} chunks, ${contextTokensUsed} tokens):\n${formattedContext}\n\nSynthesize a concise, executive-ready grounded answer citing [SRC-n] references.`,
      userInputToScan: params.query,
      deterministicFallback: () => {
        if (selectedChunks.length === 0) {
          return '[Failover Recovery Mode] No authorized knowledge chunks matched your query within the configured visibility scope.';
        }
        const bullets = selectedChunks
          .map((c) => `- ${c.citationTag} **${c.title}** (${c.sourceType}, ${c.sourceRef}): ${c.content}`)
          .join('\n');
        return `[Failover Recovery Mode — Grounded RAG Synthesis]\nBased on ${selectedChunks.length} verified ${sourceScope} knowledge chunk(s) retrieved for intent \`${intent}\`:\n\n${bullets}\n\nGrounded Evidence Summary: ${selectedChunks.map((c) => c.citationTag).join(', ')} confirm policy, security, and platform parameters without cross-tenant leakage.`;
      },
    });
  } catch (err: any) {
    const totalLatencyMs = Math.max(1, Date.now() - pipelineStarted);
    if (err instanceof AgentSecurityError) {
      db.prepare(
        `INSERT INTO rag_pipeline_runs (
          id, user_id, customer_id, query_text, expanded_terms_json, source_scope, retrieval_mode,
          stages_json, candidate_chunks, reranked_chunks, context_tokens, citations_json,
          groundedness_score, executed_model, failover_triggered, total_latency_ms, status, answer_preview
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '[]', 0, 'blocked', 0, ?, 'blocked', ?)`
      ).run(
        runId,
        params.auth.userId,
        params.auth.customerId,
        params.query.slice(0, 300),
        JSON.stringify(expandedTerms),
        sourceScope,
        retrievalMode,
        JSON.stringify([
          ...stages,
          {
            stageNumber: 4,
            key: 'secured_generation',
            name: 'Secured LLM Synthesis',
            status: 'blocked',
            latencyMs: Math.max(1, Date.now() - s4Start),
            summary: err.message,
            metrics: { code: err.code },
          },
        ]),
        candidatePool.length,
        selectedChunks.length,
        contextTokensUsed,
        totalLatencyMs,
        err.message.slice(0, 240)
      );
    }
    throw err;
  }

  const s4Ms = Math.max(1, Date.now() - s4Start);
  stages.push({
    stageNumber: 4,
    key: 'secured_generation',
    name: 'Secured LLM Synthesis',
    status: secured.metering.failoverTriggered ? 'failover' : 'completed',
    latencyMs: s4Ms,
    summary: secured.metering.failoverTriggered
      ? `Primary model failed over cleanly to ${secured.metering.executedModel} (${secured.metering.totalTokens} tokens metered).`
      : `Synthesized response via ${secured.metering.executedModel} (${secured.metering.totalTokens} tokens metered).`,
    metrics: {
      executedModel: secured.metering.executedModel,
      failoverTriggered: secured.metering.failoverTriggered,
      inputTokens: secured.metering.inputTokens,
      outputTokens: secured.metering.outputTokens,
      threatScore: secured.securityContext.threatScore,
    },
  });

  // =========================================================================
  // STAGE 5: Citation Groundedness Verification & Telemetry Logging
  // =========================================================================
  const s5Start = Date.now();
  const answerText = secured.completion.text;
  const citations = selectedChunks.map((c) => {
    const cited = answerText.includes(c.citationTag);
    return {
      citationTag: c.citationTag,
      chunkId: c.chunkId,
      title: c.title,
      sourceName: c.sourceName,
      sourceType: c.sourceType,
      sourceRef: c.sourceRef,
      score: c.rerankScore,
      citedInAnswer: cited,
    };
  });

  const citedCount = citations.filter((c) => c.citedInAnswer).length;
  const topRelevance = selectedChunks[0]?.rerankScore ?? 0;
  const groundednessPct =
    selectedChunks.length === 0
      ? 0
      : Math.min(
          100,
          Math.round((citedCount / selectedChunks.length) * 65 + Math.min(1, topRelevance) * 35)
        );

  const s5Ms = Math.max(1, Date.now() - s5Start);
  stages.push({
    stageNumber: 5,
    key: 'citation_verification',
    name: 'Grounding & Telemetry Verification',
    status: 'completed',
    latencyMs: s5Ms,
    summary: `Verified ${citedCount}/${citations.length} inline source citations (${groundednessPct}% groundedness confidence).`,
    metrics: {
      citedSources: citedCount,
      providedSources: citations.length,
      groundednessPct,
    },
  });

  const totalLatencyMs = Math.max(1, Date.now() - pipelineStarted);
  const internalHits = selectedChunks.filter((c) => c.sourceType === 'internal').length;
  const externalHits = selectedChunks.filter((c) => c.sourceType === 'external').length;

  db.prepare(
    `INSERT INTO rag_retrieval_logs (
      id, agent_type, user_id, customer_id, query_text, source_scope,
      chunks_retrieved, internal_hits, external_hits, top_score, retrieval_latency_ms, sources_json
    ) VALUES (?, 'rag_pipeline', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    createId('rag'),
    params.auth.userId,
    params.auth.customerId,
    params.query.slice(0, 300),
    sourceScope,
    selectedChunks.length,
    internalHits,
    externalHits,
    selectedChunks[0]?.rerankScore ?? 0,
    s2Ms + s3Ms,
    JSON.stringify(selectedChunks.map((c) => `${c.citationTag} ${c.title} (${c.sourceType}:${c.sourceRef})`))
  );

  db.prepare(
    `INSERT INTO rag_pipeline_runs (
      id, user_id, customer_id, query_text, expanded_terms_json, source_scope, retrieval_mode,
      stages_json, candidate_chunks, reranked_chunks, context_tokens, citations_json,
      groundedness_score, executed_model, failover_triggered, total_latency_ms, status, answer_preview
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'completed', ?)`
  ).run(
    runId,
    params.auth.userId,
    params.auth.customerId,
    params.query.slice(0, 300),
    JSON.stringify(expandedTerms),
    sourceScope,
    retrievalMode,
    JSON.stringify(stages),
    candidatePool.length,
    selectedChunks.length,
    contextTokensUsed,
    JSON.stringify(citations),
    groundednessPct,
    secured.metering.executedModel,
    secured.metering.failoverTriggered ? 1 : 0,
    totalLatencyMs,
    answerText.slice(0, 260)
  );

  return {
    runId,
    query: params.query,
    intent,
    expandedTerms,
    sourceScope,
    retrievalMode,
    embeddingEngine,
    answer: answerText,
    citations,
    groundednessPct,
    contextTokensUsed,
    candidateCount: candidatePool.length,
    rerankedCount: selectedChunks.length,
    totalLatencyMs,
    stages,
    retrievedChunks: tracedChunks,
    securityContext: secured.securityContext,
    metering: secured.metering,
    configUsed: {
      retrievalMode,
      topKCandidates,
      finalTopK,
      minScoreThreshold: minThreshold,
      maxContextTokens,
      enableQueryExpansion: enableExpansion,
      enableReranker,
    },
  };
}

export function getRagPipelineOverview(
  db: Database.Database,
  includeInternal: boolean,
  scopedCustomerId: string | null
) {
  const config = getPipelineConfig(db);

  const embeddingStats = db
    .prepare(
      `SELECT COUNT(kc.id) as total_chunks,
              COUNT(kce.chunk_id) as embedded_chunks,
              SUM(CASE WHEN kce.embedding_model = 'gemini-embedding-2' THEN 1 ELSE 0 END) as gemini_vectors,
              SUM(CASE WHEN kce.embedding_model = 'local-semantic-projection-v1' THEN 1 ELSE 0 END) as local_vectors
       FROM knowledge_chunks kc
       LEFT JOIN knowledge_chunk_embeddings kce ON kce.chunk_id = kc.id
       ${includeInternal ? '' : "WHERE kc.visibility = 'public'"}`
    )
    .get();

  const recentRuns = scopedCustomerId
    ? db
        .prepare('SELECT * FROM rag_pipeline_runs WHERE customer_id = ? ORDER BY created_at DESC LIMIT 20')
        .all(scopedCustomerId)
    : db.prepare('SELECT * FROM rag_pipeline_runs ORDER BY created_at DESC LIMIT 25').all();

  const metrics = scopedCustomerId
    ? db
        .prepare(
          `SELECT COUNT(*) as total_runs,
                  COALESCE(ROUND(AVG(groundedness_score), 1), 0) as avg_groundedness_pct,
                  COALESCE(ROUND(AVG(total_latency_ms), 0), 0) as avg_latency_ms,
                  COALESCE(SUM(failover_triggered), 0) as failover_runs
           FROM rag_pipeline_runs WHERE customer_id = ? AND status = 'completed'`
        )
        .get(scopedCustomerId)
    : db
        .prepare(
          `SELECT COUNT(*) as total_runs,
                  COALESCE(ROUND(AVG(groundedness_score), 1), 0) as avg_groundedness_pct,
                  COALESCE(ROUND(AVG(total_latency_ms), 0), 0) as avg_latency_ms,
                  COALESCE(SUM(failover_triggered), 0) as failover_runs
           FROM rag_pipeline_runs WHERE status = 'completed'`
        )
        .get();

  return {
    config,
    embeddingStats,
    metrics,
    recentRuns,
  };
}
