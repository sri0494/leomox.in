
// POST /api/auth/login
router.post('/login', async (req, res) => {
  try {
    const { id, password, captchaToken } = req.body || {};

    if (!id || !password) {
      return res.status(400).json({
        error: 'User ID and password are required'
      });
    }

    // Verify Cloudflare Turnstile CAPTCHA
    const captchaValid = await verifyTurnstile(captchaToken, req.ip);

    if (!captchaValid) {
      return res.status(403).json({
        error: 'CAPTCHA verification failed. Please try again.'
      });
    }

    const rows = await sql`
      SELECT * FROM users WHERE id = ${String(id).trim()}
    `;

    const user = rows[0];

    if (!user) {
      return res.status(401).json({
        error: 'Invalid user ID or password'
      });
    }

    if (!user.active) {
      return res.status(403).json({
        error: 'This account has been disabled. Contact an administrator.'
      });
    }

    const ok = await bcrypt.compare(String(password), user.password);

    if (!ok) {
      return res.status(401).json({
        error: 'Invalid user ID or password'
      });
    }

    const token = signToken(user);

    await audit.log(req, {
      action: 'login',
      module: 'auth',
      recordId: user.id
    });

    res.json({ token, user: publicUser(user) });

  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ error: 'Login failed' });
  }
});
