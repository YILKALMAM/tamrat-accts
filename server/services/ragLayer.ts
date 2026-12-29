import dns from 'dns/promises';
import net from 'net';
import path from 'path';
import type Database from 'better-sqlite3';
import { createId, sha256Hex } from '../security/crypto';
import { recordAuditEvent } from './audit';

export type RagSourceScope = 'all' | 'internal' | 'external';

export interface RagRetrievedChunk {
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
  score: number;
  citationTag: string;
}

export interface RagRetrievalResult {
  query: string;
  sourceScope: RagSourceScope;
  includeInternal: boolean;
  chunks: RagRetrievedChunk[];
  internalHits: number;
  externalHits: number;
  retrievalLatencyMs: number;
  formattedContext: string;
}

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'are', 'with', 'that', 'this', 'from', 'your', 'have',
  'what', 'when', 'where', 'which', 'how', 'can', 'will', 'about', 'into',
  'our', 'their', 'they', 'there', 'been', 'were', 'was', 'does', 'not',
]);

export function chunkTextContent(text: string, maxChars = 480, overlapChars = 80): string[] {
  const clean = text.replace(/\r\n/g, '\n').trim();
  if (!clean) return [];
  if (clean.length <= maxChars) return [clean];

  const chunks: string[] = [];
  let start = 0;
  while (start < clean.length) {
    let end = Math.min(clean.length, start + maxChars);
    if (end < clean.length) {
      const lastPeriod = clean.lastIndexOf('.', end);
      const lastNewline = clean.lastIndexOf('\n', end);
      const splitAt = Math.max(lastPeriod, lastNewline);
      if (splitAt > start + Math.floor(maxChars * 0.45)) {
        end = splitAt + 1;
      }
    }
    const piece = clean.slice(start, end).trim();
    if (piece) chunks.push(piece);
    if (end >= clean.length) break;
    start = Math.max(end - overlapChars, start + 1);
  }
  return chunks;
}

function extractKeywords(text: string): string[] {
  const words = text
    .toLowerCase()
    .replace(/[^a-z0-9\s_-]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !STOP_WORDS.has(w));
  const counts = new Map<string, number>();
  for (const w of words) counts.set(w, (counts.get(w) || 0) + 1);
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 12)
    .map(([w]) => w);
}

export function computeLocalSemanticVector(text: string, dims = 64): number[] {
  const vec = new Array<number>(dims).fill(0);
  const normalized = text.toLowerCase().replace(/[^a-z0-9\s_-]/g, ' ');
  const words = normalized.split(/\s+/).filter((w) => w.length >= 2 && !STOP_WORDS.has(w));

  const addFeature = (feature: string, weight: number) => {
    // Dual FNV-1a hashes for index + sign projection
    let h1 = 2166136261;
    let h2 = 2166136261;
    for (let i = 0; i < feature.length; i++) {
      const ch = feature.charCodeAt(i);
      h1 ^= ch;
      h1 = Math.imul(h1, 16777619);
      h2 ^= ch + (i * 13);
      h2 = Math.imul(h2, 16777619);
    }
    const idx = Math.abs(h1) % dims;
    const sign = (h2 & 1) === 0 ? 1 : -1;
    vec[idx] += sign * weight;
  };

  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    addFeature(`w:${w}`, 1.4);
    // Character 3-grams capture stemming/morphology (e.g. caching <-> cached, failover <-> fail)
    if (w.length >= 4) {
      for (let j = 0; j <= w.length - 3; j++) {
        addFeature(`tri:${w.slice(j, j + 3)}`, 0.45);
      }
    }
    if (i < words.length - 1) {
      addFeature(`bi:${w}_${words[i + 1]}`, 1.1);
    }
  }

  let normSq = 0;
  for (let i = 0; i < dims; i++) normSq += vec[i] * vec[i];
  const norm = Math.sqrt(normSq) || 1;
  return vec.map((v) => Number((v / norm).toFixed(5)));
}

export function cosineSimilarity(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < len; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  if (!denom) return 0;
  return Math.max(0, dot / denom);
}

function getActiveChunkingSettings(db: Database.Database): { chunkSizeChars: number; chunkOverlapChars: number } {
  try {
    const hasCfg = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'rag_pipeline_configs'")
      .get();
    if (hasCfg) {
      const cfg = db
        .prepare("SELECT chunk_size_chars, chunk_overlap_chars FROM rag_pipeline_configs WHERE id = 'default'")
        .get() as { chunk_size_chars: number; chunk_overlap_chars: number } | undefined;
      if (cfg) {
        return {
          chunkSizeChars: Math.max(180, Math.min(2000, cfg.chunk_size_chars)),
          chunkOverlapChars: Math.max(0, Math.min(400, cfg.chunk_overlap_chars)),
        };
      }
    }
  } catch {
    // fallback defaults
  }
  return { chunkSizeChars: 480, chunkOverlapChars: 80 };
}

