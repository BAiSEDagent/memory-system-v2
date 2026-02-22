# Memory System v2

**Semantic memory for AI agents with <20ms search.**

Replaces flat markdown memory files with a vector-based semantic search system that understands meaning, not just keywords.

## Overview

This skill provides:
- 📊 **Semantic search** — Find memories by meaning, not just keywords (<20ms)
- 🗂️ **5 memory types** — Conversations, learnings, facts, tasks, preferences
- 🔄 **Auto-consolidation** — Deduplicates and summarizes automatically
- 💾 **Persistent storage** — SQLite with in-memory cache for speed
- 🔍 **Vector embeddings** — OpenAI text-embedding-3-small (1536-dim)

## Quick Start

### 1. Install

```bash
npm install
npm run build
```

### 2. Configure

Create `~/.baised/memory-system.json`:
```json
{
  "openaiApiKey": "sk-...",
  "dbPath": "~/.baised/memory.db"
}
```

Or set environment variable:
```bash
export OPENAI_API_KEY="sk-..."
```

### 3. Use in your agent

```typescript
import { MemorySystem } from '@baised/memory-system-v2';

const memory = new MemorySystem();
await memory.initialize();

// Add a learning
await memory.add('learning', 
  'Jina Reader extracts markdown 10x faster than browser screenshots',
  { tags: ['browser', 'performance'], confidence: 0.95 }
);

// Search by meaning
const results = await memory.search({
  text: 'fast text extraction',
  type: 'learning',
  limit: 5
});
// Returns: [{ memory, similarity: 0.92 }, ...]
```

## Memory Types

### 1. Conversations
Chat history and context with users.
```typescript
await memory.add('conversation', 
  'User prefers Opus 4.6 for security audits',
  { source: 'telegram', timestamp: Date.now() }
);
```

### 2. Learnings
Lessons, patterns, what worked/failed.
```typescript
await memory.add('learning',
  'Browser cascade: API (150ms) → Jina (1200ms) → Text browser (2800ms) → Full browser (5000ms)',
  { tags: ['performance', 'browser'], confidence: 1.0 }
);
```

### 3. Facts
Constants, credentials, addresses.
```typescript
await memory.add('fact',
  'VPS IP: 72.61.138.205, API port: 3000',
  { tags: ['infrastructure', 'vps'] }
);
```

### 4. Tasks
Active work, blockers, next steps.
```typescript
await memory.add('task',
  'Fix Polygent signature bug — invalid signature errors on live orders',
  { tags: ['polygent', 'bug'], priority: 'high' }
);
```

### 5. Preferences
User likes, model routing, style choices.
```typescript
await memory.add('preference',
  'Adam prefers Sonnet 4.6 for design reviews',
  { category: 'model-routing' }
);
```

## API Reference

### `memory.add(type, content, metadata?)`

Add a new memory.

**Parameters:**
- `type`: MemoryType ('conversation' | 'learning' | 'fact' | 'task' | 'preference')
- `content`: string - The memory content
- `metadata?`: object - Optional metadata (tags, confidence, source, timestamp)

**Returns:** `Promise<Memory>`

### `memory.search(query)`

Semantic search with filters.

**Parameters:**
- `query.text?`: string - Search by text (auto-embeds)
- `query.embedding?`: number[] - Search by pre-computed embedding
- `query.type?`: MemoryType - Filter by type
- `query.tags?`: string[] - Filter by tags
- `query.limit?`: number - Max results (default: 10)
- `query.minConfidence?`: number - Minimum confidence threshold

**Returns:** `Promise<SearchResult[]>` — Memories sorted by similarity

### `memory.get(id)`

Get a specific memory by ID.

### `memory.delete(id)`

Delete a memory.

### `memory.getByType(type)`

Get all memories of a specific type.

### `memory.consolidate()`

Run auto-consolidation to:
- Deduplicate similar memories (>0.92 similarity)
- Summarize clusters of related memories
- Archive old, low-confidence memories (>90 days)

### `memory.migrateFromMarkdown(directory)`

Migrate from old flat markdown files to semantic memory.

## Performance

- **Search latency**: <20ms for 1000 memories (in-memory cache)
- **Embedding generation**: ~300ms (OpenAI API call)
- **Storage**: SQLite with persistence
- **Cache**: Hot memories kept in memory for instant access

## Consolidation Strategy

Memories are automatically consolidated based on:

1. **Similarity**: Memories >0.92 cosine similarity are merged
2. **Age**: Memories >90 days with <0.5 confidence are archived
3. **Clustering**: Groups of 5+ related memories are summarized

Run manually:
```bash
npm run consolidate
```

Or programmatically:
```typescript
await memory.consolidate();
```

## Migration from Markdown

```typescript
// Migrate existing memory files
const count = await memory.migrateFromMarkdown('~/memory');
console.log(`Migrated ${count} memories`);
```

## Testing

```bash
npm test
```

Verifies:
- ✓ Add 100 memories
- ✓ Search <20ms target
- ✓ Filter by type and tags
- ✓ Auto-consolidation

## Architecture

```
┌─────────────────┐
│   MemorySystem  │  <- Main API
└────────┬────────┘
         │
    ┌────┴────┬──────────────┐
    │         │              │
┌───▼───┐ ┌───▼────┐ ┌───────▼──────┐
│ Store │ │Embed   │ │ Consolidate  │
│(SQLite│ │(OpenAI)│ │ (Dedupe/     │
│+Cache)│ │        │ │  Summarize)  │
└───────┘ └────────┘ └──────────────┘
```

## Comparison: Old vs New

| Feature | Flat Markdown | Memory System v2 |
|---------|--------------|------------------|
| Search | grep (exact) | Semantic (<20ms) |
| Structure | Files by date | 5 typed categories |
| Deduplication | None | Auto (>0.92 sim) |
| Summarization | Manual | Auto clusters |
| Persistence | Git | SQLite |
| Query | Filename | Meaning |

## License

MIT — Free to use and modify

## Credits

Inspired by kellyclaudeai/memory-system-v2  
Built for the BAiSED agent ecosystem