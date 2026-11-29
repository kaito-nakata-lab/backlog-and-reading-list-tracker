'use strict';

const path = require('node:path');
const express = require('express');
const helmet = require('helmet');
const cookieParser = require('cookie-parser');
const session = require('express-session');
const PgSession = require('connect-pg-simple')(session);

const { ensureCsrfToken, verifyCsrfToken } = require('./middlewares/csrf');
const { loadPreferences } = require('./middlewares/preferences');
const { createAuthMiddlewares } = require('./middlewares/auth');
const { createAuthRouter } = require('./routes/auth');
const { createItemsRouter } = require('./routes/items');
const { createPreferencesRouter } = require('./routes/preferences');
const { createAdminRouter } = require('./routes/admin');
const { createAccountRouter } = require('./routes/account');

function createApp({ prisma, pool, sessionSecret }) {
  if (!sessionSecret) {
    throw new Error('SESSION_SECRET is not configured');
  }

  const app = express();
  const isProd = process.env.NODE_ENV === 'production';

  if (isProd) {
    app.set('trust proxy', 1);
  }

  app.set('view engine', 'pug');
  app.set('views', path.join(__dirname, '..', 'views'));

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'", 'https://cdn.jsdelivr.net'],
          styleSrc: ["'self'", 'https://cdn.jsdelivr.net'],
          fontSrc: ["'self'", 'https://cdn.jsdelivr.net'],
          imgSrc: ["'self'", 'data:'],
          objectSrc: ["'none'"],
          baseUri: ["'self'"],
          formAction: ["'self'"],
          frameAncestors: ["'none'"],
        },
      },
    })
  );

  app.use(express.static(path.join(__dirname, '..', 'public')));
  app.use(express.urlencoded({ extended: false }));
  app.use(cookieParser(sessionSecret));

  // layout.pug で使う値のデフォルトを保証し、Cookie設定を先に読み込む
  app.use((req, res, next) => {
    res.locals.currentUser = null;
    res.locals.csrfToken = '';
    res.locals.currentPath = req.originalUrl || '/';
    next();
  });
  app.use(loadPreferences);

  app.use(
    session({
      store: new PgSession({
        pool,
        tableName: 'session',
      }),
      name: 'tracker.sid',
      secret: sessionSecret,
      resave: false,
      saveUninitialized: false,
      cookie: {
        httpOnly: true,
        sameSite: 'lax',
        secure: isProd,
        maxAge: 7 * 24 * 60 * 60 * 1000, // 7日
      },
    })
  );

  // Render等のヘルスチェック用
  app.get('/health', async (req, res) => {
    try {
      await prisma.$queryRaw`SELECT 1`;
      res.status(200).json({ status: 'ok' });
    } catch {
      res.status(503).json({ status: 'error' });
    }
  });

  const { loadCurrentUser, requireAuth, requireAdmin } = createAuthMiddlewares(prisma);

  app.use(ensureCsrfToken);
  app.use(loadCurrentUser);
  app.use(verifyCsrfToken);

  app.use('/auth', createAuthRouter(prisma));
  app.use('/account', createAccountRouter(prisma, { requireAuth }));
  app.use('/preferences', createPreferencesRouter());
  app.use('/admin', createAdminRouter(prisma, { requireAdmin }));
  app.use('/', createItemsRouter(prisma, { requireAuth }));

  app.use((req, res) => {
    res.status(404).render('error', {
      title: '404 Not Found',
      status: 404,
      message: 'お探しのページは見つかりませんでした。',
    });
  });

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    console.error('Unhandled Error:', err);
    res.status(500).render('error', {
      title: '500 Internal Server Error',
      status: 500,
      message: 'サーバー内部でエラーが発生しました。時間を置いて再度お試しください。',
    });
  });

  return app;
}

module.exports = { createApp };