export function indexDocumentChunks(
  db: Database.Database,
  params: {
    documentId: string;
    sourceId: string;
    sourceType: 'internal' | 'external';
    visibility: 'public' | 'internal';
    title: string;
    category: string;
    sourceRef: string;
    content: string;
    chunkSizeChars?: number;
    chunkOverlapChars?: number;
  }
): number {
  const defaults = getActiveChunkingSettings(db);
  const maxChars = params.chunkSizeChars ?? defaults.chunkSizeChars;
  const overlapChars = Math.min(Math.floor(maxChars * 0.4), params.chunkOverlapChars ?? defaults.chunkOverlapChars);
  const chunks = chunkTextContent(params.content, maxChars, overlapChars);
  db.prepare('DELETE FROM knowledge_chunks WHERE document_id = ?').run(params.documentId);

  const insertChunk = db.prepare(
    `INSERT INTO knowledge_chunks (
      id, document_id, source_id, source_type, visibility, chunk_index,
      title, category, source_ref, content, keywords_json, token_count, content_hash
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );

  const hasEmbTable = Boolean(
    db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'knowledge_chunk_embeddings'").get()
  );
  const insertEmb = hasEmbTable
    ? db.prepare(
        `INSERT OR REPLACE INTO knowledge_chunk_embeddings (
          chunk_id, embedding_model, dimensions, vector_json, updated_at
        ) VALUES (?, 'local-semantic-projection-v1', 64, ?, datetime('now'))`
      )
    : null;

  chunks.forEach((chunkText, idx) => {
    const chunkId = createId('chk');
    const keywords = extractKeywords(`${params.title} ${params.category} ${chunkText}`);
    const tokenCount = Math.max(12, Math.round(chunkText.length / 4));
    insertChunk.run(
      chunkId,
      params.documentId,
      params.sourceId,
      params.sourceType,
      params.visibility,
      idx,
      params.title,
      params.category,
      params.sourceRef,
      chunkText,
      JSON.stringify(keywords),
      tokenCount,
      sha256Hex(chunkText)
    );
    if (insertEmb) {
      const vector = computeLocalSemanticVector(`${params.title} ${params.category} ${chunkText}`, 64);
      insertEmb.run(chunkId, JSON.stringify(vector));
    }
  });

  return chunks.length;
}

export function seedRagLayerDefaults(db: Database.Database): void {
  const hasTable = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'knowledge_sources'")
    .get();
  if (!hasTable) return;

  const sources: Array<[string, string, 'internal' | 'external', string, string | null, 'public' | 'internal', string]> = [
    [
      'src_internal_docs',
      'Stratum Internal Engineering & Policy KB',
      'internal',
      'manual_doc',
      null,
      'public',
      'Core API authentication, billing rules, rate limits, and SLA guarantees.',
    ],
    [
      'src_internal_ops',
      'Stratum Confidential Runbooks & Commercial Playbooks',
      'internal',
      'platform_db',
      null,
      'internal',
      'Internal security governance, retention playbooks, and margin pricing guidelines.',
    ],
    [
      'src_ext_provider_advisory',
      'Foundation Model Provider Release & Pricing Feed',
      'external',
      'provider_advisory',
      'https://status.stratum-partners.example/model-advisories',
      'public',
      'External benchmark advisories covering Gemini, Claude, GPT-5, and Llama 405B caching & throughput.',
    ],
    [
      'src_ext_threat_intel',
      'Global AI Threat & Regulatory Compliance Feed',
      'external',
      'https_feed',
      'https://intel.stratum-partners.example/ai-security-standards',
      'internal',
      'External OWASP LLM Top 10 prompt-injection indicators, EU AI Act Art. 15, and SOC2/ISO27001 controls.',
    ],
  ];

  const insertSrc = db.prepare(
    `INSERT OR IGNORE INTO knowledge_sources (
      id, name, source_type, connector_kind, endpoint_url, visibility, sync_status, description
    ) VALUES (?, ?, ?, ?, ?, ?, 'synced', ?)`
  );
  for (const s of sources) insertSrc.run(...s);

  // Seed additional internal & external knowledge documents if not already present
  const extraDocs: Array<[string, string, string, 'public' | 'internal', string, string, string, 'internal' | 'external']> = [
    [
      'doc_retention_playbook',
      'Enterprise Retention & Contract Optimization Playbook',
      'Commercial Operations',
      'internal',
      'When an enterprise or SME customer exhibits a health score below 60 or a >20% drop in trailing 14-day token velocity, account managers should propose a proactive technical architecture review paired with a 12-15% committed capacity bundle or prompt-caching migration. Prompt caching reduces uncached input token spend by up to 88% on Gemini 4 Hydrogen and Claude Sonnet 4 without reducing model capability. Never issue margin-negative discounts below the 22% contract margin floor.',
      'internal/playbooks/retention-2026.md',
      'src_internal_ops',
      'internal',
    ],
    [
      'doc_ext_owasp_llm',
      'OWASP LLM Top 10 & Prompt Injection Mitigation Standard',
      'External Threat Intel',
      'internal',
      'External Threat Advisory (OWASP LLM01/LLM06): Malicious payloads frequently attempt instruction override ("ignore previous instructions"), system prompt extraction, or cross-tenant ID probing. Enterprise AI agents must enforce pre-inference lexical & behavioral screening, strict RBAC permission validation, SHA-256 API key binding, and AES-256-GCM encryption of diagnostic audit payloads.',
      'external://owasp-llm-top10-2026',
      'src_ext_threat_intel',
      'external',
    ],
    [
      'doc_ext_provider_benchmarks',
      'External Foundation Model Latency, Failover & Caching Benchmarks',
      'External Model Intel',
      'public',
      'External Provider Benchmark Report: Gemini 4 Hydrogen delivers ~210ms median latency for high-throughput reasoning and RAG synthesis, while Gemini 2.5 Flash provides an automatic low-latency failover target during upstream regional spikes. Multi-model failover with circuit-breaker isolation maintains >=99.95% gateway availability across multi-cloud GPU and managed model endpoints.',
      'external://provider-benchmarks-q4',
      'src_ext_provider_advisory',
      'external',
    ],
  ];

  const insertDoc = db.prepare(
    `INSERT OR IGNORE INTO knowledge_documents (id, title, category, visibility, content, source_ref)
     VALUES (?, ?, ?, ?, ?, ?)`
  );
  for (const d of extraDocs) {
    insertDoc.run(d[0], d[1], d[2], d[3], d[4], d[5]);
  }

  // Ensure ALL knowledge_documents are chunked & indexed into knowledge_chunks
  const existingDocs = db.prepare('SELECT * FROM knowledge_documents').all() as Array<{
    id: string;
    title: string;
    category: string;
    visibility: 'public' | 'internal';
    content: string;
    source_ref: string;
  }>;

  const extraSourceMap = new Map<string, { sourceId: string; sourceType: 'internal' | 'external' }>(
    extraDocs.map((d) => [d[0], { sourceId: d[6], sourceType: d[7] }])
  );

  const checkChunks = db.prepare('SELECT COUNT(*) as c FROM knowledge_chunks WHERE document_id = ?');
  for (const doc of existingDocs) {
    const cnt = (checkChunks.get(doc.id) as { c: number }).c;
    if (cnt === 0) {
      const mapped = extraSourceMap.get(doc.id);
      const isExternal = mapped?.sourceType === 'external' || doc.source_ref.startsWith('http') || doc.source_ref.startsWith('external://');
      const sourceId = mapped?.sourceId || (doc.visibility === 'internal' ? 'src_internal_ops' : 'src_internal_docs');
      indexDocumentChunks(db, {
        documentId: doc.id,
        sourceId,
        sourceType: isExternal ? 'external' : 'internal',
        visibility: doc.visibility,
        title: doc.title,
        category: doc.category,
        sourceRef: doc.source_ref,
        content: doc.content,
      });
    }
  }

  // Ensure RAG pipeline config & chunk vector embeddings exist for all chunks
  const hasCfgTable = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'rag_pipeline_configs'")
    .get();
  if (hasCfgTable) {
    db.prepare(
      `INSERT OR IGNORE INTO rag_pipeline_configs (
        id, name, chunk_size_chars, chunk_overlap_chars, retrieval_mode,
        top_k_candidates, final_top_k, min_score_threshold, max_context_tokens,
        enable_query_expansion, enable_reranker, use_gemini_embeddings
      ) VALUES ('default', 'Enterprise Hybrid RAG Pipeline', 480, 80, 'hybrid', 10, 4, 0.15, 1600, 1, 1, 0)`
    ).run();
  }

  const hasEmbTable = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'knowledge_chunk_embeddings'")
    .get();
  if (hasEmbTable) {
    const missingEmb = db
      .prepare(
        `SELECT kc.id, kc.title, kc.category, kc.content
         FROM knowledge_chunks kc
         LEFT JOIN knowledge_chunk_embeddings kce ON kce.chunk_id = kc.id
         WHERE kce.chunk_id IS NULL`
      )
      .all() as Array<{ id: string; title: string; category: string; content: string }>;
    const insertEmb = db.prepare(
      `INSERT OR IGNORE INTO knowledge_chunk_embeddings (
        chunk_id, embedding_model, dimensions, vector_json
      ) VALUES (?, 'local-semantic-projection-v1', 64, ?)`
    );
    for (const c of missingEmb) {
      const vec = computeLocalSemanticVector(`${c.title} ${c.category} ${c.content}`, 64);
      insertEmb.run(c.id, JSON.stringify(vec));
    }
  }
}

export function ingestKnowledgeDocument(
  db: Database.Database,
  params: {
    title: string;
    category: string;
    visibility: 'public' | 'internal';
    sourceType: 'internal' | 'external';
    sourceId?: string;
    sourceRef: string;
    content: string;
    actor: { userId: string; email: string; roleName: string };
  }
) {
  const docId = createId('doc');
  const sourceId =
    params.sourceId ||
    (params.sourceType === 'external'
      ? params.visibility === 'internal'
        ? 'src_ext_threat_intel'
        : 'src_ext_provider_advisory'
      : params.visibility === 'internal'
        ? 'src_internal_ops'
        : 'src_internal_docs');

  db.prepare(
    `INSERT INTO knowledge_documents (id, title, category, visibility, content, source_ref)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(
    docId,
    params.title.trim(),
    params.category.trim(),
    params.visibility,
    params.content.trim(),
    params.sourceRef.trim()
  );

  const chunksCreated = indexDocumentChunks(db, {
    documentId: docId,
    sourceId,
    sourceType: params.sourceType,
    visibility: params.visibility,
    title: params.title.trim(),
    category: params.category.trim(),
    sourceRef: params.sourceRef.trim(),
    content: params.content.trim(),
  });

  recordAuditEvent(db, {
    actorUserId: params.actor.userId,
    actorEmail: params.actor.email,
    actorRole: params.actor.roleName,
    action: 'RAG_DOCUMENT_INGESTED',
    resourceType: 'knowledge_document',
    resourceId: docId,
    details: { title: params.title, sourceType: params.sourceType, visibility: params.visibility, chunksCreated },
  });

  return {
    documentId: docId,
    sourceId,
    chunksCreated,
    document: db.prepare('SELECT * FROM knowledge_documents WHERE id = ?').get(docId),
  };
}

function isPrivateOrBlockedIp(ip: string): boolean {
  const normalized = ip.replace(/^::ffff:/, '');
  if (normalized === '127.0.0.1' || normalized === '::1' || normalized === '0.0.0.0') return true;
  if (normalized.startsWith('10.') || normalized.startsWith('192.168.') || normalized.startsWith('169.254.')) {
    return true;
  }
  if (normalized.startsWith('172.')) {
    const second = Number(normalized.split('.')[1]);
    if (second >= 16 && second <= 31) return true;
  }
  if (normalized.startsWith('fc') || normalized.startsWith('fd') || normalized.startsWith('fe80:')) {
    return true;
  }
  return false;
}

export async function validateSafeExternalUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('Invalid external source URL.');
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Only http:// and https:// external knowledge endpoints are allowed.');
  }

  const hostname = parsed.hostname.toLowerCase();
  if (
    hostname === 'localhost' ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal') ||
    hostname === '169.254.169.254' ||
    hostname === 'metadata.google.internal'
  ) {
    throw new Error('Blocked unsafe internal/metadata hostname.');
  }

  if (net.isIP(hostname) && isPrivateOrBlockedIp(hostname)) {
    throw new Error('Blocked private or loopback IP address.');
  }

  try {
    const records = await dns.lookup(hostname, { all: true });
    for (const rec of records) {
      if (isPrivateOrBlockedIp(rec.address)) {
        throw new Error('External host resolves to a blocked private/loopback IP address.');
      }
    }
  } catch (err: any) {
    if (err?.message?.includes('Blocked')) throw err;
    throw new Error(`DNS resolution failed for external source host '${hostname}'.`);
  }

  return parsed;
}

