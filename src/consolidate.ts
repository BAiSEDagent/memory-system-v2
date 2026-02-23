/**
 * Reversible Consolidation
 * 
 * Non-destructive deduplication and summarization
 * Originals are preserved, linked via supersede relationships
 */

import { Memory, ConsolidationConfig } from './types';
import { cosineSimilarity } from './embeddings';
import crypto from 'crypto';

const DEFAULT_CONFIG: ConsolidationConfig = {
  similarityThreshold: 0.92,
  maxAgeDays: 90,
  minClusterSize: 5,
  archiveThreshold: 0.5,
};

export interface ConsolidationPlan {
  toSupersede: { oldId: string; newId: string; reason: 'duplicate' | 'cluster' }[];
  toArchive: string[];
  toSummarize: string[][];
}

/**
 * Find duplicates based on content hash or high similarity
 */
export function findDuplicates(
  memories: Memory[],
  threshold: number = DEFAULT_CONFIG.similarityThreshold
): Map<string, string[]> {
  const duplicates = new Map<string, string[]>(); // canonicalId -> duplicateIds
  const processed = new Set<string>();
  
  for (const memory of memories) {
    if (processed.has(memory.id)) continue;
    if (memory.status !== 'active') continue;
    
    const cluster = [memory.id];
    
    for (const other of memories) {
      if (processed.has(other.id)) continue;
      if (other.id === memory.id) continue;
      if (other.status !== 'active') continue;
      
      // Check content hash first (exact match)
      if (memory.contentHash === other.contentHash) {
        cluster.push(other.id);
        processed.add(other.id);
        continue;
      }
      
      // Check semantic similarity
      const similarity = cosineSimilarity(memory.embedding, other.embedding);
      if (similarity >= threshold) {
        cluster.push(other.id);
        processed.add(other.id);
      }
    }
    
    if (cluster.length > 1) {
      duplicates.set(memory.id, cluster.slice(1));
    }
    
    processed.add(memory.id);
  }
  
  return duplicates;
}

/**
 * Find clusters of related memories for summarization
 */
export function findClusters(
  memories: Memory[],
  threshold: number = 0.85,
  minSize: number = DEFAULT_CONFIG.minClusterSize
): string[][] {
  const clusters: string[][] = [];
  const assigned = new Set<string>();
  
  // Group by type first
  const byType = groupBy(memories.filter(m => m.status === 'active'), 'type');
  
  for (const [type, typeMemories] of Object.entries(byType)) {
    for (const memory of typeMemories) {
      if (assigned.has(memory.id)) continue;
      
      const cluster = [memory.id];
      assigned.add(memory.id);
      
      for (const other of typeMemories) {
        if (assigned.has(other.id)) continue;
        
        const similarity = cosineSimilarity(memory.embedding, other.embedding);
        if (similarity >= threshold) {
          cluster.push(other.id);
          assigned.add(other.id);
        }
      }
      
      if (cluster.length >= minSize) {
        clusters.push(cluster);
      }
    }
  }
  
  return clusters;
}

/**
 * Find old low-confidence memories to archive
 */
export function findArchivable(
  memories: Memory[],
  maxAgeDays: number = DEFAULT_CONFIG.maxAgeDays,
  threshold: number = DEFAULT_CONFIG.archiveThreshold
): string[] {
  const cutoffTime = Date.now() - (maxAgeDays * 24 * 60 * 60 * 1000);
  
  return memories
    .filter(m => {
      if (m.status !== 'active') return false;
      const isOld = (m.metadata.timestamp || 0) < cutoffTime;
      const lowConfidence = (m.metadata.confidence || 1) < threshold;
      return isOld && lowConfidence;
    })
    .map(m => m.id);
}

/**
 * Generate summary for a cluster
 */
export function generateSummary(memories: Memory[]): string {
  const contents = memories.map(m => m.content);
  const commonPrefix = findCommonPrefix(contents);
  const keyPoints = extractKeyPoints(contents);
  
  return `Summary of ${memories.length} related memories:\n` +
         `Topic: ${commonPrefix}\n` +
         `Key points:\n${keyPoints.map(p => `- ${p}`).join('\n')}`;
}

/**
 * Plan consolidation without executing
 */
export function planConsolidation(
  memories: Memory[],
  config: Partial<ConsolidationConfig> = {}
): ConsolidationPlan {
  const fullConfig = { ...DEFAULT_CONFIG, ...config };
  
  const plan: ConsolidationPlan = {
    toSupersede: [],
    toArchive: [],
    toSummarize: [],
  };
  
  // Find duplicates
  const duplicates = findDuplicates(memories, fullConfig.similarityThreshold);
  for (const [canonicalId, duplicateIds] of duplicates.entries()) {
    for (const dupId of duplicateIds) {
      plan.toSupersede.push({
        oldId: dupId,
        newId: canonicalId,
        reason: 'duplicate',
      });
    }
  }
  
  // Find clusters
  const clusters = findClusters(memories, 0.85, fullConfig.minClusterSize);
  plan.toSummarize = clusters;
  
  // Find archivable
  plan.toArchive = findArchivable(memories, fullConfig.maxAgeDays, fullConfig.archiveThreshold);
  
  return plan;
}

// Helpers
function groupBy<T>(array: T[], key: keyof T): Record<string, T[]> {
  return array.reduce((acc, item) => {
    const k = String(item[key]);
    acc[k] = acc[k] || [];
    acc[k].push(item);
    return acc;
  }, {} as Record<string, T[]>);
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
  const allSentences = contents.flatMap(c => 
    c.split(/[.!?]+/).map(s => s.trim()).filter(s => s.length > 20)
  );
  
  const sentenceCounts = new Map<string, number>();
  for (const sentence of allSentences) {
    const normalized = sentence.toLowerCase().slice(0, 50);
    sentenceCounts.set(normalized, (sentenceCounts.get(normalized) || 0) + 1);
  }
  
  return Array.from(sentenceCounts.entries())
    .filter(([_, count]) => count > 1)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([sentence]) => sentence);
}