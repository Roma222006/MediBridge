const mongoose = require('mongoose');

/**
 * Runs an async callback inside a Mongoose transaction when supported by the
 * connected MongoDB deployment (replica set / mongos), falling back gracefully
 * to direct execution on standalone instances while keeping the API identical.
 */
async function runWithOptionalTransaction(fn) {
  let session = null;
  try {
    session = await mongoose.startSession();
    let result;
    await session.withTransaction(async () => {
      result = await fn(session);
    });
    return result;
  } catch (err) {
    const msg = String(err?.message || '');
    const isUnsupportedTxn =
      err?.code === 20 ||
      err?.codeName === 'IllegalOperation' ||
      /Transaction numbers are only allowed on a replica set|replica set member/i.test(msg);
    if (isUnsupportedTxn) {
      return fn(null);
    }
    throw err;
  } finally {
    if (session) {
      await session.endSession().catch(() => {});
    }
  }
}

module.exports = { runWithOptionalTransaction };