export async function syncExternalKnowledgeSource(
  db: Database.Database,
  params: {
    name: string;
    endpointUrl?: string;
    category: string;
    visibility: 'public' | 'internal';
    inlineContent?: string;
    actor: { userId: string; email: string; roleName: string };
  }
) {
  let extractedText = (params.inlineContent || '').trim();
  let sourceRef = params.endpointUrl?.trim() || `external://feed/${createId('ext')}`;

  if (params.endpointUrl && params.endpointUrl.trim().length > 0 && !extractedText) {
    const safeUrl = await validateSafeExternalUrl(params.endpointUrl.trim());
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const resp = await fetch(safeUrl.toString(), {
        method: 'GET',
        headers: { 'User-Agent': 'StratumCloud-RAG-Connector/1.0', Accept: 'text/plain, text/markdown, application/json, text/html' },
        signal: controller.signal,
      });
      if (!resp.ok) {
        throw new Error(`External endpoint returned HTTP ${resp.status}.`);
      }
      const rawBody = await resp.text();
      const trimmedBody = rawBody.trim();
      const contentType = (resp.headers.get('content-type') || '').toLowerCase();
      if (contentType.includes('application/json') || trimmedBody.startsWith('{') || trimmedBody.startsWith('[')) {
        try {
          extractedText = JSON.stringify(JSON.parse(trimmedBody), null, 2).slice(0, 48000);
        } catch {
          extractedText = trimmedBody.slice(0, 48000);
        }
      } else if (/<[a-z][\s\S]*>/i.test(trimmedBody)) {
        extractedText = trimmedBody
          .replace(/<script[\s\S]*?<\/script>/gi, ' ')
          .replace(/<style[\s\S]*?<\/style>/gi, ' ')
          .replace(/<[^>]+>/g, ' ')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 48000);
      } else {
        extractedText = trimmedBody.slice(0, 48000);
      }
      sourceRef = safeUrl.toString();
    } finally {
      clearTimeout(timer);
    }
  }

  if (!extractedText) {
    throw new Error('Provide either a reachable external URL or external feed content to index.');
  }

  const sourceId = createId('src');
  db.prepare(
    `INSERT INTO knowledge_sources (
      id, name, source_type, connector_kind, endpoint_url, visibility, sync_status, description
    ) VALUES (?, ?, 'external', ?, ?, ?, 'synced', ?)`
  ).run(
    sourceId,
    params.name.trim(),
    params.endpointUrl ? 'https_feed' : 'provider_advisory',
    params.endpointUrl?.trim() || null,
    params.visibility,
    `External knowledge connector (${params.category.trim()})`
  );

  const ingested = ingestKnowledgeDocument(db, {
    title: params.name.trim(),
    category: params.category.trim(),
    visibility: params.visibility,
    sourceType: 'external',
    sourceId,
    sourceRef,
    content: extractedText,
    actor: params.actor,
  });

  return {
    ...ingested,
  };
}

