/**
 * Secret Detection and Redaction
 * 
 * Prevents credential leakage in memory storage
 */

export type SecurityMode = 'reject' | 'redact' | 'warn';

export interface SecurityPolicy {
  mode: SecurityMode;
  // Type-specific defaults
  factMode?: SecurityMode;      // default: 'reject'
  preferenceMode?: SecurityMode; // default: 'reject'
  learningMode?: SecurityMode;   // default: 'redact'
  conversationMode?: SecurityMode; // default: 'redact'
}

export interface RedactionResult {
  content: string;
  redacted: boolean;
  redactionCount: number;
  redactedPatterns: string[];
}

export interface SecretCheckResult {
  hasSecrets: boolean;
  types: string[];
  matches: string[];
}

// Patterns that indicate secrets (with context requirements)
const SECRET_PATTERNS = [
  // API keys with clear prefix
  { pattern: /\b(sk-[a-zA-Z0-9]{20,})\b/g, type: 'api_key', requiresContext: false },
  { pattern: /\b(api[_-]?key\s*[:=]\s*['"]?[a-zA-Z0-9]{16,}['"]?)/gi, type: 'api_key', requiresContext: false },
  
  // Private keys with PEM headers
  { pattern: /-----BEGIN (RSA |EC |OPENSSH |PGP )?PRIVATE KEY-----[\s\S]*?-----END/g, type: 'private_key', requiresContext: false },
  
  // Passwords and tokens with labels
  { pattern: /\b(password|passwd|pwd)\s*[:=]\s*['"]?\S{8,}['"]?/gi, type: 'password', requiresContext: false },
  { pattern: /\b(token|bearer)\s*[:=]\s*['"]?[a-zA-Z0-9_-]{16,}['"]?/gi, type: 'token', requiresContext: false },
  { pattern: /\b(secret|api_secret)\s*[:=]\s*['"]?\S{8,}['"]?/gi, type: 'secret', requiresContext: false },
  
  // Session/auth with clear labels
  { pattern: /\b(session[_-]?id|session[_-]?token)\s*[:=]\s*['"]?[a-zA-Z0-9]{8,}['"]?/gi, type: 'session', requiresContext: false },
  { pattern: /\bAuthorization:\s*Bearer\s+[a-zA-Z0-9_-]+/gi, type: 'jwt', requiresContext: false },
  
  // Environment variable assignments (values only)
  { pattern: /\b([A-Z_]+_(?:KEY|TOKEN|SECRET|PASSWORD))=(['"]?)([^\s"'\n]+)\2/g, type: 'env_secret', requiresContext: false },
];

// 64-hex pattern that requires context to be considered a private key
const PRIVATE_KEY_CONTEXTS = ['private', 'secret', 'key', 'pk', 'signing', 'wallet'];

/**
 * Check if 64-hex string is likely a private key based on context
 */
function isPrivateKeyWithContext(content: string, match: string): boolean {
  // If it's exactly 64 hex chars with 0x prefix, check surrounding context
  if (!/^0x[a-fA-F0-9]{64}$/.test(match)) return false;
  
  // Find position in content
  const idx = content.toLowerCase().indexOf(match.toLowerCase());
  if (idx === -1) return false;
  
  // Get surrounding context (50 chars before/after)
  const before = content.slice(Math.max(0, idx - 50), idx).toLowerCase();
  const after = content.slice(idx + match.length, idx + match.length + 50).toLowerCase();
  const context = before + ' ' + after;
  
  // Check for private key indicators in context
  return PRIVATE_KEY_CONTEXTS.some(ctx => context.includes(ctx));
}

/**
 * Detect and redact secrets from content
 */
export function redactSecrets(content: string, mode: SecurityMode = 'redact'): RedactionResult {
  let redacted = content;
  let count = 0;
  const patterns: string[] = [];
  
  for (const { pattern, type, requiresContext } of SECRET_PATTERNS) {
    const matches = content.matchAll(pattern);
    for (const match of matches) {
      const matchedText = match[0];
      
      // Skip if requires context and doesn't have it
      if (requiresContext && !isPrivateKeyWithContext(content, matchedText)) {
        continue;
      }
      
      // Skip public addresses (40 hex chars after 0x)
      if (/^0x[a-fA-F0-9]{40}$/i.test(matchedText)) {
        continue;
      }
      
      redacted = redacted.replace(matchedText, `[REDACTED:${type}]`);
      count++;
      patterns.push(type);
    }
  }
  
  return {
    content: redacted,
    redacted: count > 0,
    redactionCount: count,
    redactedPatterns: [...new Set(patterns)],
  };
}

/**
 * Check if content contains secrets (for validation)
 */
export function containsSecrets(content: string): SecretCheckResult {
  const types: string[] = [];
  const matches: string[] = [];
  
  for (const { pattern, type, requiresContext } of SECRET_PATTERNS) {
    const found = content.matchAll(pattern);
    for (const match of found) {
      const matchedText = match[0];
      
      if (requiresContext && !isPrivateKeyWithContext(content, matchedText)) {
        continue;
      }
      
      if (/^0x[a-fA-F0-9]{40}$/i.test(matchedText)) {
        continue;
      }
      
      types.push(type);
      matches.push(matchedText.slice(0, 50)); // Truncate for logging
    }
  }
  
  return {
    hasSecrets: types.length > 0,
    types: [...new Set(types)],
    matches,
  };
}

/**
 * Apply security policy to content
 */
export function applySecurityPolicy(
  content: string,
  policy: SecurityMode,
  type?: string
): { safe: boolean; content: string; error?: string } {
  const check = containsSecrets(content);
  
  if (!check.hasSecrets) {
    return { safe: true, content };
  }
  
  switch (policy) {
    case 'reject':
      return {
        safe: false,
        content,
        error: `Security policy violation: ${check.types.join(', ')} detected. ` +
               `Use createSecretPointer() instead of storing values.`,
      };
      
    case 'warn':
      console.warn(`[Security] Secrets detected: ${check.types.join(', ')}`);
      return { safe: true, content };
      
    case 'redact':
    default:
      const redaction = redactSecrets(content, 'redact');
      console.warn(`[Security] Redacted ${redaction.redactionCount} secrets: ${redaction.redactedPatterns.join(', ')}`);
      return { safe: true, content: redaction.content };
  }
}

/**
 * Get default security mode for memory type
 */
export function getDefaultSecurityMode(type: string): SecurityMode {
  // Facts and preferences should be strict (stable data)
  if (type === 'fact' || type === 'preference') return 'reject';
  // Learnings and conversations can be redacted
  if (type === 'learning' || type === 'conversation') return 'redact';
  // Tasks might contain sensitive info
  return 'redact';
}

/**
 * Create a secret pointer instead of storing the value
 */
export function createSecretPointer(secretName: string): string {
  return `secret://${secretName}`;
}