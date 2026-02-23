import sqlite3 from 'sqlite3';
import { open, Database } from 'sqlite';
import { Memory, MemoryQuery, SearchResult, MemoryScope, MemoryStatus, WriteResult } from './types';
import { generateEmbedding, cosineSimilarity } from './embeddings';
import { applySecurityPolicy, createSecretPointer, SecurityMode, getDefaultSecurityMode } from './security';
import crypto from 'crypto';

export interface StoreConfig {
  dbPath?: string;
  securityPolicy?: SecurityMode | { [type: string]: SecurityMode };
}

export class VectorStore {
  private db: Database<sqlite3.Database, sqlite3.Statement> | null = null;
  private memories: Map<string, Memory> = new Map();
  private currentScope: MemoryScope = 'global';
  private securityPolicy: { [type: string]: SecurityMode } = {};
  
  async initialize(config?: StoreConfig): Promise<void> {
    const dbPath = config?.dbPath || '~/.baised/memory.db';
    const resolvedPath = dbPath.replace('~', process.env.HOME || '');
    
    // Set up security policy
    if (typeof config?.securityPolicy === 'string') {
      // Global policy
      this.securityPolicy = {};
    } else if (config?.securityPolicy) {
      this.securityPolicy = config.securityPolicy;
    }
    
    this.db = await open({
      filename: resolvedPath,
      driver: sqlite3.Database,
    });
    
    await this.db.exec(`
      CREATE TABLE IF NOT EXISTS memories (
        id TEXT PRIMARY KEY,
        type TEXT NOT NULL,
        content TEXT NOT NULL,
        embedding BLOB NOT NULL,
        scope TEXT NOT NULL DEFAULT 'global',
        status TEXT NOT NULL DEFAULT 'active',
        superseded_by TEXT,
        supersedes TEXT,
        cluster_id TEXT,
        metadata TEXT NOT NULL,
        content_hash TEXT NOT NULL,
        redacted INTEGER DEFAULT 0,
        redaction_count INTEGER DEFAULT 0,
        created_at INTEGER DEFAULT (strftime('%s', 'now')),
        updated_at INTEGER DEFAULT (strftime('%s', 'now'))
      );
      
      CREATE INDEX IF NOT EXISTS idx_type ON memories(type);
      CREATE INDEX IF NOT EXISTS idx_scope ON memories(scope);
      CREATE INDEX IF NOT EXISTS idx_status ON memories(status);
      CREATE INDEX IF NOT EXISTS idx_created ON memories(created_at);
      CREATE INDEX IF NOT EXISTS idx_cluster ON memories(cluster_id);
      CREATE VIRTUAL TABLE IF NOT EXISTS memory_fts USING fts5(content, content_rowid=rowid);
    `);
    
    await this.loadIntoMemory();
  }
  
  private async loadIntoMemory(): Promise<void> {
    if (!this.db) return;
    
    const rows = await this.db.all('SELECT * FROM memories WHERE status != "archived"');
    for (const row of rows) {
      this.memories.set(row.id, this.rowToMemory(row));
    }
    
    console.log(`[VectorStore] Loaded ${this.memories.size} active memories into cache`);
  }
  
  private rowToMemory(row: any): Memory {
    return {
      id: row.id,
      type: row.type,
      content: row.content,
      embedding: this.deserializeEmbedding(row.embedding),
      scope: row.scope as MemoryScope,
      status: row.status as MemoryStatus,
      supersededBy: row.superseded_by,
      supersedes: row.supersedes ? JSON.parse(row.supersedes) : undefined,
      clusterId: row.cluster_id,
      metadata: JSON.parse(row.metadata),
      contentHash: row.content_hash,
      redacted: row.redacted === 1,
      redactionCount: row.redaction_count,
    };
  }
  
  private memoryToRow(memory: Memory): any {
    return {
      id: memory.id,
      type: memory.type,
      content: memory.content,
      embedding: this.serializeEmbedding(memory.embedding),
      scope: memory.scope,
      status: memory.status,
      superseded_by: memory.supersededBy,
      supersedes: memory.supersedes ? JSON.stringify(memory.supersedes) : null,
      cluster_id: memory.clusterId,
      metadata: JSON.stringify(memory.metadata),
      content_hash: memory.contentHash,
      redacted: memory.redacted ? 1 : 0,
      redaction_count: memory.redactionCount || 0,
    };
  }
  
  /**
   * Serialize embedding as Float32 (compact + fast)
   */
  private serializeEmbedding(embedding: number[]): Buffer {
    const float32 = new Float32Array(embedding);
    return Buffer.from(float32.buffer);
  }
  