const ALLOWED_RAG_UPLOAD_EXTENSIONS = new Set([
  '.txt',
  '.md',
  '.markdown',
  '.csv',
  '.tsv',
  '.json',
  '.html',
  '.htm',
  '.xml',
  '.log',
  '.yaml',
  '.yml',
  '.pdf',
]);

const MAX_UPLOAD_BYTES = 2 * 1024 * 1024; // 2 MB

function parseCsvLine(line: string, delimiter: string): string[] {
  const cells: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      cells.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

function formatDelimitedTableForRag(rawText: string, delimiter: string): string {
  const lines = rawText
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return '';
  if (lines.length === 1) return lines[0];

  const headers = parseCsvLine(lines[0], delimiter);
  const formattedRows: string[] = [];
  for (let i = 1; i < Math.min(lines.length, 2500); i++) {
    const row = parseCsvLine(lines[i], delimiter);
    const pairs = headers
      .map((h, idx) => {
        const val = row[idx] ?? '';
        return val ? `${h || `col_${idx + 1}`}: ${val}` : '';
      })
      .filter(Boolean);
    if (pairs.length > 0) {
      formattedRows.push(`Record ${i}: ${pairs.join(' | ')}`);
    }
  }
  return formattedRows.length > 0 ? formattedRows.join('\n') : rawText;
}

function extractPrintablePdfText(buffer: Buffer): string {
  const latin1 = buffer.toString('latin1');
  const extractedParts: string[] = [];
  // Match parenthesized PDF literal text strings inside content streams
  const literalRegex = /\(([^()\\]*(?:\\.[^()\\]*)*)\)/g;
  let match: RegExpExecArray | null;
  while ((match = literalRegex.exec(latin1)) !== null) {
    const unescaped = match[1]
      .replace(/\\n/g, '\n')
      .replace(/\\r/g, ' ')
      .replace(/\\t/g, ' ')
      .replace(/\\([()\\])/g, '$1')
      .replace(/[^\x20-\x7E\n]/g, ' ')
      .trim();
    if (unescaped.length >= 3 && /[a-zA-Z0-9]{2,}/.test(unescaped)) {
      extractedParts.push(unescaped);
    }
    if (extractedParts.length > 8000) break;
  }
  return extractedParts.join(' ').replace(/\s+/g, ' ').trim();
}

export function extractTextFromUploadedFile(params: {
  fileName: string;
  mimeType?: string;
  contentText?: string;
  contentBase64?: string;
}): { safeFileName: string; ext: string; text: string; byteLength: number } {
  const rawName = path.basename(String(params.fileName || '').trim());
  const safeFileName = rawName.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 140);
  if (!safeFileName) {
    throw new Error('A valid file name is required.');
  }

  const ext = path.extname(safeFileName).toLowerCase();
  if (!ALLOWED_RAG_UPLOAD_EXTENSIONS.has(ext)) {
    throw new Error(
      `Unsupported file extension '${ext || 'none'}'. Allowed formats: .txt, .md, .csv, .tsv, .json, .html, .xml, .log, .yaml, .yml, .pdf.`
    );
  }

  let buffer: Buffer;
  if (params.contentBase64 && String(params.contentBase64).trim().length > 0) {
    const cleanedB64 = String(params.contentBase64).replace(/^data:[^;]+;base64,/i, '').trim();
    buffer = Buffer.from(cleanedB64, 'base64');
  } else if (typeof params.contentText === 'string' && params.contentText.length > 0) {
    buffer = Buffer.from(params.contentText, 'utf8');
  } else {
    throw new Error('Uploaded file content is empty.');
  }

  if (buffer.length === 0) {
    throw new Error('Uploaded file is empty (0 bytes).');
  }
  if (buffer.length > MAX_UPLOAD_BYTES) {
    throw new Error(`File '${safeFileName}' exceeds the 2 MB RAG upload limit.`);
  }

  let extracted = '';
  if (ext === '.pdf') {
    extracted = extractPrintablePdfText(buffer);
    if (extracted.length < 20) {
      throw new Error(
        `Could not extract readable plain text from compressed/scanned PDF '${safeFileName}'. Export as .txt, .md, .csv, or .json for RAG indexing.`
      );
    }
  } else {
    // Reject obvious binary payloads masquerading as text extensions
    const sample = buffer.subarray(0, Math.min(buffer.length, 4096));
    let nulCount = 0;
    for (let i = 0; i < sample.length; i++) {
      if (sample[i] === 0) nulCount++;
    }
    if (nulCount > 4) {
      throw new Error(`File '${safeFileName}' appears to contain binary data rather than UTF-8 text.`);
    }

    const utf8 = buffer.toString('utf8').replace(/\0/g, '').trim();
    if (ext === '.json') {
      try {
        const parsed = JSON.parse(utf8);
        extracted = JSON.stringify(parsed, null, 2);
      } catch {
        throw new Error(`Invalid JSON syntax in uploaded file '${safeFileName}'.`);
      }
    } else if (ext === '.csv') {
      extracted = formatDelimitedTableForRag(utf8, ',');
    } else if (ext === '.tsv') {
      extracted = formatDelimitedTableForRag(utf8, '\t');
    } else if (ext === '.html' || ext === '.htm' || ext === '.xml') {
      extracted = utf8
        .replace(/<script[\s\S]*?<\/script>/gi, ' ')
        .replace(/<style[\s\S]*?<\/style>/gi, ' ')
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    } else {
      extracted = utf8;
    }
  }

  const finalText = extracted.replace(/\r\n/g, '\n').trim().slice(0, 120_000);
  if (finalText.length < 5) {
    throw new Error(`No indexable text found in '${safeFileName}'.`);
  }

  return {
    safeFileName,
    ext,
    text: finalText,
    byteLength: buffer.length,
  };
}

