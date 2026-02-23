# Memory System v2.1 (Master Builder Spec)

**Semantic, scoped long-term memory for autonomous agents with safety controls, schema-validated writes, reversible consolidation, and fast retrieval via cached embeddings.**

This skill replaces flat markdown memory with a structured memory OS:
- **Typed memory** — conversations, learnings, facts, tasks, preferences
- **Scoped storage** — project/user/session boundaries prevent cross-contamination
- **Safe writes** — secret redaction + policies
- **Reversible consolidation** — no destructive merges
- **Deterministic retrieval** — filters + ranking

---

## Execution Contract

### When to use
- You need long-term recall across sessions (preferences, facts, learnings, tasks)
- You need "search by meaning" rather than keyword grep
- You want memory to be queryable, deduped, and resumable after crashes

### When NOT to use
- **Storing secrets** (API keys, private keys, passwords, session tokens)
- **Storing raw chat logs indiscriminately** ("everything the agent saw")
- **Storing ephemeral scratchpad content** (use short-term / session memory elsewhere)

### Hard requirements
- All writes **MUST** include: `type`, `content`, `scope`
- All writes **MUST** pass safety scan (redaction + blocklist)
- Consolidation **MUST** be reversible (supersede/cluster, never delete originals by default)

---

## Memory Types (Typed + Purposeful)

### 1) conversation
- High-level summary of a conversation outcome or context
- Avoid raw transcripts unless required; prefer "decision summaries"

### 2) learning
- Patterns, lessons, what worked/failed, heuristics

### 3) fact
- Stable, verifiable constants and configuration hints
- **NO credentials/secrets**. Use secret pointers only (see Safety)

### 4) task
- Active work items, blockers, next steps

### 5) preference
- User preferences, routing choices, style constraints

---

## Scope Model (Prevents Memory Bleed)

Every memory is written with a **scope**:

| Scope | Usage |
|-------|-------|
| `global` | Cross-project patterns, universal learnings |
| `project:<name>` | Project-specific context (DEFAULT) |
| `user:<id>` | User preferences, stable user context |
| `session:<id>` | Ephemeral session memory (expires/consolidates) |

**Rules:**
- Default scope = `project:<current>`
- `user:<id>` memories **MUST** be preferences or stable user context (no sensitive personal info)
- `session:<id>` memories expire or get consolidated into higher-level learnings

---

## Safety Model (Non-Negotiable)

### Disallowed content (MUST reject or redact)
- API keys, private keys, seed phrases, passwords
- Session tokens, cookies, Authorization headers
- Any secret material that enables account access

### Security Policy
```typescript
const memory = new MemorySystem({
  securityPolicy: {
    mode: 'reject',  // 'reject' | 'redact' | 'warn'
    // reject = throw error if secrets detected (default for fact/preference)
    // redact = store with [REDACTED] placeholders
    // warn = console.warn but store anyway
  }
});
```

### Redaction
- Apply secret detectors to content and metadata
- Store redacted content by default
- If a secret is required, store **ONLY a pointer**:
  - `secret://openai_api_key`
  - `secret://polygent_signing_key`

### Fact type restrictions
- **Allowed**: contract addresses (40-hex), public URLs, non-sensitive IDs, environment variable names (NOT values)
- **Not allowed**: credentials, tokens, raw IPs tied to personal identity

---

## Data Contract (Metadata Schema)

All memory writes accept optional metadata, but metadata must follow:

**Common fields:**
- `tags`: string[]
- `confidence`: number (0.0–1.0)
- `source`: string (telegram|github|runtime|manual)
- `timestamp`: number (ms)

**Type-specific:**
- `task`: `priority` (low|medium|high|critical), `status` (open|blocked|done)
- `preference`: `category` (model-routing|tone|format|workflow)

---

## API Usage

### Initialize

```typescript
import { MemorySystem } from '@baised/memory-system-v2';

const memory = new MemorySystem({
  dbPath: "~/.baised/memory.db",
  openaiApiKey: process.env.OPENAI_API_KEY,
  securityPolicy: { mode: 'reject' }  // strict mode
});

await memory.initialize();
```

### Add memory (scoped)

```typescript
await memory.add(
  'learning',
  'Browser cascade: API -> Jina -> text browser -> full browser (use fastest viable)',
  {
    scope: 'project:baised',
    tags: ['performance', 'retrieval'],
    confidence: 1.0,
    source: 'runtime',
    timestamp: Date.now()
  }
);
```

### Search memory (meaning + filters)

```typescript
const results = await memory.search({
  text: 'fast text extraction',
  scope: 'project:baised',
  type: 'learning',
  limit: 5,
  minConfidence: 0.7,
  includeArchived: false  // default
});

// [{ memory, similarity, explain? }, ...]
```

---

## Retrieval Semantics (Deterministic)

**Ranking:**
- Primary: cosine similarity
- Boosters: confidence, recency, scope match

**Filters applied first:**
- scope / type / tags / status / minConfidence

**Optional:** `explain: true` returns why each result ranked highly

**Rules:**
- Never return archived memories unless `includeArchived=true`
- Prefer higher-confidence + recently-validated facts

---

## Consolidation (Reversible, Not Destructive)

Consolidation never deletes originals by default.

### Deduplication
If similarity > 0.92 OR identical content hash:
1. Create/keep a canonical memory
2. Mark duplicates as `superseded`
3. Record `supersedes[]` links

### Clustering
If 5+ related memories:
1. Create a summary memory (type: learning or conversation)
2. Assign `cluster_id`
3. Link sources to the summary

### Archiving
If memory > 90 days and confidence < 0.5:
1. Set `status=archived`
2. Do NOT delete unless explicit user request

```typescript
await memory.consolidate();
```

---

## Performance Contract (Honest + Testable)

**Search target:**
- `<20ms median` for ~1,000 memories when embeddings are cached in memory (warm cache)
- Cold start: first query may be slower
- Embedding generation depends on API latency

**Benchmark requirements:**
Provide a `npm run benchmark` script that reports p50/p95 latency and memory count.

---

## Migration from Markdown

```typescript
const count = await memory.migrateFromMarkdown('~/memory');
console.log(`Migrated ${count} memories`);
```

**Migration rules:**
- Deduplicate during import (hash-based)
- Assign scope based on folder naming or default project scope

---

## Best Practices (Master Builder Rules)

1. **Write less, but higher-quality:** memory is for decisions, not logs
2. **Always scope writes** to avoid cross-project contamination
3. **Never store secrets**—store secret pointers only
4. **Prefer learnings** over raw conversation dumps
5. **Consolidate regularly;** stale memory is technical debt
6. **Facts must be verifiable** and should include `lastVerifiedAt` when applicable

---

## Troubleshooting

**"Search is slow"**
- Ensure cache is enabled and warmed
- Reduce scope or add tags filters
- Benchmark with warm cache

**"Memory bloat"**
- Run `consolidate()`
- Tighten write rules (higher confidence threshold)

**"Incorrect recall"**
- Lower similarity threshold can increase noise
- Use scope + type + minConfidence filters

---

## License

MIT

## Credits

- Inspired by kellyclaudeai/memory-system-v2
- Built for the BAiSED agent ecosystem