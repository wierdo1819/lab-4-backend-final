require('dotenv').config();

const { connectDatabase } = require('./config/db');
const { createServerApp } = require('./app');
const { seedDemoData } = require('./utils/seed');

const PORT = Number(process.env.PORT) || 5000;

async function startServer() {
  if (!process.env.JWT_SECRET) {
    process.env.JWT_SECRET = 'sc_lab4_fallback_dev_secret_change_in_env';
    console.warn('[env] JWT_SECRET missing; using fallback development secret');
  }

  await connectDatabase();
  await seedDemoData();

  const { server } = createServerApp();

  server.listen(PORT, () => {
    console.log(`[server] listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('[server] Fatal startup error:', err);
  process.exit(1);
});
