// CommonJS-style require() calls.
const { db } = require('../db/client');
const { buildReport } = require('./report');

module.exports = function sync() {
  return buildReport(db.users.length);
};
