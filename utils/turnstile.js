'use strict';

const VERIFY_URL =
  'https://challenges.cloudflare.com/turnstile/v0/siteverify';

async function verifyTurnstile(token, remoteIp) {
  const secret = process.env.CLOUDFLARE_TURNSTILE_SECRET_KEY;

  if (!secret || !token) return false;

  try {
    const body = new URLSearchParams({
      secret,
      response: token
    });

    if (remoteIp) body.append('remoteip', remoteIp);

    const response = await fetch(VERIFY_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded'
      },
      body,
      signal: AbortSignal.timeout(8000)
    });

    if (!response.ok) return false;

    const result = await response.json();
    if (result.success !== true) {
      console.warn('Turnstile rejected:', (result['error-codes'] || []).join(', '));
    }
    return result.success === true;
  } catch (error) {
    console.error('Turnstile verification failed:', error.message);
    return false;
  }
}

module.exports = verifyTurnstile;