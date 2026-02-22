/**
 * Memory System v2 - Main API
 * 
 * Usage:
 *   import { MemorySystem } from '@baised/memory-system-v2';
 *   
 *   const memory = new MemorySystem();
 *   await memory.initialize();
 *   
 *   // Add a memory
 *   await memory.add('learning', 'Learned that Jina Reader is 10x faster than browser');
 *   
 *   // Search memories
 *   const results = await memory.search({ 
 *     text: 'browser speed', 
 *     type: 'learning',
 *     limit: 5 
 *   });
 */

import { VectorStore } from './store';
import { generateEmbedding } from './embeddings';
import { planConsolidation } from './consolidate';
import { Memory, MemoryType, MemoryQuery, SearchResult } from './types';

export class MemorySystem {
  private store: VectorStore;
  private initialized: boolean = false;
  
  constructor() {
    this.store = new VectorStore();
  }
  
  async initialize(dbPath?: string): Promise<void> {
    await this.store.initialize(dbPath);
    this.initialized = true;
  }
  
  /**
   * Add a new memory
   */
  async add(
    type: MemoryType,
    content: string,
    metadata: Partial<Memory['metadata']> = {}
  ): Promise<Memory> {
    if (!this.initialized) throw new Error('MemorySystem not initialized');
    
    const embedding = await generateEmbedding(content);
    
    const memory: Memory = {
      id: `${type}_${Date.now()}_${Math.random().toString(36).slice(2)}`,
      type,
      content,
      embedding,
      metadata: {
        timestamp: Date.now(),
        confidence: 1,
        ...metadata,
      },
    };
    
    await this.store.add(memory);
    return memory;
  }
  
  /**
   * Search memories by text or embedding
   */
  async search(query: MemoryQuery): Promise<SearchResult[]> {
    if (!this.initialized) throw new Error('MemorySystem not initialized');
    
    // Generate embedding if text query provided
    if (query.text && !query.embedding) {
      query = {
        ...query,
        embedding: await generateEmbedding(query.text),
      };
    }
    
    return this.store.search(query);
  }
  
  /**
   * Get a specific memory by ID
   */
  async get(id: string): Promise<Memory | undefined> {
    if (!this.initialized) throw new Error('MemorySystem not initialized');
    return this.store.get(id);
  }
  
  /**
   * Delete a memory
   */
  async delete(id: string): Promise<void> {
    if (!this.initialized) throw new Error('MemorySystem not initialized');
    await this.store.delete(id);
  }
  
  /**
   * Get all memories of a specific type
   */
  async getByType(type: MemoryType): Promise<Memory[]> {
    if (!this.initialized) throw new Error('MemorySystem not initialized');
    return this.store.getByType(type);
  }
  
  /**
   * Run consolidation to deduplicate and summarize memories
   */
  async consolidate(): Promise<void> {
    if (!this.initialized) throw new Error('MemorySystem not initialized');
    
    // Get all memories
    const allMemories = await this.store.getByType('conversation');
    allMemories.push(...await this.store.getByType('learning'));
    allMemories.push(...await this.store.getByType('fact'));
    allMemories.push(...await this.store.getByType('task'));
    allMemories.push(...await this.store.getByType('preference'));
    
    // Plan consolidation
    const actions = planConsolidation(allMemories);
    
    console.log(`[Consolidation] Found ${actions.merge.length} duplicates, ${actions.summarize.length} clusters to summarize, ${actions.archive.length} to archive`);
    
    // Execute merges
    for (const group of actions.merge) {
      // Keep first, delete rest
      for (let i = 1; i < group.length; i++) {
        await this.store.delete(group[i]);
      }
    }
    
    // Archive old memories
    for (const id of actions.archive) {
      await this.store.delete(id);
    }
  }
  
  /**
   * Migrate from old flat markdown format
   */
  async migrateFromMarkdown(directory: string): Promise<number> {
    // TODO: Implement migration from existing memory/YYYY-MM-DD.md files
    console.log(`[Migration] Would migrate from ${directory}`);
    return 0;
  }
}

// Re-exports
export { Memory, MemoryType, MemoryQuery, SearchResult } from './types';
export { VectorStore } from './store';
export { generateEmbedding, cosineSimilarity } from './embeddings';
export { planConsolidation, findDuplicates, summarizeCluster } from './consolidate';