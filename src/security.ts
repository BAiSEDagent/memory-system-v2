/**
 * Secret Detection and Redaction
 * 
 * Prevents credential leakage in memory storage
 */

export interface RedactionResult {
  content: string;
  redacted: boolean;
  redactionCount: number;
  redactedPatterns: string[];
}

// Patterns that indicate secrets
const SECRET_PATTERNS = [
  // API keys
  /\b(sk-[a-zA-Z0-9]{20,})\b/g,
  /\b(api[_-]?key[_-]?[:=]?\s*[a-zA-Z0-9]{16,})\b/gi,
  
  // Private keys (common formats)
  /-----BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY-----/g,
  /\b(0x)?[a-fA-F0-9]{64}\b/g,  // Ethereum private key
  
  // Passwords and tokens
  /\b(password[:=]?\s*\S{8,})\b/gi,
  /\b(token[:=]?\s*[a-zA-Z0-9]{16,})\b/gi,
  /\b(secret[:=]?\s*\S{8,})\b/gi,
  
  // Session/auth headers
  /\b(Bearer\s+[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+)\b/g,  // JWT
  /\b(session[_-]?id[:=]?\s*[a-zA-Z0-9]{16,})\b/gi,
  
  // Environment variable values (not names)
  /\b([A-Z_]+_(?:KEY|TOKEN|SECRET|PASSWORD)=)([^\s"']+)\b/g,
];

// Allowed patterns (not secrets)
const ALLOWED_PATTERNS = [
  // Contract addresses (public)
  /\b(0x[a-fA-F0-9]{40})\b/g,
  // ENS names
  /\b([a-z0-9-]+\.eth)\b/g,
  // Public URLs
  /\bhttps:\/\/[^\s"']+\b/g,
];

/**
 * Detect and redact secrets from content
 * Returns redacted content + metadata about what was removed
 */
export function redactSecrets(content: string): RedactionResult {
  let redacted = content;
  let count = 0;
  const patterns: string[] = [];
  
  for (const pattern of SECRET_PATTERNS) {
    const matches = content.match(pattern);
    if (matches) {
      for (const match of matches) {
        // Check if it's actually a public address (false positive)
        if (isPublicAddress(match)) continue;
        
        redacted = redacted.replace(match, `[REDACTED:${detectType(match)}]`);
        count++;
        patterns.push(detectType(match));
      }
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
export function containsSecrets(content: string): { hasSecrets: boolean; types: string[] } {
  const types: string[] = [];
  
  for (const pattern of SECRET_PATTERNS) {
    const matches = content.match(pattern);
    if (matches) {
      for (const match of matches) {
        if (!isPublicAddress(match)) {
          types.push(detectType(match));
        }
      }
    }
  }
  
  return {
    hasSecrets: types.length > 0,
    types: [...new Set(types)],
  };
}

/**
 * Create a secret pointer instead of storing the value
 */
export function createSecretPointer(secretName: string): string {
  return `secret://${secretName}`;
}

function isPublicAddress(match: string): boolean {
  // Ethereum address (40 hex chars after 0x) - public
  if (/^0x[a-fA-F0-9]{40}$/.test(match)) return true;
  // ENS name - public
  if (/\.eth$/.test(match)) return true;
  return false;
}

function detectType(match: string): string {
  if (match.startsWith('sk-')) return 'api_key';
  if (match.includes('PRIVATE KEY')) return 'private_key';
  if (/^0x[a-f0-9]{64}$/i.test(match)) return 'private_key';
  if (/password/i.test(match)) return 'password';
  if (/token/i.test(match)) return 'token';
  if (/secret/i.test(match)) return 'secret';
  if (/Bearer/i.test(match)) return 'jwt';
  if (/session/i.test(match)) return 'session';
  return 'sensitive';
}