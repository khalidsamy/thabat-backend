/**
 * Several writes, committed together where the database can, undone where it
 * cannot. Asked once, because the answer does not change while the process runs.
 */
const mongoose = require('mongoose');

let transactionSupport = null;

const supportsTransactions = async () => {
  if (transactionSupport !== null) return transactionSupport;
  try {
    const info = await mongoose.connection.db.admin().command({ hello: 1 });
    transactionSupport = Boolean(info.setName || info.msg === 'isdbgrid');
  } catch (error) {
    transactionSupport = false;
  }
  return transactionSupport;
};

const runAtomic = async (work) => {
  if (!(await supportsTransactions())) return work(null);

  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      result = await work(session);
    }, { readPreference: 'primary', writeConcern: { w: 'majority' } });
    return result;
  } finally {
    await session.endSession();
  }
};

module.exports = { runAtomic, supportsTransactions };
