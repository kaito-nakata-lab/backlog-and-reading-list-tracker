'use strict';

const express = require('express');
const bcrypt = require('bcryptjs');
const rateLimit = require('express-rate-limit');

const USERNAME_PATTERN = /^[a-zA-Z0-9_-]{3,30}$/;

function saveSession(req) {
  return new Promise((resolve, reject) => {
    req.session.save((err) => (err ? reject(err) : resolve()));
  });
}

function regenerateSession(req) {
  return new Promise((resolve, reject) => {
    req.session.regenerate((err) => (err ? reject(err) : resolve()));
  });
}

function createAuthRouter(prisma) {
  const router = express.Router();

  const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 50,
    standardHeaders: true,
    legacyHeaders: false,
    message: 'リクエストが多すぎます。しばらく時間を置いてから再度お試しください。',
  });

  router.get('/register', (req, res) => {
    if (req.currentUser) {
      return res.redirect('/');
    }
    res.render('auth/register', {
      title: '新規ユーザー登録',
      error: null,
      username: '',
    });
  });

  router.post('/register', authLimiter, async (req, res) => {
    const username = typeof req.body.username === 'string' ? req.body.username.trim() : '';
    const password = typeof req.body.password === 'string' ? req.body.password : '';
    const passwordConfirm = typeof req.body.passwordConfirm === 'string' ? req.body.passwordConfirm : '';

    if (!USERNAME_PATTERN.test(username)) {
      return res.status(400).render('auth/register', {
        title: '新規ユーザー登録',
        error: 'ユーザー名は3〜30文字の半角英数字、アンダースコア(_)、ハイフン(-)で入力してください。',
        username,
      });
    }

    if (password.length < 8 || password.length > 100) {
      return res.status(400).render('auth/register', {
        title: '新規ユーザー登録',
        error: 'パスワードは8文字以上100文字以下で入力してください。',
        username,
      });
    }

    if (password !== passwordConfirm) {
      return res.status(400).render('auth/register', {
        title: '新規ユーザー登録',
        error: '確認用パスワードが一致しません。',
        username,
      });
    }

    const existing = await prisma.user.findUnique({ where: { username } });
    if (existing) {
      return res.status(409).render('auth/register', {
        title: '新規ユーザー登録',
        error: 'そのユーザー名はすでに使用されています。',
        username,
      });
    }

    const passwordHash = await bcrypt.hash(password, 12);
    // 権限昇格を防ぐため、登録時は常に role: 'USER' 固定
    const user = await prisma.user.create({
      data: {
        username,
        passwordHash,
        role: 'USER',
        isActive: true,
      },
    });

    await regenerateSession(req);
    req.session.userId = user.id;
    await saveSession(req);

    res.redirect('/');
  });

  router.get('/login', (req, res) => {
    if (req.currentUser) {
      return res.redirect('/');
    }
    res.render('auth/login', {
      title: 'ログイン',
      error: null,
      notice: typeof req.query.notice === 'string' ? req.query.notice : null,
      username: '',
    });
  });

  router.post('/login', authLimiter, async (req, res) => {
    const username = typeof req.body.username === 'string' ? req.body.username.trim() : '';
    const password = typeof req.body.password === 'string' ? req.body.password : '';

    const user = await prisma.user.findUnique({ where: { username } });
    if (!user) {
      return res.status(401).render('auth/login', {
        title: 'ログイン',
        error: 'ユーザー名またはパスワードが正しくありません。',
        notice: null,
        username,
      });
    }

    const isValid = await bcrypt.compare(password, user.passwordHash);
    if (!isValid) {
      return res.status(401).render('auth/login', {
        title: 'ログイン',
        error: 'ユーザー名またはパスワードが正しくありません。',
        notice: null,
        username,
      });
    }

    if (!user.isActive) {
      return res.status(403).render('auth/login', {
        title: 'ログイン',
        error: 'このアカウントは管理者によって停止されています。',
        notice: null,
        username,
      });
    }

    await regenerateSession(req);
    req.session.userId = user.id;
    await saveSession(req);

    res.redirect('/');
  });

  router.post('/logout', async (req, res) => {
    await new Promise((resolve) => {
      req.session.destroy(() => resolve());
    });
    res.redirect('/auth/login');
  });

  return router;
}

module.exports = { createAuthRouter };