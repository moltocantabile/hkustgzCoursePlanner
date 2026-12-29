import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import test from 'node:test';
import { finishSignIn, startSignIn } from '../src/data/sso.ts';

test('public SSO checks the callback, verifies the ID token and discards credentials', async t => {
  const issuer = 'https://sso.hkust-gz.edu.cn';
  const redirect = 'https://example.org/planner/';
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const storage = new Map();
  let request, fault, exchanges = 0;
  globalThis.location = Object.assign(new URL(redirect + '?view=all#top'), { assign(url){ request = new URL(url); } });
  globalThis.history = { replaceState(_, __, url){ location.href = url; } };
  Object.defineProperty(globalThis, 'sessionStorage', { value: {
    setItem: (k,v) => storage.set(k,v), getItem: k => storage.get(k), removeItem: k => storage.delete(k)
  }, configurable: true });
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(new URL(url).origin, issuer);
    if (url === issuer + '/.well-known/openid-configuration') return Response.json({
      issuer, authorization_endpoint: issuer + '/authorize', token_endpoint: issuer + '/token', jwks_uri: issuer + '/jwks'
    });
    if (url === issuer + '/jwks') return Response.json({ keys: [publicKey.export({ format: 'jwk' })] });
    assert.equal(url, issuer + '/token');
    assert.equal(location.href, redirect);
    assert.equal(storage.size, 0);
    const body = new URLSearchParams(init.body);
    assert.equal(body.get('redirect_uri'), redirect);
    assert.equal(body.get('client_id'), 'planner');
    assert.equal(body.has('client_secret'), false);
    assert.equal(createHash('sha256').update(body.get('code_verifier')).digest('base64url'), request.searchParams.get('code_challenge'));
    exchanges++;
    const encode = o => Buffer.from(JSON.stringify(o)).toString('base64url');
    const claims = { iss: issuer, aud: 'planner', sub: '123', name: 'Test', exp, iat: exp - 3600,
      nonce: fault === 'nonce' ? 'wrong' : request.searchParams.get('nonce') };
    const input = encode({ alg: 'RS256' }) + '.' + encode(claims);
    const signature = sign('sha256', Buffer.from(fault === 'signature' ? 'wrong' : input), privateKey);
    return Response.json({ token_type: 'Bearer', access_token: 'unused', id_token: input + '.' + signature.toString('base64url') });
  });
  globalThis.HKUST_SSO_CLIENT_ID = '';
  assert.equal(await finishSignIn(), null);
  await assert.rejects(startSignIn(), /Could not start/);
  globalThis.HKUST_SSO_CLIENT_ID = 'planner';
  assert.equal(await finishSignIn(), null);
  for (fault of ['expired', 'denied', 'state', 'nonce', 'signature', null]){
    await startSignIn();
    const p = request.searchParams;
    assert.equal(request.origin + request.pathname, issuer + '/authorize');
    assert.equal(p.get('scope'), 'openid profile');
    assert.equal(p.get('response_type'), 'code');
    assert.equal(p.get('redirect_uri'), redirect);
    assert.equal(p.get('code_challenge_method'), 'S256');
    assert.ok(p.get('nonce') && p.get('state'));
    if (fault === 'expired'){
      const [[key, tx]] = storage;
      storage.set(key, JSON.stringify({ ...JSON.parse(tx), expiresAt: Date.now() - 1 }));
    }
    const result = fault === 'denied' ? 'error=access_denied' : 'code=test';
    const callback = redirect + '?' + result + '&state=' + (fault === 'state' ? 'wrong' : p.get('state'));
    location.href = callback;
    if (fault) await assert.rejects(finishSignIn(), /sign-in failed/);
    else assert.deepEqual(await finishSignIn(), { name: 'Test', expiresAt: exp * 1000 });
    assert.equal(location.href, redirect);
    assert.equal(storage.size, 0);
    location.href = callback;
    await assert.rejects(finishSignIn(), /sign-in failed/);
  }
  assert.equal(exchanges, 3);
});
