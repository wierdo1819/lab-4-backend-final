const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DEFAULT_DATA_DIR = path.join(__dirname, '..', 'data');

/**
 * Generates a 24-character hex identifier matching MongoDB ObjectId format.
 * @returns {string}
 */
function generateObjectId() {
  return crypto.randomBytes(12).toString('hex');
}

/**
 * Lightweight atomic JSON file collection store used when MongoDB is not configured.
 * Provides consistent querying, sorting, projection, and timestamp management.
 */
class LocalCollection {
  constructor(name, dataDir = DEFAULT_DATA_DIR) {
    this.name = name;
    this.dataDir = dataDir;
    this.filePath = path.join(dataDir, `${name}.json`);
    this.writeQueue = Promise.resolve();
    this._ensureStore();
  }

  _ensureStore() {
    if (!fs.existsSync(this.dataDir)) {
      fs.mkdirSync(this.dataDir, { recursive: true });
    }
    if (!fs.existsSync(this.filePath)) {
      fs.writeFileSync(this.filePath, '[]', 'utf8');
    }
  }

  _readAll() {
    this._ensureStore();
    const raw = fs.readFileSync(this.filePath, 'utf8');
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  _writeAll(records) {
    const run = this.writeQueue.then(() => {
      this._ensureStore();
      const tmpPath = `${this.filePath}.${process.pid}.${Date.now()}.tmp`;
      fs.writeFileSync(tmpPath, JSON.stringify(records, null, 2), 'utf8');
      fs.renameSync(tmpPath, this.filePath);
    });
    this.writeQueue = run.catch(() => {});
    return run;
  }

  _matches(doc, query = {}) {
    return Object.entries(query).every(([key, expected]) => {
      if (expected === undefined) return true;
      const actual = doc[key];
      if (expected && typeof expected === 'object' && !Array.isArray(expected)) {
        if ('$in' in expected && Array.isArray(expected.$in)) {
          return expected.$in.includes(actual);
        }
        if ('$ne' in expected) {
          return actual !== expected.$ne;
        }
      }
      return String(actual) === String(expected);
    });
  }

  async find(query = {}, options = {}) {
    let results = this._readAll().filter((doc) => this._matches(doc, query));

    if (options.sort) {
      const [[field, dir]] = Object.entries(options.sort);
      const factor = dir === -1 || dir === 'desc' ? -1 : 1;
      results.sort((a, b) => {
        if (a[field] === b[field]) return 0;
        return a[field] > b[field] ? factor : -factor;
      });
    }

    if (typeof options.limit === 'number' && options.limit > 0) {
      results = results.slice(0, options.limit);
    }

    return results.map((doc) => ({ ...doc }));
  }

  async findOne(query = {}) {
    const records = this._readAll();
    const found = records.find((doc) => this._matches(doc, query));
    return found ? { ...found } : null;
  }

  async findById(id) {
    if (!id) return null;
    return this.findOne({ _id: String(id) });
  }

  async create(payload) {
    const records = this._readAll();
    const now = new Date().toISOString();
    const doc = {
      _id: payload._id ? String(payload._id) : generateObjectId(),
      ...payload,
      createdAt: payload.createdAt || now,
      updatedAt: payload.updatedAt || now,
    };
    records.push(doc);
    await this._writeAll(records);
    return { ...doc };
  }

  async updateById(id, updates) {
    const records = this._readAll();
    const index = records.findIndex((doc) => String(doc._id) === String(id));
    if (index === -1) return null;

    const updated = {
      ...records[index],
      ...updates,
      _id: records[index]._id,
      createdAt: records[index].createdAt,
      updatedAt: new Date().toISOString(),
    };
    records[index] = updated;
    await this._writeAll(records);
    return { ...updated };
  }

  async deleteById(id) {
    const records = this._readAll();
    const index = records.findIndex((doc) => String(doc._id) === String(id));
    if (index === -1) return null;

    const [removed] = records.splice(index, 1);
    await this._writeAll(records);
    return { ...removed };
  }

  async count(query = {}) {
    const items = await this.find(query);
    return items.length;
  }
}

module.exports = {
  LocalCollection,
  generateObjectId,
};
