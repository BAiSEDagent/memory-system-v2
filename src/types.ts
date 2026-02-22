/**
 * Memory System v2 - Semantic memory for AI agents
 * Based on kellyclaudeai/memory-system-v2
 */

export type MemoryType = 'conversation' | 'learning' | 'fact' | 'task' | 'preference';

export interface Memory {
  id: string;
  type: MemoryType;
  content: string;
  embedding: number[];
  metadata: {
    timestamp: number;
    source?: string;
    confidence?: number;
    tags?: string[];
  };
  // For consolidation
  consolidatedFrom?: string[];
  summary?: string;
}

export interface SearchResult {
  memory: Memory;
  similarity: number;
}

export interface MemoryQuery {
  text?: string;
  embedding?: number[];
  type?: MemoryType;
  tags?: string[];
  limit?: number;
  minConfidence?: number;
}