'use strict';

require('dotenv/config');
const { createDatabase } = require('./lib/prisma');
const { createApp } = require('./app');

const port = Number.parseInt(process.env.PORT || '8000', 10);
const sessionSecret = process.env.SESSION_SECRET;
const { prisma, pool } = createDatabase(process.env.DATABASE_URL);

const app = createApp({ prisma, pool, sessionSecret });

const server = app.listen(port, () => {
  console.info(`Backlog & Reading List Tracker listening on port ${port}`);
});

async function shutdown(signal) {
  console.info(`Received ${signal}, shutting down gracefully...`);
  server.close(async () => {
    await prisma.$disconnect();
    await pool.end();
    process.exit(0);
  });
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));