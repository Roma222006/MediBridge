const mongoose = require('mongoose');

async function setupTestDB() {
  const uri = process.env.TEST_MONGODB_URI || 'mongodb://127.0.0.1:27017/medibridge_test';
  if (/mongodb\+srv/i.test(uri) && process.env.ALLOW_REMOTE_TEST_DB !== 'true') {
    throw new Error('[TestSetup] REFUSED: Jest tests must run against local MongoDB (medibridge_test), never remote Atlas clusters.');
  }
  if (mongoose.connection.readyState === 1) {
    return;
  }
  await mongoose.connect(uri);
  await mongoose.connection.db.collection('hospitals').dropIndex('name_text').catch(() => {});
  await mongoose.connection.db.collection('hospitals').dropIndex('name_text_area_text_city_text').catch(() => {});
}

async function teardownTestDB() {
  await mongoose.disconnect();
}

async function clearTestDB() {
  const collections = mongoose.connection.collections;
  for (const key in collections) {
    await collections[key].deleteMany({});
  }
}

module.exports = { setupTestDB, teardownTestDB, clearTestDB };