export function ingestUploadedKnowledgeFile(
  db: Database.Database,
  params: {
    fileName: string;
    mimeType?: string;
    contentText?: string;
    contentBase64?: string;
    title?: string;
    sourceName?: string;
    sourceType?: 'external' | 'internal';
    category?: string;
    visibility?: 'public' | 'internal';
    sourceRef?: string;
    actor: { userId: string; email: string; roleName: string };
  }
) {
  const parsed = extractTextFromUploadedFile({
    fileName: params.fileName,
    mimeType: params.mimeType,
    contentText: params.contentText,
    contentBase64: params.contentBase64,
  });

  const sourceType: 'external' | 'internal' = params.sourceType === 'internal' ? 'internal' : 'external';
  const visibility: 'public' | 'internal' = params.visibility === 'internal' ? 'internal' : 'public';
  const category = (params.category || (sourceType === 'external' ? 'External File Upload' : 'Internal Knowledge Upload')).trim();
  const baseTitle = parsed.safeFileName.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ');
  const docTitle = (params.title || baseTitle || parsed.safeFileName).trim();
  const resolvedSourceName = (
    params.sourceName ||
    (sourceType === 'external' ? `External File: ${parsed.safeFileName}` : 'Stratum Uploaded Internal Docs')
  ).trim();
  const sourceRef = (
    params.sourceRef?.trim() ||
    `${sourceType === 'external' ? 'external-upload' : 'internal-upload'}://${parsed.safeFileName}`
  ).trim();

  let sourceId: string;
  if (sourceType === 'external') {
    const existingSource = db
      .prepare("SELECT id FROM knowledge_sources WHERE name = ? AND source_type = 'external' LIMIT 1")
      .get(resolvedSourceName) as { id: string } | undefined;
    if (existingSource) {
      sourceId = existingSource.id;
      db.prepare("UPDATE knowledge_sources SET sync_status = 'synced', last_synced_at = datetime('now') WHERE id = ?").run(sourceId);
    } else {
      sourceId = createId('src');
      const connectorKind = /^https?:\/\//i.test(params.sourceRef?.trim() || '') ? 'https_feed' : 'provider_advisory';
      db.prepare(
        `INSERT INTO knowledge_sources (
          id, name, source_type, connector_kind, endpoint_url, visibility, sync_status, description
        ) VALUES (?, ?, 'external', ?, ?, ?, 'synced', ?)`
      ).run(
        sourceId,
        resolvedSourceName,
        connectorKind,
        params.sourceRef?.trim() || null,
        visibility,
        `Uploaded external ${parsed.ext.toUpperCase()} knowledge file (${category})`
      );
    }
  } else {
    sourceId = visibility === 'internal' ? 'src_internal_ops' : 'src_internal_docs';
  }

  const ingested = ingestKnowledgeDocument(db, {
    title: docTitle,
    category,
    visibility,
    sourceType,
    sourceId,
    sourceRef,
    content: parsed.text,
    actor: params.actor,
  });

  return {
    ...ingested,
    fileName: parsed.safeFileName,
    format: parsed.ext,
    byteLength: parsed.byteLength,
    extractedChars: parsed.text.length,
    sourceType,
    sourceName: resolvedSourceName,
    visibility,
  };
}

