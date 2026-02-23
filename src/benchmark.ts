/**
 * Memory System Benchmark
 * 
 * Reports p50/p95 latency and memory count
 */

import { MemorySystem } from './index';

async function benchmark() {
  console.log('🧪 Memory System v2.1 Benchmark\n');
  
  const memory = new MemorySystem();
  await memory.initialize({ dbPath: '/tmp/benchmark-memory.db' });
  
  const counts = [100, 500, 1000];
  
  for (const count of counts) {
    console.log(`\n--- Testing with ${count} memories ---`);
    
    // Add memories
    const addStart = Date.now();
    for (let i = 0; i < count; i++) {
      await memory.add(
        'learning',
        `Test memory ${i}: Browser automation is ${i % 2 === 0 ? 'fast' : 'slow'}`,
        { tags: ['test', `tag-${i % 10}`], confidence: 0.8 + Math.random() * 0.2 },
        'project:benchmark'
      );
    }
    const addDuration = Date.now() - addStart;
    console.log(`Add ${count} memories: ${addDuration}ms (${(addDuration/count).toFixed(2)}ms avg)`);
    
    // Warm up cache
    await memory.search({ text: 'browser automation', scope: 'project:benchmark', limit: 10 });
    
    // Benchmark search (warm cache)
    const searchTimes: number[] = [];
    const queries = [
      'browser automation',
      'fast performance',
      'slow queries',
      'cache warmup',
      'semantic search',
    ];
    
    for (let i = 0; i < 20; i++) {
      const query = queries[i % queries.length];
      const start = Date.now();
      await memory.search({ text: query, scope: 'project:benchmark', limit: 5 });
      searchTimes.push(Date.now() - start);
    }
    
    searchTimes.sort((a, b) => a - b);
    const p50 = searchTimes[Math.floor(searchTimes.length * 0.5)];
    const p95 = searchTimes[Math.floor(searchTimes.length * 0.95)];
    
    console.log(`Search latency (warm cache):`);
    console.log(`  p50: ${p50}ms`);
    console.log(`  p95: ${p95}ms`);
    console.log(`  min: ${searchTimes[0]}ms`);
    console.log(`  max: ${searchTimes[searchTimes.length - 1]}ms`);
  }
  
  // Stats
  const stats = await memory.getStats();
  console.log('\n--- Final Stats ---');
  console.log(`Total memories: ${stats.total}`);
  console.log(`By type:`, stats.byType);
  
  console.log('\n✅ Benchmark complete');
  process.exit(0);
}

benchmark().catch(err => {
  console.error('Benchmark failed:', err);
  process.exit(1);
});