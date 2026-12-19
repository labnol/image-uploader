import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { sharedSecretAuth } from '../app/auth.js';

const SECRET = 'a'.repeat(64);
const NEXT = 'b'.repeat(64);
const request = (header) => ({ get: (name) => (name === 'authorization' ? header : undefined) });

describe('sharedSecretAuth', () => {
  it('accepts the secret and refuses anything else', async () => {
    const authorize = sharedSecretAuth([SECRET]);
    assert.deepEqual(await authorize(request(`Bearer ${SECRET}`)), { caller: 'server' });
    assert.equal(await authorize(request(`Bearer ${SECRET.slice(1)}`)), null);
    assert.equal(await authorize(request(`Bearer ${NEXT}`)), null);
    assert.equal(await authorize(request(SECRET)), null);
    assert.equal(await authorize(request(undefined)), null);
  });

  it('accepts either of two secrets while one replaces the other', async () => {
    const authorize = sharedSecretAuth([SECRET, NEXT]);
    assert.ok(await authorize(request(`Bearer ${SECRET}`)));
    assert.ok(await authorize(request(`Bearer ${NEXT}`)));
  });

  it('refuses to start with no secret or a short one', () => {
    assert.throws(() => sharedSecretAuth([]), /at least 32/);
    assert.throws(() => sharedSecretAuth(['short']), /at least 32/);
  });
});
