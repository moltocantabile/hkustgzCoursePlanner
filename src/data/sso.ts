import * as oidc from 'openid-client';

const key = 'coursehelper-sso-request';

async function configuration(){
  if (!HKUST_SSO_CLIENT_ID || location.protocol !== 'https:') throw new Error();
  const config = await oidc.discovery(new URL('https://sso.hkust-gz.edu.cn'), HKUST_SSO_CLIENT_ID, undefined, oidc.None());
  oidc.enableNonRepudiationChecks(config);
  return config;
}

export async function startSignIn(): Promise<void>{
  try{
    const config = await configuration();
    const verifier = oidc.randomPKCECodeVerifier();
    const state = oidc.randomState();
    const nonce = oidc.randomNonce();
    const redirect = location.origin + location.pathname;
    const url = oidc.buildAuthorizationUrl(config, {
      redirect_uri: redirect, scope: 'openid profile', state, nonce,
      code_challenge_method: 'S256', code_challenge: await oidc.calculatePKCECodeChallenge(verifier)
    });
    sessionStorage.setItem(key, JSON.stringify({ verifier, state, nonce, redirect, expiresAt: Date.now() + 600_000 }));
    location.assign(url.href);
  }catch{
    throw new Error('Could not start HKUST(GZ) sign-in. Check the site configuration and browser storage.');
  }
}

export async function finishSignIn(): Promise<{ name: string, expiresAt: number } | null>{
  const url = new URL(location.href);
  if (!HKUST_SSO_CLIENT_ID || (!url.searchParams.has('code') && !url.searchParams.has('error'))) return null;
  try{
    const redirect = url.origin + url.pathname;
    history.replaceState(null, '', redirect);
    const raw = sessionStorage.getItem(key);
    sessionStorage.removeItem(key);
    const tx = JSON.parse(raw || 'null');
    if (!tx || tx.redirect !== redirect || !(tx.expiresAt > Date.now()) || !tx.verifier || !tx.nonce ||
        !tx.state || tx.state !== url.searchParams.get('state') || url.searchParams.has('error')) throw new Error();
    const tokens = await oidc.authorizationCodeGrant(await configuration(), url, {
      pkceCodeVerifier: tx.verifier, expectedState: tx.state, expectedNonce: tx.nonce
    });
    const profile = tokens.claims();
    const expiresAt = profile.exp * 1000;
    if (expiresAt <= Date.now()) throw new Error();
    const name = [profile.display_name, profile.name, profile.preferred_username]
      .find((v): v is string => typeof v === 'string' && !!v.trim());
    return { name: name || 'HKUST(GZ) account', expiresAt };
  }catch{
    throw new Error('HKUST(GZ) sign-in failed or expired. Please try again.');
  }
}
