'use strict';

require('dotenv/config');
const test = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const bcrypt = require('bcryptjs');

const { createDatabase } = require('../src/lib/prisma');
const { createApp } = require('../src/app');

const testDbUrl = process.env.TEST_DATABASE_URL || process.env.DATABASE_URL;
const { prisma, pool } = createDatabase(testDbUrl);
const app = createApp({
  prisma,
  pool,
  sessionSecret: 'test-session-secret-key',
});

function extractCsrfToken(html) {
  const match = html.match(/name="_csrf"\s+value="([a-f0-9]+)"/);
  return match ? match[1] : null;
}

async function resetDb() {
  await prisma.backlogItem.deleteMany();
  await prisma.user.deleteMany();
  await prisma.session.deleteMany();
}

test.beforeEach(async () => {
  await resetDb();
});

test.after(async () => {
  await resetDb();
  await prisma.$disconnect();
  await pool.end();
});

test('未ログイン時はウェルカム画面が表示され、保護ルートはログイン画面へリダイレクトされる', async () => {
  const homeRes = await request(app).get('/');
  assert.equal(homeRes.status, 200);
  assert.match(homeRes.text, /Backlog &amp; Reading List Tracker/);

  const newRes = await request(app).get('/items/new');
  assert.equal(newRes.status, 302);
  assert.equal(newRes.headers.location, '/auth/login');
});

test('CSRFトークンなしのPOSTリクエストは403で拒否される', async () => {
  const res = await request(app)
    .post('/auth/login')
    .type('form')
    .send({ username: 'demo', password: 'password123' });
  assert.equal(res.status, 403);
});

test('ユーザー登録・権限昇格防止・アイテムCRUD・他人のアイテム編集拒否(IDOR)が機能する', async () => {
  // ユーザーAを登録（不正に role=ADMIN を送信しても USER として作られることを確認）
  const agentA = request.agent(app);
  const regPage = await agentA.get('/auth/register');
  const csrfReg = extractCsrfToken(regPage.text);
  assert.ok(csrfReg);

  const regRes = await agentA
    .post('/auth/register')
    .type('form')
    .send({
      _csrf: csrfReg,
      username: 'alice',
      password: 'Password123!',
      passwordConfirm: 'Password123!',
      role: 'ADMIN',
    });
  assert.equal(regRes.status, 302);
  assert.equal(regRes.headers.location, '/');

  const alice = await prisma.user.findUnique({ where: { username: 'alice' } });
  assert.equal(alice.role, 'USER');

  // 一般ユーザーは管理者ページに入れない
  const adminRes = await agentA.get('/admin');
  assert.equal(adminRes.status, 403);

  // アイテム作成
  const newPage = await agentA.get('/items/new');
  const csrfCreate = extractCsrfToken(newPage.text);
  const createRes = await agentA
    .post('/items')
    .type('form')
    .send({
      _csrf: csrfCreate,
      title: 'テスト用ゲーム',
      category: 'GAME',
      platform: 'Steam',
      acquiredDate: '2026-11-01',
      acquiredSource: 'Steamセール',
      status: 'UNSTARTED',
      comment: '積みゲームテスト',
    });
  assert.equal(createRes.status, 302);

  const listRes = await agentA.get('/');
  assert.equal(listRes.status, 200);
  assert.match(listRes.text, /テスト用ゲーム/);

  const createdItem = await prisma.backlogItem.findFirst({ where: { userId: alice.id } });
  assert.ok(createdItem);

  // 別ユーザーBを作成し、ユーザーAのアイテム削除（IDOR）を試みる -> 403
  const agentB = request.agent(app);
  const regPageB = await agentB.get('/auth/register');
  await agentB
    .post('/auth/register')
    .type('form')
    .send({
      _csrf: extractCsrfToken(regPageB.text),
      username: 'bob',
      password: 'Password123!',
      passwordConfirm: 'Password123!',
    });

  const homeB = await agentB.get('/');
  const deleteIdorRes = await agentB
    .post(`/items/${createdItem.id}/delete`)
    .type('form')
    .send({ _csrf: extractCsrfToken(homeB.text) });
  assert.equal(deleteIdorRes.status, 403);

  // 本人による更新と削除
  const editPage = await agentA.get(`/items/${createdItem.id}/edit`);
  assert.equal(editPage.status, 200);
  const updateRes = await agentA
    .post(`/items/${createdItem.id}`)
    .type('form')
    .send({
      _csrf: extractCsrfToken(editPage.text),
      title: 'クリア済みゲーム',
      category: 'GAME',
      platform: 'Steam',
      status: 'COMPLETED',
      comment: '最高だった',
    });
  assert.equal(updateRes.status, 302);

  const afterUpdate = await agentA.get('/');
  assert.match(afterUpdate.text, /クリア済みゲーム/);

  const deleteRes = await agentA
    .post(`/items/${createdItem.id}/delete`)
    .type('form')
    .send({ _csrf: extractCsrfToken(afterUpdate.text) });
  assert.equal(deleteRes.status, 302);

  const remaining = await prisma.backlogItem.count({ where: { id: createdItem.id } });
  assert.equal(remaining, 0);
});

