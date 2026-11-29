'use strict';

function createAuthMiddlewares(prisma) {
  async function loadCurrentUser(req, res, next) {
    res.locals.currentUser = null;
    if (!req.session?.userId) {
      return next();
    }

    const user = await prisma.user.findUnique({
      where: { id: req.session.userId },
      select: {
        id: true,
        username: true,
        role: true,
        isActive: true,
      },
    });

    if (!user || !user.isActive) {
      await new Promise((resolve) => {
        req.session.destroy(() => resolve());
      });
      return next();
    }

    req.currentUser = user;
    res.locals.currentUser = user;
    next();
  }

  function requireAuth(req, res, next) {
    if (!req.currentUser) {
      return res.redirect('/auth/login');
    }
    next();
  }

  function requireAdmin(req, res, next) {
    if (!req.currentUser) {
      return res.redirect('/auth/login');
    }
    if (req.currentUser.role !== 'ADMIN') {
      return res.status(403).render('error', {
        title: '403 Forbidden',
        status: 403,
        message: 'このページにアクセスするには管理者権限が必要です。',
      });
    }
    next();
  }

  return { loadCurrentUser, requireAuth, requireAdmin };
}

module.exports = { createAuthMiddlewares };