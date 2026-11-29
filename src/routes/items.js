'use strict';

const express = require('express');

const CATEGORIES = ['GAME', 'BOOK', 'OTHER'];
const STATUSES = ['UNSTARTED', 'IN_PROGRESS', 'COMPLETED', 'DROPPED'];

const CATEGORY_LABELS = {
  GAME: 'ゲーム',
  BOOK: '本・書籍',
  OTHER: 'その他',
};

const CATEGORY_ICONS = {
  GAME: 'bi-controller',
  BOOK: 'bi-book',
  OTHER: 'bi-three-dots',
};

const STATUS_LABELS = {
  UNSTARTED: '未着手',
  IN_PROGRESS: '進行中',
  COMPLETED: 'クリア・読了',
  DROPPED: '中断',
};

function parseItemInput(body) {
  const title = typeof body.title === 'string' ? body.title.trim() : '';
  const category = CATEGORIES.includes(body.category) ? body.category : 'GAME';
  const platform = typeof body.platform === 'string' ? body.platform.trim() : '';
  const acquiredSource = typeof body.acquiredSource === 'string' ? body.acquiredSource.trim() : '';
  const status = STATUSES.includes(body.status) ? body.status : 'UNSTARTED';
  const comment = typeof body.comment === 'string' ? body.comment.trim() : '';
  const acquiredDateRaw = typeof body.acquiredDate === 'string' ? body.acquiredDate.trim() : '';

  const errors = [];
  if (!title || title.length > 120) {
    errors.push('タイトルは1〜120文字で入力してください。');
  }
  if (!platform || platform.length > 60) {
    errors.push('プラットフォームは1〜60文字で入力してください。');
  }
  if (acquiredSource.length > 80) {
    errors.push('入手元は80文字以内で入力してください。');
  }
  if (comment.length > 500) {
    errors.push('一言感想は500文字以内で入力してください。');
  }

  let acquiredDate = null;
  if (acquiredDateRaw) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(acquiredDateRaw)) {
      errors.push('購入日・入手日は YYYY-MM-DD 形式で入力してください。');
    } else {
      const parsed = new Date(`${acquiredDateRaw}T00:00:00.000Z`);
      if (Number.isNaN(parsed.getTime())) {
        errors.push('購入日・入手日の日付が正しくありません。');
      } else {
        acquiredDate = parsed;
      }
    }
  }

  return {
    errors,
    data: {
      title,
      category,
      platform,
      acquiredDate,
      acquiredSource: acquiredSource || null,
      status,
      comment: comment || null,
    },
    rawForm: {
      title,
      category,
      platform,
      acquiredDate: acquiredDateRaw,
      acquiredSource,
      status,
      comment,
    },
  };
}

function getOrderBy(sortPref) {
  switch (sortPref) {
    case 'acquired_desc':
      return [{ acquiredDate: 'desc' }, { updatedAt: 'desc' }];
    case 'title_asc':
      return [{ title: 'asc' }, { updatedAt: 'desc' }];
    case 'updated_desc':
    default:
      return [{ updatedAt: 'desc' }];
  }
}