  /**
   * Deserialize embedding from Float32
   */
  private deserializeEmbedding(buffer: Buffer): number[] {
    const float32 = new Float32Array(buffer.buffer, buffer.byteOffset, buffer.byteLength / 4);
    return Array.from(float32);
  }
  
  /**
   * Add memory with safety checks
   */
  async add(
    type: string,
    content: string,
    metadata: Partial<Memory['metadata']> = {},
    scope?: MemoryScope
  ): Promise<WriteResult> {
    if (!this.db) throw new Error('Store not initialized');
    
    // 1. Apply security policy
    const policy = this.securityPolicy[type] || getDefaultSecurityMode(type);
    const security = applySecurityPolicy(content, policy, type);
    
    if (!security.safe) {
      throw new Error(security.error);
    }
    
    const safeContent = security.content;
    const wasRedacted = security.content !== content;
    
    // 2. Generate embedding from SAFE content
    const embedding = await generateEmbedding(safeContent);
    
    // 3. Compute content hash for deduplication
    const contentHash = crypto.createHash('sha256').update(safeContent).digest('hex');
    
    // 4. Check for exact duplicates
    const existing = await this.findByHash(contentHash);
    if (existing && existing.status === 'active') {
      console.log(`[VectorStore] Duplicate detected, returning existing: ${existing.id}`);
      return {
        id: existing.id,
        redactionsApplied: wasRedacted,
        redactionCount: wasRedacted ? 1 : 0,
        storedType: type as any,
        scope: scope || this.currentScope,
        dedupedInto: existing.id,
      };
    }
    
    const memory: Memory = {
      id: `${type}_${Date.now()}_${Math.random().toString(36).slice(2)}`,
      type: type as any,
      content: safeContent,
      embedding,
      scope: scope || this.currentScope,
      status: 'active',
      contentHash,
      redacted: wasRedacted,
      redactionCount: wasRedacted ? 1 : 0,
      metadata: {
        timestamp: Date.now(),
        confidence: 1,
        ...metadata,
      },
    };
    
    await this.db.run(
      `INSERT INTO memories 
       (id, type, content, embedding, scope, status, metadata, content_hash, redacted, redaction_count)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      memory.id,
      memory.type,
      memory.content,
      this.memoryToRow(memory).embedding,
      memory.scope,
      memory.status,
      JSON.stringify(memory.metadata),
      memory.contentHash,
      memory.redacted ? 1 : 0,
      memory.redactionCount
    );
    
    this.memories.set(memory.id, memory);
    
    return {
      id: memory.id,
      redactionsApplied: wasRedacted,
      redactionCount: wasRedacted ? 1 : 0,
      storedType: type as any,
      scope: memory.scope,
    };
  }
  
  private async findByHash(hash: string): Promise<Memory | undefined> {
    if (!this.db) return undefined;
    const row = await this.db.get('SELECT * FROM memories WHERE content_hash = ?', hash);
    return row ? this.rowToMemory(row) : undefined;
  }
  
  /**
   * Search with scope filtering and includeArchived support
   */
  async search(query: MemoryQuery): Promise<SearchResult[]> {
    const startTime = Date.now();
    
    // Filter by status - respect includeArchived
    let candidates: Memory[];
    if (query.includeArchived) {
      candidates = Array.from(this.memories.values());
    } else {
      candidates = Array.from(this.memories.values()).filter(m => m.status === 'active');
    }
    
    // Scope filter
    if (query.scope) {
      const scopes = Array.isArray(query.scope) ? query.scope : [query.scope];
      candidates = candidates.filter(m => scopes.includes(m.scope));
    }
    
    // Type filter
    if (query.type) {
      candidates = candidates.filter(m => m.type === query.type);
    }
    
    // Tags filter
    if (query.tags && query.tags.length > 0) {
      candidates = candidates.filter(m => 
        query.tags!.some(tag => m.metadata.tags?.includes(tag))
      );
    }
    
    // Confidence filter
    if (query.minConfidence) {
      candidates = candidates.filter(m => 
        (m.metadata.confidence || 1) >= query.minConfidence
      );
    }
    
    // Calculate similarities
    let results: SearchResult[] = [];
    
    if (query.embedding) {
      results = candidates.map(memory => ({
        memory,
        similarity: cosineSimilarity(query.embedding!, memory.embedding),
      }));
    } else if (query.text) {
      const queryEmbedding = await generateEmbedding(query.text);
      results = candidates.map(memory => ({
        memory,
        similarity: cosineSimilarity(queryEmbedding, memory.embedding),
      }));
    }
    
    // Sort and boost by confidence + recency
    results.sort((a, b) => {
      const aBoost = (a.memory.metadata.confidence || 1) * 0.15 + 
                     Math.exp(-(Date.now() - (a.memory.metadata.timestamp || 0)) / (30 * 24 * 60 * 60 * 1000)) * 0.1;
      const bBoost = (b.memory.metadata.confidence || 1) * 0.15 + 
                     Math.exp(-(Date.now() - (b.memory.metadata.timestamp || 0)) / (30 * 24 * 60 * 60 * 1000)) * 0.1;
      return (b.similarity + bBoost) - (a.similarity + aBoost);
    });
    
    const limit = query.limit || 10;
    results = results.slice(0, limit);
    
    // Add explain data if requested
    if (query.explain) {
      results = results.map(r => ({
        ...r,
        explain: {
          similarityWeight: r.similarity * 0.75,
          confidenceWeight: (r.memory.metadata.confidence || 1) * 0.15,
          freshnessWeight: Math.exp(-(Date.now() - (r.memory.metadata.timestamp || 0)) / (30 * 24 * 60 * 60 * 1000)) * 0.1,
          scopeMatch: query.scope ? r.memory.scope === query.scope : false,
        },
      }));
    }
    
    const duration = Date.now() - startTime;
    console.log(`[VectorStore] Search completed in ${duration}ms, found ${results.length} results`);
    
    return results;
  }
  
  /**
   * Mark memory as superseded (reversible consolidation)
   */
  async supersede(oldId: string, newId: string): Promise<void> {
    if (!this.db) throw new Error('Store not initialized');
    
    await this.db.run(
      'UPDATE memories SET status = ?, superseded_by = ?, updated_at = ? WHERE id = ?',
      'superseded',
      newId,
      Date.now(),
      oldId
    );
    
    const old = this.memories.get(oldId);
    if (old) {
      old.status = 'superseded';
      old.supersededBy = newId;
    }
  }
  
  /**
   * Set cluster ID for summary memories
   */
  async setCluster(summaryId: string, memberIds: string[]): Promise<void> {
    if (!this.db) throw new Error('Store not initialized');
    
    // Update summary with cluster_id (using summaryId as cluster id)
    await this.db.run(
      'UPDATE memories SET cluster_id = ?, metadata = json_set(metadata, "$.clusterMembers", ?), updated_at = ? WHERE id = ?',
      summaryId,
      JSON.stringify(memberIds),
      Date.now(),
      summaryId
    );
    
    // Update all members to point to this cluster
    for (const memberId of memberIds) {
      await this.db.run(
        'UPDATE memories SET cluster_id = ?, updated_at = ? WHERE id = ?',
        summaryId,
        Date.now(),
        memberId
      );
      
      const member = this.memories.get(memberId);
      if (member) {
        member.clusterId = summaryId;
      }
    }
    
    const summary = this.memories.get(summaryId);
    if (summary) {
      summary.clusterId = summaryId;
      summary.metadata.clusterMembers = memberIds;
    }
  }
  
  /**
   * Archive old low-confidence memories
   */
  async archive(oldIds: string[]): Promise<void> {
    if (!this.db) throw new Error('Store not initialized');
    
    for (const id of oldIds) {
      await this.db.run(
        'UPDATE memories SET status = ?, updated_at = ? WHERE id = ?',
        'archived',
        Date.now(),
        id
      );
      
      const mem = this.memories.get(id);
      if (mem) {
        mem.status = 'archived';
      }
    }
  }
  
  /**
   * Update fact verification timestamp
   */
  async verifyFact(id: string): Promise<void> {
    if (!this.db) throw new Error('Store not initialized');
    
    const memory = this.memories.get(id);
    if (!memory) return;
    
    memory.metadata.lastVerifiedAt = Date.now();
    
    await this.db.run(
      'UPDATE memories SET metadata = ? WHERE id = ?',
      JSON.stringify(memory.metadata),
      id
    );
  }
  
  /**
   * Get all memories (including archived if needed)
   */
  async getAll(includeArchived: boolean = false): Promise<Memory[]> {
    if (includeArchived) {
      return Array.from(this.memories.values());
    }
    return Array.from(this.memories.values()).filter(m => m.status === 'active');
  }
  
  /**
   * Get all active memories
   */
  async getActive(): Promise<Memory[]> {
    return Array.from(this.memories.values()).filter(m => m.status === 'active');
  }
  
  /**
   * Get memory by ID
   */
  async get(id: string): Promise<Memory | undefined> {
    return this.memories.get(id);
  }
  
  /**
   * Get memories by type
   */
  async getByType(type: string): Promise<Memory[]> {
    return Array.from(this.memories.values()).filter(m => m.type === type);
  }
  
  /**
   * Set current default scope
   */
  setScope(scope: MemoryScope): void {
    this.currentScope = scope;
  }
  
  /**
   * Set security policy for a type
   */
  setSecurityPolicy(type: string, mode: SecurityMode): void {
    this.securityPolicy[type] = mode;
  }
}