PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS knowledge_chunk_embeddings (
  chunk_id TEXT PRIMARY KEY REFERENCES knowledge_chunks(id) ON DELETE CASCADE,
  embedding_model TEXT NOT NULL DEFAULT 'local-semantic-projection-v1',
  dimensions INTEGER NOT NULL DEFAULT 64,
  vector_json TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS rag_pipeline_configs (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL DEFAULT 'Enterprise Hybrid RAG Pipeline',
  chunk_size_chars INTEGER NOT NULL DEFAULT 480,
  chunk_overlap_chars INTEGER NOT NULL DEFAULT 80,
  retrieval_mode TEXT NOT NULL DEFAULT 'hybrid' CHECK(retrieval_mode IN ('hybrid', 'bm25', 'vector')),
  top_k_candidates INTEGER NOT NULL DEFAULT 10,
  final_top_k INTEGER NOT NULL DEFAULT 4,
  min_score_threshold REAL NOT NULL DEFAULT 0.15,
  max_context_tokens INTEGER NOT NULL DEFAULT 1600,
  enable_query_expansion INTEGER NOT NULL DEFAULT 1,
  enable_reranker INTEGER NOT NULL DEFAULT 1,
  use_gemini_embeddings INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS rag_pipeline_runs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  customer_id TEXT,
  query_text TEXT NOT NULL,
  expanded_terms_json TEXT NOT NULL DEFAULT '[]',
  source_scope TEXT NOT NULL DEFAULT 'all',
  retrieval_mode TEXT NOT NULL DEFAULT 'hybrid',
  stages_json TEXT NOT NULL DEFAULT '[]',
  candidate_chunks INTEGER NOT NULL DEFAULT 0,
  reranked_chunks INTEGER NOT NULL DEFAULT 0,
  context_tokens INTEGER NOT NULL DEFAULT 0,
  citations_json TEXT NOT NULL DEFAULT '[]',
  groundedness_score REAL NOT NULL DEFAULT 0,
  executed_model TEXT NOT NULL,
  failover_triggered INTEGER NOT NULL DEFAULT 0,
  total_latency_ms INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'completed' CHECK(status IN ('completed', 'blocked', 'failed')),
  answer_preview TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_rag_pipeline_runs_created ON rag_pipeline_runs(created_at DESC);
