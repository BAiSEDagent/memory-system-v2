/**
 * Memory System v2.1 - Main API
 * 
 * Scoped, safe, reversible semantic memory
 */

import { VectorStore, StoreConfig } from './store';
import { generateEmbedding } from './embeddings';
import { 
  planConsolidation, 
  generateSummary,
  ConsolidationPlan 
} from './consolidate';
import { 
  Memory, 
  MemoryType, 
  MemoryQuery, 
  SearchResult, 
  WriteResult,
  MemoryScope,
  ConsolidationConfig 
} from './types';
import { createSecretPointer, SecurityMode } from './security';
import crypto from 'crypto';

export interface MemorySystemConfig {
  dbPath?: string;
  openaiApiKey?: string;
  securityPolicy?: SecurityMode | { [type: string]: SecurityMode };
}

export class MemorySystem {
  private store: VectorStore;
  private initialized: boolean = false;
  
  constructor() {
    this.store = new VectorStore();
  }
  
  async initialize(config?: MemorySystemConfig): Promise<void> {
    const storeConfig: StoreConfig = {
      dbPath: config?.dbPath,
      securityPolicy: config?.securityPolicy,
    };
    await this.store.initialize(storeConfig);
    this.initialized = true;
  }
  
  /**
   * Add a new memory with safety checks and redaction
   */
  async add(
    type: MemoryType,
    content: string,
    metadata: Partial<Memory['metadata']> = {},
    scope?: MemoryScope
  ): Promise<WriteResult> {
    if (!this.initialized) throw new Error('MemorySystem not initialized');
    
    return this.store.add(type, content, metadata, scope);
  }
  
  /**
   * Search memories with semantic similarity + filters
   */
  async search(query: MemoryQuery): Promise<SearchResult[]> {
    if (!this.initialized) throw new Error('MemorySystem not initialized');
    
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
   * Get all memories of a specific type
   */
  async getByType(type: MemoryType): Promise<Memory[]> {
    if (!this.initialized) throw new Error('MemorySystem not initialized');
    return this.store.getByType(type);
  }
  
  /**
   * Set default scope for future writes
   */
  setScope(scope: MemoryScope): void {
    this.store.setScope(scope);
  }
  
  /**
   * Verify a fact (updates lastVerifiedAt)
   */
  async verifyFact(id: string): Promise<void> {
    if (!this.initialized) throw new Error('MemorySystem not initialized');
    await this.store.verifyFact(id);
  }
  
  /**
   * Create a secret pointer (don't store the actual secret)
   */
  createSecretPointer(secretName: string): string {
    return createSecretPointer(secretName);
  }
  
  /**
   * Plan consolidation without executing
   * Returns what would be superseded, archived, or summarized
   */
  async planConsolidation(
    config?: Partial<ConsolidationConfig>
  ): Promise<ConsolidationPlan> {
    if (!this.initialized) throw new Error('MemorySystem not initialized');
    
    const memories = await this.store.getActive();
    return planConsolidation(memories, config);
  }
  
  /**
   * Execute reversible consolidation
   * - Duplicates are superseded (not deleted)
   * - Clusters are summarized
   * - Old low-confidence memories are archived
   */
  async consolidate(config?: Partial<ConsolidationConfig>): Promise<{
    superseded: number;
    archived: number;
    summariesCreated: number;
  }> {
    if (!this.initialized) throw new Error('MemorySystem not initialized');
    
    const memories = await this.store.getActive();
    const plan = planConsolidation(memories, config);
    
    let supersededCount = 0;
    let archivedCount = 0;
    let summariesCreated = 0;
    
    // Supersede duplicates
    for (const item of plan.toSupersede) {
      await this.store.supersede(item.oldId, item.newId);
      supersededCount++;
    }
    
    // Archive old memories
    if (plan.toArchive.length > 0) {
      await this.store.archive(plan.toArchive);
      archivedCount = plan.toArchive.length;
    }
    
    // Create summaries for clusters
    for (const cluster of plan.toSummarize) {
      const clusterMemories = memories.filter(m => cluster.includes(m.id));
      if (clusterMemories.length === 0) continue;
      
      const summary = generateSummary(clusterMemories);
      const summaryResult = await this.add(
        'learning',
        summary,
        {
          tags: ['summary', 'auto-generated'],
          confidence: 0.9,
        },
        clusterMemories[0]?.scope || 'global'
      );
      
      // Link cluster to summary
      // (would need store method to set clusterId)
      
      summariesCreated++;
    }
    
    console.log(`[Consolidation] Superseded: ${supersededCount}, Archived: ${archivedCount}, Summaries: ${summariesCreated}`);
    
    return {
      superseded: supersededCount,
      archived: archivedCount,
      summariesCreated,
    };
  }
  
  /**
   * Upsert a fact by key (prevents duplicates)
   */
  async upsertFact(
    key: string,
    value: string,
    metadata: Partial<Memory['metadata']> = {},
    scope?: MemoryScope
  ): Promise<WriteResult> {
    if (!this.initialized) throw new Error('MemorySystem not initialized');
    
    // Search for existing fact with same key pattern
    const existing = await this.search({
      text: `factKey:${key}`,
      type: 'fact',
      scope: scope || 'global',
      limit: 1,
    });
    
    if (existing.length > 0 && existing[0].similarity > 0.95) {
      // Update existing fact
      const fact = existing[0].memory;
      fact.content = `[${key}] ${value}`;
      fact.metadata = { ...fact.metadata, ...metadata, updatedAt: Date.now() };
      
      // Note: This would need a store.update() method
      // For now, we add as new and supersede old
      const newResult = await this.add('fact', `[${key}] ${value}`, metadata, scope);
      await this.store.supersede(fact.id, newResult.id);
      
      return { ...newResult, superseded: [fact.id] };
    }
    
    // Create new fact
    return this.add('fact', `[${key}] ${value}`, metadata, scope);
  }
  
  /**
   * Migrate from old flat markdown files
   */
  async migrateFromMarkdown(directory: string): Promise<number> {
    if (!this.initialized) throw new Error('MemorySystem not initialized');
    
    // TODO: Implement markdown migration
    // 1. Read all .md files
    // 2. Parse frontmatter (type, tags, date)
    // 3. Add each as memory with appropriate scope
    // 4. Deduplicate during import
    
    console.log(`[Migration] Would migrate from ${directory}`);
    return 0;
  }
  
  /**
   * Get system status
   */
  async getStats(): Promise<{
    total: number;
    active: number;
    archived: number;
    superseded: number;
    byType: Record<string, number>;
  }> {
    if (!this.initialized) throw new Error('MemorySystem not initialized');
    
    const all = await this.store.getActive();
    // Would need methods to get archived/superseded counts
    
    const byType: Record<string, number> = {};
    for (const m of all) {
      byType[m.type] = (byType[m.type] || 0) + 1;
    }
    
    return {
      total: all.length,
      active: all.filter(m => m.status === 'active').length,
      archived: all.filter(m => m.status === 'archived').length,
      superseded: all.filter(m => m.status === 'superseded').length,
      byType,
    };
  }
}

// Re-exports
export { Memory, MemoryType, MemoryQuery, SearchResult, WriteResult, MemoryScope };
export { createSecretPointer, SecurityMode, applySecurityPolicy } from './security';
export { ConsolidationConfig, ConsolidationPlan } from './consolidate';
export { MemorySystemConfig };