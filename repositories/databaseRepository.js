const pool = require('../db');

async function checkConnection() {
  await pool.query('SELECT 1');
}

// Keep the existing Express MySQL session store and shared connection pool.
function createSessionStore(session) {
  const MySQLStore = require('express-mysql-session')(session);
  return new MySQLStore({}, pool);
}

module.exports = { checkConnection, createSessionStore };