test('Cookieカスタマイズ（ダークモード＆オープンリダイレクト防止）が機能する', async () => {
  const agent = request.agent(app);
  const home = await agent.get('/');
  const csrf = extractCsrfToken(home.text);

  const prefRes = await agent
    .post('/preferences')
    .type('form')
    .send({
      _csrf: csrf,
      theme: 'dark',
      view: 'table',
      sort: 'title_asc',
      returnTo: 'https://evil.example.com',
    });

  assert.equal(prefRes.status, 302);
  // 外部URLにはリダイレクトされない
  assert.equal(prefRes.headers.location, '/');

  const afterHome = await agent.get('/');
  assert.match(afterHome.text, /data-bs-theme="dark"/);
});

test('管理者によるユーザー停止とモデレーション削除が機能する', async () => {
  const adminHash = await bcrypt.hash('AdminPass123!', 12);
  const userHash = await bcrypt.hash('UserPass123!', 12);

  await prisma.user.create({
    data: { username: 'admin_test', passwordHash: adminHash, role: 'ADMIN', isActive: true },
  });
  const targetUser = await prisma.user.create({
    data: { username: 'target_user', passwordHash: userHash, role: 'USER', isActive: true },
  });
  const targetItem = await prisma.backlogItem.create({
    data: {
      title: '削除対象アイテム',
      category: 'BOOK',
      platform: 'Kindle',
      status: 'UNSTARTED',
      userId: targetUser.id,
    },
  });

  // target_user でログインしておく
  const userAgent = request.agent(app);
  const userLogin = await userAgent.get('/auth/login');
  await userAgent
    .post('/auth/login')
    .type('form')
    .send({
      _csrf: extractCsrfToken(userLogin.text),
      username: 'target_user',
      password: 'UserPass123!',
    });

  // 管理者でログイン
  const adminAgent = request.agent(app);
  const adminLogin = await adminAgent.get('/auth/login');
  await adminAgent
    .post('/auth/login')
    .type('form')
    .send({
      _csrf: extractCsrfToken(adminLogin.text),
      username: 'admin_test',
      password: 'AdminPass123!',
    });

  const adminPage = await adminAgent.get('/admin');
  assert.equal(adminPage.status, 200);
  assert.match(adminPage.text, /target_user/);

  // ユーザーを停止
  const toggleRes = await adminAgent
    .post(`/admin/users/${targetUser.id}/toggle-active`)
    .type('form')
    .send({ _csrf: extractCsrfToken(adminPage.text) });
  assert.equal(toggleRes.status, 302);

  // 停止されたユーザーは保護ルートにアクセスできなくなる
  const blockedRes = await userAgent.get('/items/new');
  assert.equal(blockedRes.status, 302);
  assert.equal(blockedRes.headers.location, '/auth/login');

  // 管理者によるアイテム削除
  const adminPageAfter = await adminAgent.get('/admin');
  const modDeleteRes = await adminAgent
    .post(`/admin/items/${targetItem.id}/delete`)
    .type('form')
    .send({ _csrf: extractCsrfToken(adminPageAfter.text) });
  assert.equal(modDeleteRes.status, 302);

  const count = await prisma.backlogItem.count({ where: { id: targetItem.id } });
  assert.equal(count, 0);
});

test('アカウント設定（ユーザー名変更・パスワード変更・自己削除）が機能する', async () => {
  const agent = request.agent(app);
  const regPage = await agent.get('/auth/register');
  await agent
    .post('/auth/register')
    .type('form')
    .send({
      _csrf: extractCsrfToken(regPage.text),
      username: 'charlie',
      password: 'Password123!',
      passwordConfirm: 'Password123!',
    });

  // 記録を1件作成（アカウント削除時にカスケード削除されるか確認用）
  const newPage = await agent.get('/items/new');
  await agent
    .post('/items')
    .type('form')
    .send({
      _csrf: extractCsrfToken(newPage.text),
      title: '退会前テスト本',
      category: 'BOOK',
      platform: 'Kindle',
      status: 'UNSTARTED',
    });

  // ユーザー名変更（パスワード誤りは401）
  const accountPage1 = await agent.get('/account');
  const badUsernameRes = await agent
    .post('/account/username')
    .type('form')
    .send({
      _csrf: extractCsrfToken(accountPage1.text),
      username: 'charlie_v2',
      currentPassword: 'WrongPassword',
    });
  assert.equal(badUsernameRes.status, 401);

  const okUsernameRes = await agent
    .post('/account/username')
    .type('form')
    .send({
      _csrf: extractCsrfToken(badUsernameRes.text),
      username: 'charlie_v2',
      currentPassword: 'Password123!',
    });
  assert.equal(okUsernameRes.status, 302);

  // パスワード変更
  const accountPage2 = await agent.get('/account');
  const pwRes = await agent
    .post('/account/password')
    .type('form')
    .send({
      _csrf: extractCsrfToken(accountPage2.text),
      currentPassword: 'Password123!',
      newPassword: 'NewPassword456!',
      newPasswordConfirm: 'NewPassword456!',
    });
  assert.equal(pwRes.status, 302);

  // アカウント自己削除
  const accountPage3 = await agent.get('/account');
  const delRes = await agent
    .post('/account/delete')
    .type('form')
    .send({
      _csrf: extractCsrfToken(accountPage3.text),
      currentPassword: 'NewPassword456!',
      confirmDelete: 'yes',
    });
  assert.equal(delRes.status, 302);
  assert.match(delRes.headers.location, /^\/auth\/login/);

  const userCount = await prisma.user.count({ where: { username: 'charlie_v2' } });
  const itemCount = await prisma.backlogItem.count({ where: { title: '退会前テスト本' } });
  assert.equal(userCount, 0);
  assert.equal(itemCount, 0);
});