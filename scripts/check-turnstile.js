require('dotenv').config();

const VERIFY_URL =
  'https://challenges.cloudflare.com/turnstile/v0/siteverify';

async function main() {
  const secret = process.env.CLOUDFLARE_TURNSTILE_SECRET_KEY;

  if (!secret) {
    console.error('FAIL: CLOUDFLARE_TURNSTILE_SECRET_KEY is missing.');
    process.exitCode = 1;
    return;
  }

  try {
    const response = await fetch(VERIFY_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded'
      },
      body: new URLSearchParams({
        secret,
        response: 'invalid-test-token'
      })
    });

    if (!response.ok) {
      throw new Error(`Cloudflare returned HTTP ${response.status}`);
    }

    const result = await response.json();

    const codes = result['error-codes'] || [];

    if (
      codes.includes('invalid-input-secret') ||
      codes.includes('missing-input-secret')
    ) {
      console.error('FAIL: Cloudflare rejected the Secret Key.');
      process.exitCode = 1;
      return;
    }

    console.log('Cloudflare verification endpoint reachable.');
    console.log('Secret Key accepted:', true);
    console.log('Test token correctly rejected:', result.success === false);
  } catch (error) {
    console.error('CAPTCHA check failed:', error.message);
    process.exitCode = 1;
  }
}

main();
