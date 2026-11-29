'use strict';

const express = require('express');
const bcrypt = require('bcryptjs');
const rateLimit = require('express-rate-limit');

const USERNAME_PATTERN = /^[a-zA-Z0-9_-]{3,30}$/;

const NOTICE_MESSAGES = {
  username_updated: 'ユーザー名を変更しました。',
  password_updated: 'パスワードを変更しました。',
};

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

function createAccountRouter(prisma, { requireAuth }) {
  const router = express.Router();
  router.use(requireAuth);

  const accountActionLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 50,
    standardHeaders: true,
    legacyHeaders: false,
    message: 'リクエストが多すぎます。しばらく時間を置いてから再度お試しください。',
  });

  function renderAccount(res, { status = 200, error = null, notice = null, usernameInput } = {}) {
    return res.status(status).render('account/index', {
      title: 'アカウント設定',
      error,
      notice,
      usernameInput: usernameInput ?? res.locals.currentUser.username,
    });
  }

  router.get('/', (req, res) => {
    const noticeKey = typeof req.query.notice === 'string' ? req.query.notice : '';
    renderAccount(res, {
      notice: NOTICE_MESSAGES[noticeKey] || null,
    });
  });

  router.post('/username', accountActionLimiter, async (req, res) => {
    const newUsername = typeof req.body.username === 'string' ? req.body.username.trim() : '';
    const currentPassword = typeof req.body.currentPassword === 'string' ? req.body.currentPassword : '';

    if (!USERNAME_PATTERN.test(newUsername)) {
      return renderAccount(res, {
        status: 400,
        error: 'ユーザー名は3〜30文字の半角英数字、アンダースコア(_)、ハイフン(-)で入力してください。',
        usernameInput: newUsername,
      });
    }

    const user = await prisma.user.findUnique({ where: { id: req.currentUser.id } });
    const isPasswordValid = user && (await bcrypt.compare(currentPassword, user.passwordHash));
    if (!isPasswordValid) {
      return renderAccount(res, {
        status: 401,
        error: '現在のパスワードが正しくありません。',
        usernameInput: newUsername,
      });
    }

    if (newUsername === user.username) {
      return renderAccount(res, {
        status: 400,
        error: '現在と同じユーザー名です。',
        usernameInput: newUsername,
      });
    }

    const existing = await prisma.user.findUnique({ where: { username: newUsername } });
    if (existing) {
      return renderAccount(res, {
        status: 409,
        error: 'そのユーザー名はすでに使用されています。',
        usernameInput: newUsername,
      });
    }

    await prisma.user.update({
      where: { id: req.currentUser.id },
      data: { username: newUsername },
    });

    res.redirect('/account?notice=username_updated');
  });

  router.post('/password', accountActionLimiter, async (req, res) => {
    const currentPassword = typeof req.body.currentPassword === 'string' ? req.body.currentPassword : '';
    const newPassword = typeof req.body.newPassword === 'string' ? req.body.newPassword : '';
    const newPasswordConfirm = typeof req.body.newPasswordConfirm === 'string' ? req.body.newPasswordConfirm : '';

    if (newPassword.length < 8 || newPassword.length > 100) {
      return renderAccount(res, {
        status: 400,
        error: '新しいパスワードは8文字以上100文字以下で入力してください。',
      });
    }

    if (newPassword !== newPasswordConfirm) {
      return renderAccount(res, {
        status: 400,
        error: '新しいパスワード（確認）が一致しません。',
      });
    }

    const user = await prisma.user.findUnique({ where: { id: req.currentUser.id } });
    const isPasswordValid = user && (await bcrypt.compare(currentPassword, user.passwordHash));
    if (!isPasswordValid) {
      return renderAccount(res, {
        status: 401,
        error: '現在のパスワードが正しくありません。',
      });
    }

    const passwordHash = await bcrypt.hash(newPassword, 12);
    await prisma.user.update({
      where: { id: req.currentUser.id },
      data: { passwordHash },
    });

    // セキュリティ強化のためセッションIDを再発行
    await regenerateSession(req);
    req.session.userId = req.currentUser.id;
    await saveSession(req);

    res.redirect('/account?notice=password_updated');
  });

  router.post('/delete', accountActionLimiter, async (req, res) => {
    const currentPassword = typeof req.body.currentPassword === 'string' ? req.body.currentPassword : '';
    const confirmDelete = req.body.confirmDelete === 'yes';

    if (!confirmDelete) {
      return renderAccount(res, {
        status: 400,
        error: 'アカウント削除の確認チェックを入れてください。',
      });
    }

    const user = await prisma.user.findUnique({ where: { id: req.currentUser.id } });
    const isPasswordValid = user && (await bcrypt.compare(currentPassword, user.passwordHash));
    if (!isPasswordValid) {
      return renderAccount(res, {
        status: 401,
        error: '現在のパスワードが正しくありません。',
      });
    }

    // 最後の管理者が消えて管理不能になるのを防止
    if (user.role === 'ADMIN') {
      const activeAdminCount = await prisma.user.count({
        where: { role: 'ADMIN', isActive: true },
      });
      if (activeAdminCount <= 1) {
        return renderAccount(res, {
          status: 400,
          error: '有効な管理者が1名のみのため、この管理者アカウントは削除できません。',
        });
      }
    }

    await prisma.user.delete({ where: { id: user.id } });
    await new Promise((resolve) => {
      req.session.destroy(() => resolve());
    });
    res.clearCookie('tracker.sid');

    res.redirect('/auth/login?notice=account_deleted');
  });

  return router;
}

module.exports = { createAccountRouter };