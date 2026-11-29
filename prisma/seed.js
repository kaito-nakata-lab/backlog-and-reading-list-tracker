'use strict';

require('dotenv/config');
const bcrypt = require('bcryptjs');
const { createDatabase } = require('../src/lib/prisma');

async function main() {
  const { prisma, pool } = createDatabase(process.env.DATABASE_URL);

  try {
    const adminPasswordHash = await bcrypt.hash('AdminPass123!', 12);
    const demoPasswordHash = await bcrypt.hash('DemoPass123!', 12);

    await prisma.user.upsert({
      where: { username: 'admin' },
      update: {},
      create: {
        username: 'admin',
        passwordHash: adminPasswordHash,
        role: 'ADMIN',
        isActive: true,
      },
    });

    const demoUser = await prisma.user.upsert({
      where: { username: 'demo' },
      update: {},
      create: {
        username: 'demo',
        passwordHash: demoPasswordHash,
        role: 'USER',
        isActive: true,
      },
    });

    const existingCount = await prisma.backlogItem.count({
      where: { userId: demoUser.id },
    });

    if (existingCount === 0) {
      await prisma.backlogItem.createMany({
        data: [
          {
            title: 'エルデンリング',
            category: 'GAME',
            platform: 'Steam',
            acquiredDate: new Date('2025-12-20T00:00:00.000Z'),
            acquiredSource: 'Steam ウィンターセール',
            status: 'IN_PROGRESS',
            comment: '探索が面白すぎて本編がなかなか進まない。',
            userId: demoUser.id,
          },
          {
            title: 'リーダブルコード',
            category: 'BOOK',
            platform: '紙の書籍',
            acquiredDate: new Date('2025-10-05T00:00:00.000Z'),
            acquiredSource: '書店',
            status: 'COMPLETED',
            comment: '変数名や関数分割の基準がすっきり整理できた。',
            userId: demoUser.id,
          },
          {
            title: 'Hollow Knight',
            category: 'GAME',
            platform: 'Nintendo Switch',
            acquiredDate: new Date('2026-01-10T00:00:00.000Z'),
            acquiredSource: 'ニンテンドーeショップ',
            status: 'UNSTARTED',
            comment: '時間がまとまって取れたら遊びたい。',
            userId: demoUser.id,
          },
        ],
      });
    }

    console.info('Seed completed successfully.');
  } finally {
    await prisma.$disconnect();
    await pool.end();
  }
}

main().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});