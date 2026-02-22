import { Memory, MemoryType } from './types';
import { cosineSimilarity } from './embeddings';

/**
 * Auto-consolidation logic for memory system
 * - Deduplicates similar memories
 * - Summarizes clusters of related memories
 * - Archives old memories
 */

export interface ConsolidationConfig {
  similarityThreshold: number;  // Merge memories above this similarity (default: 0.92)
  maxAgeDays: number;           // Archive memories older than this (default: 90)
  minClusterSize: number;       // Min memories to trigger summarization (default: 5)
}

const DEFAULT_CONFIG: ConsolidationConfig = {
  similarityThreshold: 0.92,
  maxAgeDays: 90,
  minClusterSize: 5,
};

/**
 * Find duplicate memories based on embedding similarity
 */
export function findDuplicates(
  memories: Memory[],
  threshold: number = DEFAULT_CONFIG.similarityThreshold
): string[][] {
  const duplicates: string[][] = [];
  const processed = new Set<string>();
  
  for (let i = 0; i < memories.length; i++) {
    if (processed.has(memories[i].id)) continue;
    
    const cluster = [memories[i].id];
    
    for (let j = i + 1; j < memories.length; j++) {
      if (processed.has(memories[j].id)) continue;
      
      const similarity = cosineSimilarity(
        memories[i].embedding,
        memories[j].embedding
      );
      
      if (similarity >= threshold) {
        cluster.push(memories[j].id);
        processed.add(memories[j].id);
      }
    }
    
    if (cluster.length > 1) {
      duplicates.push(cluster);
    }
    
    processed.add(memories[i].id);
  }
  
  return duplicates;
}

/**
 * Summarize a cluster of memories into one
 */
export function summarizeCluster(memories: Memory[]): string {
  // Extract key information from all memories
  const contents = memories.map(m => m.content);
  
  // Simple extraction-based summary (in production, use LLM)
  const commonPrefix = findCommonPrefix(contents);
  const keyPoints = extractKeyPoints(contents);
  
  return `Summary of ${memories.length} related memories:\n` +
         `Topic: ${commonPrefix}\n` +
         `Key points:\n${keyPoints.map(p => `- ${p}`).join('\n')}`;
}

function findCommonPrefix(strings: string[]): string {
  if (strings.length === 0) return '';
  
  let prefix = '';
  const words = strings[0].split(' ');
  
  for (let i = 0; i < Math.min(words.length, 10); i++) {
    const testPrefix = words.slice(0, i + 1).join(' ');
    if (strings.every(s => s.startsWith(testPrefix))) {
      prefix = testPrefix;
    } else {
      break;
    }
  }
  
  return prefix || words.slice(0, 5).join(' ');
}

function extractKeyPoints(contents: string[]): string[] {
  // Extract sentences that appear in multiple memories
  const allSentences = contents.flatMap(c => 
    c.split(/[.!?]+/).map(s => s.trim()).filter(s => s.length > 20)
  );
  
  const sentenceCounts = new Map<string, number>();
  for (const sentence of allSentences) {
    const normalized = sentence.toLowerCase().slice(0, 50);
    sentenceCounts.set(normalized, (sentenceCounts.get(normalized) || 0) + 1);
  }
  
  // Return sentences that appear in multiple memories
  return Array.from(sentenceCounts.entries())
    .filter(([_, count]) => count > 1)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([sentence]) => sentence);
}

/**
 * Find memories that should be archived (old + low confidence)
 */
export function findArchivableMemories(
  memories: Memory[],
  maxAgeDays: number = DEFAULT_CONFIG.maxAgeDays
): string[] {
  const cutoffTime = Date.now() - (maxAgeDays * 24 * 60 * 60 * 1000);
  
  return memories
    .filter(m => {
      const isOld = m.metadata.timestamp < cutoffTime;
      const lowConfidence = (m.metadata.confidence || 1) < 0.5;
      return isOld && lowConfidence;
    })
    .map(m => m.id);
}

/**
 * Main consolidation function
 * Returns actions to take (merge, summarize, archive)
 */
export interface ConsolidationActions {
  merge: string[][];           // Groups of IDs to merge
  summarize: string[][];       // Groups to summarize
  archive: string[];           // IDs to archive
}

export function planConsolidation(
  memories: Memory[],
  config: Partial<ConsolidationConfig> = {}
): ConsolidationActions {
  const fullConfig = { ...DEFAULT_CONFIG, ...config };
  
  // Find duplicates to merge
  const duplicates = findDuplicates(memories, fullConfig.similarityThreshold);
  
  // Find clusters to summarize
  const byType = groupBy(memories, 'type');
  const toSummarize: string[][] = [];
  
  for (const [type, typeMemories] of Object.entries(byType)) {
    if (typeMemories.length >= fullConfig.minClusterSize) {
      // Find related memories within type
      const clusters = clusterBySimilarity(typeMemories, 0.85);
      for (const cluster of clusters) {
        if (cluster.length >= fullConfig.minClusterSize) {
          toSummarize.push(cluster.map(m => m.id));
        }
      }
    }
  }
  
  // Find old memories to archive
  const toArchive = findArchivableMemories(memories, fullConfig.maxAgeDays);
  
  return {
    merge: duplicates,
    summarize: toSummarize,
    archive: toArchive,
  };
}

function groupBy<T>(array: T[], key: keyof T): Record<string, T[]> {
  return array.reduce((acc, item) => {
    const group = String(item[key]);
    acc[group] = acc[group] || [];
    acc[group].push(item);
    return acc;
  }, {} as Record<string, T[]>);
}

function clusterBySimilarity(memories: Memory[], threshold: number): Memory[][] {
  const clusters: Memory[][] = [];
  const assigned = new Set<string>();
  
  for (const memory of memories) {
    if (assigned.has(memory.id)) continue;
    
    const cluster = [memory];
    assigned.add(memory.id);
    
    for (const other of memories) {
      if (assigned.has(other.id)) continue;
      
      const similarity = cosineSimilarity(memory.embedding, other.embedding);
      if (similarity >= threshold) {
        cluster.push(other);
        assigned.add(other.id);
      }
    }
    
    clusters.push(cluster);
  }
  
  return clusters;
}