import { createHash, timingSafeEqual } from 'node:crypto';

// Comparing hashes keeps the comparison the same length, and timingSafeEqual the same speed, whatever was sent
const digest = (value) => createHash('sha256').update(value).digest();

/**
 * Checks a shared secret, sent as "Authorization: Bearer <secret>" by your own server (such as a Google Apps Script
 * project), never by a browser. Several secrets can be accepted at once, so one can be replaced without downtime.
 *
 * @param {string[]} secrets The secrets accepted. Each must be at least 32 characters.
 * @returns {(request: import('express').Request) => Promise<{ caller: 'server' } | null>} The caller, or null
 */
export const sharedSecretAuth = (secrets) => {
  if (!secrets.length || secrets.some((secret) => secret.length < 32)) {
    throw new Error('Each upload secret must be at least 32 characters');
  }
  const accepted = secrets.map(digest);
  return async (request) => {
    const sent = /^Bearer\s+(\S+)$/i.exec(request.get('authorization') ?? '')?.[1];
    if (!sent) return null;
    const hash = digest(sent);
    // Every secret is compared, so the time taken doesn't reveal which one matched
    const matches = accepted.map((secret) => timingSafeEqual(secret, hash));
    return matches.includes(true) ? { caller: 'server' } : null;
  };
};
