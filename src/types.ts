/**
 * Memory System v2.1 - Types
 * 
 * Scoped, safe, reversible semantic memory
 */

export type MemoryType = 'conversation' | 'learning' | 'fact' | 'task' | 'preference';

export type MemoryScope = 
  | 'global' 
  | `project:${string}` 
  | `user:${string}` 
  | `session:${string}`;

export type MemoryStatus = 'active' | 'archived' | 'superseded';

export interface Memory {
  id: string;
  type: MemoryType;
  content: string;
  embedding: number[];
  scope: MemoryScope;
  status: MemoryStatus;
  
  // Reversible consolidation
  supersededBy?: string;      // ID of memory that superseded this one
  supersedes?: string[];      // IDs this memory supersedes
  clusterId?: string;         // Cluster for summaries
  
  // Metadata
  metadata: {
    timestamp: number;
    updatedAt?: number;
    lastAccessedAt?: number;
    lastVerifiedAt?: number;  // For facts
    source?: string;
    confidence: number;
    tags?: string[];
    
    // Task-specific
    priority?: 'low' | 'medium' | 'high' | 'critical';
    taskStatus?: 'open' | 'blocked' | 'done';
    
    // Preference-specific
    category?: 'model-routing' | 'tone' | 'format' | 'workflow';
  };
  
  // Content hash for deduplication
  contentHash: string;
  
  // Secret redaction tracking
  redacted?: boolean;
  redactionCount?: number;
}

export interface SearchResult {
  memory: Memory;
  similarity: number;
  explain?: {
    similarityWeight: number;
    confidenceWeight: number;
    freshnessWeight: number;
    scopeMatch: boolean;
  };
}

export interface MemoryQuery {
  text?: string;
  embedding?: number[];
  type?: MemoryType;
  scope?: MemoryScope | MemoryScope[];
  tags?: string[];
  limit?: number;
  minConfidence?: number;
  includeArchived?: boolean;
  explain?: boolean;
}

export interface WriteResult {
  id: string;
  redactionsApplied: boolean;
  redactionCount: number;
  storedType: MemoryType;
  scope: MemoryScope;
  dedupedInto?: string;  // If merged/superseded immediately
  superseded?: string[]; // IDs this memory superseded
}

export interface ConsolidationConfig {
  similarityThreshold: number;  // Default: 0.92
  maxAgeDays: number;           // Default: 90
  minClusterSize: number;       // Default: 5
  archiveThreshold: number;     // Confidence below this gets archived (0.5)
}