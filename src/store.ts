import sqlite3 from 'sqlite3';
import { open, Database } from 'sqlite';
import { Memory, MemoryQuery, SearchResult } from './types';
import { cosineSimilarity } from './embeddings';

export class VectorStore {
  private db: Database<sqlite3.Database, sqlite3.Statement> | null = null;
  private memories: Map<string, Memory> = new Map(); // In-memory cache for <20ms search
  
  async initialize(dbPath: string = '~/.baised/memory.db'): Promise<void> {
    // Expand ~ to home directory
    const resolvedPath = dbPath.replace('~', process.env.HOME || '');
    
    this.db = await open({
      filename: resolvedPath,
      driver: sqlite3.Database,
    });
    
    // Create tables
    await this.db.exec(`
      CREATE TABLE IF NOT EXISTS memories (
        id TEXT PRIMARY KEY,
        type TEXT NOT NULL,
        content TEXT NOT NULL,
        embedding BLOB NOT NULL,
        metadata TEXT NOT NULL,
        created_at INTEGER DEFAULT (strftime('%s', 'now')),
        updated_at INTEGER DEFAULT (strftime('%s', 'now'))
      );
      
      CREATE INDEX IF NOT EXISTS idx_type ON memories(type);
      CREATE INDEX IF NOT EXISTS idx_created ON memories(created_at);
      CREATE VIRTUAL TABLE IF NOT EXISTS memory_fts USING fts5(content, content_rowid=rowid);
    `);
    
    // Load into memory cache
    await this.loadIntoMemory();
  }
  
  private async loadIntoMemory(): Promise<void> {
    if (!this.db) return;
    
    const rows = await this.db.all('SELECT * FROM memories');
    for (const row of rows) {
      this.memories.set(row.id, this.rowToMemory(row));
    }
    
    console.log(`[VectorStore] Loaded ${this.memories.size} memories into cache`);
  }
  
  private rowToMemory(row: any): Memory {
    return {
      id: row.id,
      type: row.type,
      content: row.content,
      embedding: Buffer.from(row.embedding).toJSON().data,
      metadata: JSON.parse(row.metadata),
    };
  }
  
  /**
   * Add memory to store
   */
  async add(memory: Memory): Promise<void> {
    if (!this.db) throw new Error('Store not initialized');
    
    // Add to SQLite
    await this.db.run(
      `INSERT OR REPLACE INTO memories (id, type, content, embedding, metadata)
       VALUES (?, ?, ?, ?, ?)`,
      memory.id,
      memory.type,
      memory.content,
      Buffer.from(new Float64Array(memory.embedding).buffer),
      JSON.stringify(memory.metadata)
    );
    
    // Update in-memory cache
    this.memories.set(memory.id, memory);
  }
  
  /**
   * Semantic search - <20ms with in-memory cache
   */
  async search(query: MemoryQuery): Promise<SearchResult[]> {
    const startTime = Date.now();
    
    let candidates = Array.from(this.memories.values());
    
    // Filter by type
    if (query.type) {
      candidates = candidates.filter(m => m.type === query.type);
    }
    
    // Filter by tags
    if (query.tags && query.tags.length > 0) {
      candidates = candidates.filter(m => 
        query.tags!.some(tag => m.metadata.tags?.includes(tag))
      );
    }
    
    // Calculate similarities
    let results: SearchResult[] = [];
    
    if (query.embedding) {
      // Vector similarity search
      results = candidates.map(memory => ({
        memory,
        similarity: cosineSimilarity(query.embedding!, memory.embedding),
      }));
    } else if (query.text) {
      // Text-based search (slower, falls back to FTS)
      results = candidates.map(memory => ({
        memory,
        similarity: this.textSimilarity(query.text!, memory.content),
      }));
    }
    
    // Filter by confidence
    if (query.minConfidence) {
      results = results.filter(r => 
        (r.memory.metadata.confidence || 1) >= query.minConfidence!
      );
    }
    
    // Sort by similarity and limit
    results.sort((a, b) => b.similarity - a.similarity);
    
    const limit = query.limit || 10;
    results = results.slice(0, limit);
    
    const duration = Date.now() - startTime;
    console.log(`[VectorStore] Search completed in ${duration}ms, found ${results.length} results`);
    
    return results;
  }
  
  private textSimilarity(query: string, content: string): number {
    // Simple text overlap for fallback
    const queryWords = new Set(query.toLowerCase().split(/\s+/));
    const contentWords = content.toLowerCase().split(/\s+/);
    const matches = contentWords.filter(w => queryWords.has(w)).length;
    return matches / Math.max(queryWords.size, contentWords.length * 0.1);
  }
  
  /**
   * Get memory by ID
   */
  async get(id: string): Promise<Memory | undefined> {
    // Check in-memory cache first
    return this.memories.get(id);
  }
  
  /**
   * Delete memory
   */
  async delete(id: string): Promise<void> {
    if (!this.db) throw new Error('Store not initialized');
    
    await this.db.run('DELETE FROM memories WHERE id = ?', id);
    this.memories.delete(id);
  }
  
  /**
   * Get all memories of a type
   */
  async getByType(type: string): Promise<Memory[]> {
    return Array.from(this.memories.values()).filter(m => m.type === type);
  }
}