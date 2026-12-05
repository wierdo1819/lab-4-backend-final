const mongoose = require('mongoose');

let dbState = {
  mode: 'local-json',
  connected: true,
  uriConfigured: false,
};

/**
 * Connects to MongoDB if MONGO_URI is provided and reachable.
 * Automatically falls back to atomic local JSON persistence when MONGO_URI is
 * unset or unavailable so the application runs seamlessly out of the box.
 */
async function connectDatabase() {
  const mongoUri = (process.env.MONGO_URI || '').trim();
  const dataDir = process.env.LOCAL_DATA_DIR || undefined;

  if (!mongoUri) {
    dbState = { mode: 'local-json', connected: true, uriConfigured: false, dataDir };
    console.log('[db] MONGO_URI not set -> using persistent local JSON store (./data)');
    return dbState;
  }

  try {
    await mongoose.connect(mongoUri, {
      serverSelectionTimeoutMS: 4000,
    });
    dbState = { mode: 'mongodb', connected: true, uriConfigured: true };
    console.log(`[db] Connected to MongoDB: ${mongoose.connection.name}`);
    return dbState;
  } catch (err) {
    dbState = { mode: 'local-json', connected: true, uriConfigured: true, fallbackReason: err.message, dataDir };
    console.warn(`[db] MongoDB unavailable (${err.message}) -> falling back to local JSON store`);
    return dbState;
  }
}

function getDatabaseMode() {
  return dbState.mode;
}

function getDatabaseStatus() {
  return { ...dbState };
}

async function disconnectDatabase() {
  if (dbState.mode === 'mongodb' && mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
}

module.exports = {
  connectDatabase,
  disconnectDatabase,
  getDatabaseMode,
  getDatabaseStatus,
};
