'use strict';

const express = require('express');
const { CATEGORY_LABELS, CATEGORY_ICONS, STATUS_LABELS } = require('./items');

function createAdminRouter(prisma, { requireAdmin }) {
  const router = express.Router();

  router.use(requireAdmin);

  router.get('/', async (req, res) => {
    const [users, items] = await Promise.all([
      prisma.user.findMany({
        orderBy: { id: 'asc' },
        select: {
          id: true,
          username: true,
          role: true,
          isActive: true,
          createdAt: true,
          _count: {
            select: { items: true },
          },
        },
      }),
      prisma.backlogItem.findMany({
        orderBy: { createdAt: 'desc' },
        take: 100,
        include: {
          user: {
            select: { id: true, username: true },
          },
        },
      }),
    ]);

    res.render('admin/index', {
      title: '管理者ダッシュボード',
      users,
      items,
      CATEGORY_LABELS,
      CATEGORY_ICONS,
      STATUS_LABELS,
    });
  });

  router.post('/users/:id/toggle-active', async (req, res) => {
    const id = Number.parseInt(req.params.id, 10);
    if (Number.isNaN(id)) {
      return res.status(404).render('error', {
        title: '404 Not Found',
        status: 404,
        message: 'ユーザーが見つかりません。',
      });
    }

    if (id === req.currentUser.id) {
      return res.status(400).render('error', {
        title: '400 Bad Request',
        status: 400,
        message: '自分自身のアカウントを停止することはできません。',
      });
    }

    const target = await prisma.user.findUnique({ where: { id } });
    if (!target) {
      return res.status(404).render('error', {
        title: '404 Not Found',
        status: 404,
        message: 'ユーザーが見つかりません。',
      });
    }

    await prisma.user.update({
      where: { id },
      data: { isActive: !target.isActive },
    });

    res.redirect('/admin');
  });

  router.post('/items/:id/delete', async (req, res) => {
    const id = Number.parseInt(req.params.id, 10);
    if (Number.isNaN(id)) {
      return res.status(404).render('error', {
        title: '404 Not Found',
        status: 404,
        message: '指定された記録が見つかりません。',
      });
    }

    await prisma.backlogItem.deleteMany({ where: { id } });
    res.redirect('/admin');
  });

  return router;
}

module.exports = { createAdminRouter };