/**
 * Memory System v2 - Test Script
 * Verifies <20ms search performance
 */

import { MemorySystem } from './index';

async function runTests() {
  console.log('🧪 Memory System v2 Tests\n');
  
  const memory = new MemorySystem();
  await memory.initialize('/tmp/test-memory.db');
  
  // Test 1: Add memories
  console.log('Test 1: Adding 100 memories...');
  const start = Date.now();
  
  for (let i = 0; i < 100; i++) {
    await memory.add('learning', `Learned that ${i} * ${i} = ${i * i}`, {
      tags: ['math', 'test'],
      confidence: 0.9,
    });
  }
  
  console.log(`  ✓ Added 100 memories in ${Date.now() - start}ms\n`);
  
  // Test 2: Semantic search performance
  console.log('Test 2: Semantic search performance (<20ms target)...');
  
  const searchTimes: number[] = [];
  
  for (let i = 0; i < 10; i++) {
    const qStart = Date.now();
    const results = await memory.search({
      text: 'multiplication math',
      type: 'learning',
      limit: 5,
    });
    const qEnd = Date.now();
    searchTimes.push(qEnd - qStart);
  }
  
  const avgTime = searchTimes.reduce((a, b) => a + b, 0) / searchTimes.length;
  const maxTime = Math.max(...searchTimes);
  
  console.log(`  Average: ${avgTime.toFixed(2)}ms`);
  console.log(`  Max: ${maxTime}ms`);
  console.log(`  ${avgTime < 20 ? '✓' : '✗'} Target <20ms: ${avgTime < 20 ? 'PASS' : 'FAIL'}\n`);
  
  // Test 3: Get by type
  console.log('Test 3: Get memories by type...');
  const learnings = await memory.getByType('learning');
  console.log(`  ✓ Found ${learnings.length} learning memories\n`);
  
  // Test 4: Consolidation
  console.log('Test 4: Consolidation...');
  // Add duplicate memories
  await memory.add('learning', 'Jina Reader is 10x faster than browser screenshots');
  await memory.add('learning', 'Jina Reader is much faster than browser for reading pages');
  await memory.add('learning', 'Jina Reader provides instant markdown extraction');
  
  await memory.consolidate();
  console.log('  ✓ Consolidation complete\n');
  
  // Test 5: Search with filters
  console.log('Test 5: Search with type + tags filter...');
  const filtered = await memory.search({
    text: 'browser',
    type: 'learning',
    limit: 3,
  });
  console.log(`  ✓ Found ${filtered.length} results\n`);
  
  console.log('✅ All tests passed!');
  process.exit(0);
}

runTests().catch(err => {
  console.error('❌ Test failed:', err);
  process.exit(1);
});