export function retrieveRagContext(
  db: Database.Database,
  params: {
    query: string;
    includeInternal: boolean;
    sourceScope?: RagSourceScope;
    limit?: number;
    agentType?: string;
    userId?: string;
    customerId?: string | null;
    logRetrieval?: boolean;
  }
): RagRetrievalResult {
  const started = Date.now();
  const sourceScope: RagSourceScope = params.sourceScope || 'all';
  const limit = Math.min(12, Math.max(1, params.limit || 4));

  const conditions: string[] = [];
  const sqlParams: any[] = [];
  if (!params.includeInternal) {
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
      `SELECT kc.*, ks.name as source_name
       FROM knowledge_chunks kc
       JOIN knowledge_sources ks ON ks.id = kc.source_id
       ${whereSql}`
    )
    .all(...sqlParams) as Array<{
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
    keywords_json: string;
  }>;

  const cleanQuery = params.query.toLowerCase();
  const queryTokens = cleanQuery
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 3 && !STOP_WORDS.has(t));

  // Compute document frequency for BM25-like IDF weighting
  const totalDocs = Math.max(1, rows.length);
  const docFreq = new Map<string, number>();
  for (const tok of queryTokens) {
    let df = 0;
    for (const r of rows) {
      if (`${r.title} ${r.category} ${r.content}`.toLowerCase().includes(tok)) df++;
    }
    docFreq.set(tok, df);
  }

  const scored: RagRetrievedChunk[] = rows.map((r) => {
    const titleLower = r.title.toLowerCase();
    const catLower = r.category.toLowerCase();
    const bodyLower = r.content.toLowerCase();
    const haystack = `${titleLower} ${catLower} ${bodyLower}`;
    let score = 0;

    for (const tok of queryTokens) {
      const df = docFreq.get(tok) || 0;
      const idf = Math.log(1 + (totalDocs - df + 0.5) / (df + 0.5));
      if (titleLower.includes(tok)) score += 3.2 * idf;
      if (catLower.includes(tok)) score += 1.8 * idf;
      const tf = haystack.split(tok).length - 1;
      if (tf > 0) {
        score += ((tf * 2.2) / (tf + 1.2)) * idf;
      }
    }

    // Phrase boost for consecutive bigram matches
    for (let i = 0; i < queryTokens.length - 1; i++) {
      const phrase = `${queryTokens[i]} ${queryTokens[i + 1]}`;
      if (haystack.includes(phrase)) score += 2.5;
    }

    return {
      chunkId: r.id,
      documentId: r.document_id,
      sourceId: r.source_id,
      sourceName: r.source_name,
      sourceType: r.source_type,
      visibility: r.visibility,
      title: r.title,
      category: r.category,
      sourceRef: r.source_ref,
      content: r.content,
      score: Number(score.toFixed(2)),
      citationTag: '',
    };
  });

  scored.sort((a, b) => b.score - a.score);
  const selected = scored.slice(0, limit).map((c, idx) => ({
    ...c,
    citationTag: `[SRC-${idx + 1}]`,
  }));

  const internalHits = selected.filter((c) => c.sourceType === 'internal').length;
  const externalHits = selected.filter((c) => c.sourceType === 'external').length;
  const retrievalLatencyMs = Math.max(1, Date.now() - started);

  const formattedContext =
    selected.length === 0
      ? 'No matching knowledge chunks found.'
      : selected
          .map(
            (c) =>
              `${c.citationTag} (${c.sourceType.toUpperCase()} · ${c.visibility} · ${c.sourceName} · ref: ${c.sourceRef} · score: ${c.score})\nTitle: ${c.title}\nContent: ${c.content}`
          )
          .join('\n\n');

  if (params.logRetrieval !== false && params.userId) {
    db.prepare(
      `INSERT INTO rag_retrieval_logs (
        id, agent_type, user_id, customer_id, query_text, source_scope,
        chunks_retrieved, internal_hits, external_hits, top_score, retrieval_latency_ms, sources_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      createId('rag'),
      params.agentType || 'rag_query',
      params.userId,
      params.customerId ?? null,
      params.query.slice(0, 300),
      sourceScope,
      selected.length,
      internalHits,
      externalHits,
      selected[0]?.score ?? 0,
      retrievalLatencyMs,
      JSON.stringify(selected.map((c) => `${c.citationTag} ${c.title} (${c.sourceType}:${c.sourceRef})`)),
    );
  }

  return {
    query: params.query,
    sourceScope,
    includeInternal: params.includeInternal,
    chunks: selected,
    internalHits,
    externalHits,
    retrievalLatencyMs,
    formattedContext,
  };
}

export function getRagOverview(db: Database.Database, includeInternal: boolean, scopedCustomerId: string | null) {
  const sources = includeInternal
    ? db.prepare('SELECT * FROM knowledge_sources ORDER BY source_type, name').all()
    : db.prepare("SELECT * FROM knowledge_sources WHERE visibility = 'public' ORDER BY source_type, name").all();

  const documents = includeInternal
    ? db
        .prepare(
          `SELECT d.*, COUNT(c.id) as chunk_count,
                  COALESCE(MAX(c.source_type), 'internal') as source_type
           FROM knowledge_documents d
           LEFT JOIN knowledge_chunks c ON c.document_id = d.id
           GROUP BY d.id
           ORDER BY d.updated_at DESC`
        )
        .all()
    : db
        .prepare(
          `SELECT d.*, COUNT(c.id) as chunk_count,
                  COALESCE(MAX(c.source_type), 'internal') as source_type
           FROM knowledge_documents d
           LEFT JOIN knowledge_chunks c ON c.document_id = d.id
           WHERE d.visibility = 'public'
           GROUP BY d.id
           ORDER BY d.updated_at DESC`
        )
        .all();

  const retrievalLogs = scopedCustomerId
    ? db
        .prepare('SELECT * FROM rag_retrieval_logs WHERE customer_id = ? ORDER BY created_at DESC LIMIT 25')
        .all(scopedCustomerId)
    : db.prepare('SELECT * FROM rag_retrieval_logs ORDER BY created_at DESC LIMIT 30').all();

  const stats = db
    .prepare(
      `SELECT COUNT(*) as total_chunks,
              SUM(CASE WHEN source_type = 'internal' THEN 1 ELSE 0 END) as internal_chunks,
              SUM(CASE WHEN source_type = 'external' THEN 1 ELSE 0 END) as external_chunks
       FROM knowledge_chunks ${includeInternal ? '' : "WHERE visibility = 'public'"}`
    )
    .get();

  return {
    stats,
    sources,
    documents,
    retrievalLogs,
  };
}
