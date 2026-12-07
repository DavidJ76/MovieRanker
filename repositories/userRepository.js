const pool = require('../db');

async function createUser(username, email, passwordHash) {
  await pool.execute(
    `INSERT INTO users (username, email, password_hash) VALUES (?, ?, ?)`,
    [username, email, passwordHash]
  );
}

async function findByEmail(email) {
  const [rows] = await pool.execute('SELECT * FROM users WHERE email = ?', [email]);
  return rows[0] || null;
}

async function findPublicById(userId) {
  const [rows] = await pool.execute(
    'SELECT user_id, username, email FROM users WHERE user_id = ?', [userId]
  );
  return rows[0] || null;
}

async function findProfileById(userId) {
  const [rows] = await pool.execute(
    'SELECT user_id, username, email, created_at FROM users WHERE user_id = ?', [userId]
  );
  return rows[0] || null;
}

module.exports = { createUser, findByEmail, findPublicById, findProfileById };
