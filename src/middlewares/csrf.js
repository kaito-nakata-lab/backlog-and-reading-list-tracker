'use strict';

const crypto = require('node:crypto');

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function ensureCsrfToken(req, res, next) {
  if (!req.session) {
    return next(new Error('Session middleware must be registered before CSRF middleware'));
  }
  if (!req.session.csrfToken) {
    req.session.csrfToken = crypto.randomBytes(32).toString('hex');
  }
  res.locals.csrfToken = req.session.csrfToken;
  next();
}

function verifyCsrfToken(req, res, next) {
  if (SAFE_METHODS.has(req.method)) {
    return next();
  }

  const sessionToken = req.session?.csrfToken;
  const submittedToken =
    (req.body && typeof req.body._csrf === 'string' ? req.body._csrf : null) ||
    req.get('x-csrf-token');

  if (!sessionToken || !submittedToken) {
    return res.status(403).render('error', {
      title: '403 Forbidden',
      status: 403,
      message: 'セキュリティトークン（CSRF）が見つかりません。ページを再読み込みしてからやり直してください。',
    });
  }

  const sessionBuf = Buffer.from(sessionToken, 'utf8');
  const submittedBuf = Buffer.from(submittedToken, 'utf8');

  if (sessionBuf.length !== submittedBuf.length || !crypto.timingSafeEqual(sessionBuf, submittedBuf)) {
    return res.status(403).render('error', {
      title: '403 Forbidden',
      status: 403,
      message: 'セキュリティトークン（CSRF）が無効です。ページを再読み込みしてからやり直してください。',
    });
  }

  next();
}

module.exports = { ensureCsrfToken, verifyCsrfToken };