function createItemsRouter(prisma, { requireAuth }) {
  const router = express.Router();

  router.get('/', async (req, res) => {
    if (!req.currentUser) {
      return res.render('welcome', {
        title: 'Backlog & Reading List Tracker',
      });
    }

    const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : '';
    const filterCategory = CATEGORIES.includes(req.query.category) ? req.query.category : '';
    const filterStatus = STATUSES.includes(req.query.status) ? req.query.status : '';

    const where = {
      userId: req.currentUser.id,
    };

    if (filterCategory) {
      where.category = filterCategory;
    }
    if (filterStatus) {
      where.status = filterStatus;
    }
    if (q) {
      where.OR = [
        { title: { contains: q, mode: 'insensitive' } },
        { platform: { contains: q, mode: 'insensitive' } },
        { acquiredSource: { contains: q, mode: 'insensitive' } },
        { comment: { contains: q, mode: 'insensitive' } },
      ];
    }

    const [items, groupedCounts] = await Promise.all([
      prisma.backlogItem.findMany({
        where,
        orderBy: getOrderBy(req.prefs.sort),
      }),
      prisma.backlogItem.groupBy({
        by: ['status'],
        where: { userId: req.currentUser.id },
        _count: { _all: true },
      }),
    ]);

    const summary = {
      total: 0,
      UNSTARTED: 0,
      IN_PROGRESS: 0,
      COMPLETED: 0,
      DROPPED: 0,
    };
    for (const row of groupedCounts) {
      summary[row.status] = row._count._all;
      summary.total += row._count._all;
    }

    res.render('items/index', {
      title: 'マイコレクション',
      items,
      summary,
      filters: { q, category: filterCategory, status: filterStatus },
      CATEGORY_LABELS,
      CATEGORY_ICONS,
      STATUS_LABELS,
      CATEGORIES,
      STATUSES,
    });
  });

  router.get('/items/new', requireAuth, (req, res) => {
    res.render('items/form', {
      title: '新規記録',
      mode: 'create',
      actionUrl: '/items',
      item: {
        title: '',
        category: 'GAME',
        platform: '',
        acquiredDate: '',
        acquiredSource: '',
        status: 'UNSTARTED',
        comment: '',
      },
      errors: [],
      CATEGORY_LABELS,
      STATUS_LABELS,
      CATEGORIES,
      STATUSES,
    });
  });

  router.post('/items', requireAuth, async (req, res) => {
    const { errors, data, rawForm } = parseItemInput(req.body);
    if (errors.length > 0) {
      return res.status(400).render('items/form', {
        title: '新規記録',
        mode: 'create',
        actionUrl: '/items',
        item: rawForm,
        errors,
        CATEGORY_LABELS,
        STATUS_LABELS,
        CATEGORIES,
        STATUSES,
      });
    }

    await prisma.backlogItem.create({
      data: {
        ...data,
        userId: req.currentUser.id,
      },
    });

    res.redirect('/');
  });

  router.get('/items/:id/edit', requireAuth, async (req, res) => {
    const id = Number.parseInt(req.params.id, 10);
    if (Number.isNaN(id)) {
      return res.status(404).render('error', {
        title: '404 Not Found',
        status: 404,
        message: '指定された記録が見つかりません。',
      });
    }

    const existing = await prisma.backlogItem.findUnique({ where: { id } });
    if (!existing) {
      return res.status(404).render('error', {
        title: '404 Not Found',
        status: 404,
        message: '指定された記録が見つかりません。',
      });
    }
    if (existing.userId !== req.currentUser.id) {
      return res.status(403).render('error', {
        title: '403 Forbidden',
        status: 403,
        message: '他のユーザーの記録を編集する権限はありません。',
      });
    }

    res.render('items/form', {
      title: '記録の編集',
      mode: 'edit',
      actionUrl: `/items/${existing.id}`,
      item: {
        ...existing,
        acquiredDate: existing.acquiredDate ? existing.acquiredDate.toISOString().slice(0, 10) : '',
        acquiredSource: existing.acquiredSource ?? '',
        comment: existing.comment ?? '',
      },
      errors: [],
      CATEGORY_LABELS,
      STATUS_LABELS,
      CATEGORIES,
      STATUSES,
    });
  });

  router.post('/items/:id', requireAuth, async (req, res) => {
    const id = Number.parseInt(req.params.id, 10);
    if (Number.isNaN(id)) {
      return res.status(404).render('error', {
        title: '404 Not Found',
        status: 404,
        message: '指定された記録が見つかりません。',
      });
    }

    const existing = await prisma.backlogItem.findUnique({ where: { id } });
    if (!existing) {
      return res.status(404).render('error', {
        title: '404 Not Found',
        status: 404,
        message: '指定された記録が見つかりません。',
      });
    }
    if (existing.userId !== req.currentUser.id) {
      return res.status(403).render('error', {
        title: '403 Forbidden',
        status: 403,
        message: '他のユーザーの記録を更新する権限はありません。',
      });
    }

    const { errors, data, rawForm } = parseItemInput(req.body);
    if (errors.length > 0) {
      return res.status(400).render('items/form', {
        title: '記録の編集',
        mode: 'edit',
        actionUrl: `/items/${id}`,
        item: rawForm,
        errors,
        CATEGORY_LABELS,
        STATUS_LABELS,
        CATEGORIES,
        STATUSES,
      });
    }

    await prisma.backlogItem.update({
      where: { id },
      data,
    });

    res.redirect('/');
  });

  router.post('/items/:id/delete', requireAuth, async (req, res) => {
    const id = Number.parseInt(req.params.id, 10);
    if (Number.isNaN(id)) {
      return res.status(404).render('error', {
        title: '404 Not Found',
        status: 404,
        message: '指定された記録が見つかりません。',
      });
    }

    const existing = await prisma.backlogItem.findUnique({ where: { id } });
    if (!existing) {
      return res.status(404).render('error', {
        title: '404 Not Found',
        status: 404,
        message: '指定された記録が見つかりません。',
      });
    }
    if (existing.userId !== req.currentUser.id) {
      return res.status(403).render('error', {
        title: '403 Forbidden',
        status: 403,
        message: '他のユーザーの記録を削除する権限はありません。',
      });
    }

    await prisma.backlogItem.delete({ where: { id } });
    res.redirect('/');
  });

  return router;
}

module.exports = {
  createItemsRouter,
  CATEGORY_LABELS,
  CATEGORY_ICONS,
  STATUS_LABELS,
};