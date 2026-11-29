'use strict';

const express = require('express');
const { sanitizePrefs } = require('../middlewares/preferences');

function getSafeRedirectPath(raw) {
  if (typeof raw !== 'string') return '/';
  if (!raw.startsWith('/') || raw.startsWith('//') || raw.includes('\r') || raw.includes('\n')) {
    return '/';
  }
  return raw;
}

function createPreferencesRouter() {
  const router = express.Router();

  router.post('/', (req, res) => {
    const nextPrefs = sanitizePrefs({
      theme: req.body.theme ?? req.prefs.theme,
      view: req.body.view ?? req.prefs.view,
      sort: req.body.sort ?? req.prefs.sort,
    });

    res.cookie('tracker_prefs', JSON.stringify(nextPrefs), {
      signed: true,
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      maxAge: 30 * 24 * 60 * 60 * 1000, // 30日
    });

    res.redirect(getSafeRedirectPath(req.body.returnTo));
  });

  return router;
}

module.exports = { createPreferencesRouter };