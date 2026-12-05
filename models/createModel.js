const mongoose = require('mongoose');
const { getDatabaseMode } = require('../config/db');
const { LocalCollection } = require('../utils/localStore');

/**
 * Normalizes a Mongoose document or plain local record into a plain JSON object
 * with stringified `_id` and ISO timestamp fields.
 */
function normalizeDoc(doc) {
  if (!doc) return null;
  const plain = typeof doc.toObject === 'function' ? doc.toObject() : { ...doc };
  if (plain._id !== undefined) {
    plain._id = String(plain._id);
  }
  if (plain.owner !== undefined && plain.owner !== null) {
    plain.owner = String(plain.owner);
  }
  return plain;
}

/**
 * Creates a unified repository backed by Mongoose when connected to MongoDB
 * and LocalCollection when running in local-json mode.
 */
function createModel(name, schemaDefinition, options = {}) {
  const schema = new mongoose.Schema(schemaDefinition, {
    timestamps: true,
    versionKey: false,
    ...options,
  });

  const MongooseModel =
    mongoose.models[name] || mongoose.model(name, schema);

  let localInstance = null;
  let localDataDir = null;

  function getLocal() {
    const configuredDir = process.env.LOCAL_DATA_DIR || null;
    if (!localInstance || localDataDir !== configuredDir) {
      localDataDir = configuredDir;
      localInstance = new LocalCollection(
        name.toLowerCase() + 's',
        configuredDir || undefined
      );
    }
    return localInstance;
  }

  return {
    async find(query = {}, queryOptions = {}) {
      if (getDatabaseMode() === 'mongodb') {
        let cursor = MongooseModel.find(query);
        if (queryOptions.sort) cursor = cursor.sort(queryOptions.sort);
        if (queryOptions.limit) cursor = cursor.limit(queryOptions.limit);
        const docs = await cursor.exec();
        return docs.map(normalizeDoc);
      }
      return getLocal().find(query, queryOptions);
    },

    async findOne(query = {}) {
      if (getDatabaseMode() === 'mongodb') {
        const doc = await MongooseModel.findOne(query).exec();
        return normalizeDoc(doc);
      }
      return getLocal().findOne(query);
    },

    async findById(id) {
      if (!id) return null;
      if (getDatabaseMode() === 'mongodb') {
        if (!mongoose.Types.ObjectId.isValid(id)) return null;
        const doc = await MongooseModel.findById(id).exec();
        return normalizeDoc(doc);
      }
      return getLocal().findById(id);
    },

    async create(payload) {
      if (getDatabaseMode() === 'mongodb') {
        const doc = await MongooseModel.create(payload);
        return normalizeDoc(doc);
      }
      return getLocal().create(payload);
    },

    async updateById(id, updates) {
      if (getDatabaseMode() === 'mongodb') {
        if (!mongoose.Types.ObjectId.isValid(id)) return null;
        const doc = await MongooseModel.findByIdAndUpdate(
          id,
          { $set: updates },
          { new: true, runValidators: true }
        ).exec();
        return normalizeDoc(doc);
      }
      return getLocal().updateById(id, updates);
    },

    async deleteById(id) {
      if (getDatabaseMode() === 'mongodb') {
        if (!mongoose.Types.ObjectId.isValid(id)) return null;
        const doc = await MongooseModel.findByIdAndDelete(id).exec();
        return normalizeDoc(doc);
      }
      return getLocal().deleteById(id);
    },

    async count(query = {}) {
      if (getDatabaseMode() === 'mongodb') {
        return MongooseModel.countDocuments(query).exec();
      }
      return getLocal().count(query);
    },
  };
}

module.exports = { createModel };
