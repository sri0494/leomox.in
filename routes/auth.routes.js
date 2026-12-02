'use strict';

const express = require('express');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const { sql } = require('../db');
const { requireAuth } = require('../middleware/auth');
const audit = require('../utils/audit');
const verifyTurnstile = require('../utils/turnstile');

const router = express.Router();

const JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN || '8h';

// Generate JWT token
function signToken(user) {
  return jwt.sign(
    {
      id: user.id,
      name: user.name,
      role: user.role
    },
    process.env.JWT_SECRET,
    { expiresIn: JWT_EXPIRES_IN }
  );
}

// Return public user details
function publicUser(user) {
  return {
    id: user.id,
    name: user.name,
    role: user.role,
    active: user.active
  };
}

// GET /api/auth/captcha-config  (public: frontend needs the Turnstile site key)
router.get('/captcha-config', (req, res) => {
  const siteKey = process.env.CLOUDFLARE_TURNSTILE_SITE_KEY || '';
  const enabled = !!(siteKey && process.env.CLOUDFLARE_TURNSTILE_SECRET_KEY);
  res.json({ enabled, siteKey: enabled ? siteKey : '' });
});

// Dummy hash so unknown-user logins take the same time as wrong-password ones
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 10);

// POST /api/auth/login
router.post('/login', async (req, res) => {
  try {
    const { id, password, captchaToken } = req.body || {};

    // Validate login fields
    if (!id || !password) {
      return res.status(400).json({
        error: 'User ID and password are required'
      });
    }

    // Verify Cloudflare Turnstile CAPTCHA
    const captchaValid = await verifyTurnstile(
      captchaToken,
      req.ip
    );

    if (!captchaValid) {
      return res.status(403).json({
        error: 'CAPTCHA verification failed. Please try again.',
        captcha: true
      });
    }

    // Find user
    const rows = await sql`
      SELECT * FROM users
      WHERE id = ${String(id).trim()}
    `;

    const user = rows[0];

    if (!user) {
      await bcrypt.compare(String(password), DUMMY_HASH);
      return res.status(401).json({
        error: 'Invalid user ID or password'
      });
    }

    // Check account status
    if (!user.active) {
      return res.status(403).json({
        error: 'This account has been disabled. Contact an administrator.'
      });
    }

    // Verify password
    const passwordValid = await bcrypt.compare(
      String(password),
      user.password
    );

    if (!passwordValid) {
      return res.status(401).json({
        error: 'Invalid user ID or password'
      });
    }

    // Generate token
    const token = signToken(user);

    // Record login activity
    await audit.log(req, {
      action: 'login',
      module: 'auth',
      recordId: user.id
    });

    return res.json({
      token,
      user: publicUser(user)
    });

  } catch (err) {
    console.error('Login error:', err);
    return res.status(500).json({
      error: 'Login failed'
    });
  }
});

// POST /api/auth/logout
router.post('/logout', requireAuth, async (req, res) => {
  try {
    await audit.log(req, {
      action: 'logout',
      module: 'auth',
      recordId: req.user.id
    });

    return res.json({ ok: true });

  } catch (err) {
    console.error('Logout error:', err);
    return res.status(500).json({
      error: 'Logout failed'
    });
  }
});

// GET /api/auth/me
router.get('/me', requireAuth, async (req, res) => {
  try {
    const rows = await sql`
      SELECT id, name, role, active
      FROM users
      WHERE id = ${req.user.id}
    `;

    const user = rows[0];

    if (!user || !user.active) {
      return res.status(401).json({
        error: 'Session no longer valid'
      });
    }

    return res.json({ user });

  } catch (err) {
    console.error('Auth/me error:', err);
    return res.status(500).json({
      error: 'Server error'
    });
  }
});

// POST /api/auth/change-password
router.post('/change-password', requireAuth, async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body || {};

    if (!currentPassword || !newPassword) {
      return res.status(400).json({
        error: 'Current and new password are required'
      });
    }

    if (String(newPassword).length < 6) {
      return res.status(400).json({
        error: 'New password must be at least 6 characters'
      });
    }

    const rows = await sql`
      SELECT * FROM users
      WHERE id = ${req.user.id}
    `;

    const user = rows[0];

    if (!user) {
      return res.status(404).json({
        error: 'User not found'
      });
    }

    const passwordValid = await bcrypt.compare(
      String(currentPassword),
      user.password
    );

    if (!passwordValid) {
      return res.status(401).json({
        error: 'Current password is incorrect'
      });
    }

    const hash = await bcrypt.hash(
      String(newPassword),
      12
    );

    await sql`
      UPDATE users
      SET password = ${hash}
      WHERE id = ${user.id}
    `;

    await audit.log(req, {
      action: 'change_password',
      module: 'auth',
      recordId: user.id
    });

    return res.json({ ok: true });

  } catch (err) {
    console.error('Change password error:', err);
    return res.status(500).json({
      error: 'Server error'
    });
  }
});

module.exports = router;
