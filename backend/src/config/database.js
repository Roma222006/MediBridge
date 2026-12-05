const mongoose = require('mongoose');

let connectPromise = null;

async function connectDB(uri) {
  if (mongoose.connection.readyState === 1) return mongoose.connection;
  if (connectPromise) return connectPromise;

  connectPromise = mongoose
    .connect(uri, {
      maxPoolSize: 20,
      minPoolSize: 2,
      serverSelectionTimeoutMS: 15000,
      socketTimeoutMS: 45000,
      autoIndex: process.env.NODE_ENV !== 'production'
    })
    .then((conn) => {
      console.log(`[MongoDB] Connected successfully to database.`);
      return conn;
    })
    .catch((err) => {
      connectPromise = null;
      console.error(`[MongoDB] Connection error:`, err.message);
      throw err;
    });

  return connectPromise;
}

async function disconnectDB() {
  connectPromise = null;
  if (mongoose.connection.readyState === 0) return;
  await mongoose.disconnect();
  console.log(`[MongoDB] Disconnected.`);
}

module.exports = { connectDB, disconnectDB, mongoose };
