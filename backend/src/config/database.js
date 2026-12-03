const mongoose = require('mongoose');

let isConnected = false;

async function connectDB(uri) {
  if (isConnected) return;
  try {
    await mongoose.connect(uri, {
      maxPoolSize: 20,
      serverSelectionTimeoutMS: 5000,
      socketTimeoutMS: 45000
    });
    isConnected = true;
    // Drop legacy single-field hospital text index if present so compound text index builds cleanly
    await mongoose.connection.db.collection('hospitals').dropIndex('name_text').catch(() => {});
    console.log(`[MongoDB] Connected successfully to database.`);
  } catch (err) {
    console.error(`[MongoDB] Connection error:`, err.message);
    throw err;
  }
}

async function disconnectDB() {
  if (!isConnected) return;
  await mongoose.disconnect();
  isConnected = false;
  console.log(`[MongoDB] Disconnected.`);
}

module.exports = { connectDB, disconnectDB, mongoose };
