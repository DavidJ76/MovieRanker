const pool = require('../db');

async function getSummary(movieId) {
  const [rows] = await pool.execute(
    `SELECT ROUND(AVG(score), 2) AS average_rating, COUNT(*) AS rating_count
     FROM ratings WHERE movie_id = ?`, [movieId]
  );
  return rows[0];
}

async function getReviews(movieId) {
  const [rows] = await pool.execute(
    `SELECT u.username, r.score, r.review, r.updated_at
     FROM ratings r JOIN users u ON r.user_id = u.user_id
     WHERE r.movie_id = ? AND r.review IS NOT NULL AND TRIM(r.review) <> ''
     ORDER BY r.updated_at DESC LIMIT 50`, [movieId]
  );
  return rows;
}

async function findUserRating(userId, movieId) {
  const [rows] = await pool.execute(
    `SELECT rating_id, score, review FROM ratings WHERE user_id = ? AND movie_id = ?`,
    [userId, movieId]
  );
  return rows[0] || null;
}

async function saveRating(userId, movieId, score, review) {
  await pool.execute(
    `INSERT INTO ratings (user_id, movie_id, score, review) VALUES (?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE score = ?, review = ?, updated_at = CURRENT_TIMESTAMP`,
    [userId, movieId, score, review, score, review]
  );
}

async function deleteReview(userId, movieId) {
  const [result] = await pool.execute(
    `UPDATE ratings SET review = NULL, updated_at = CURRENT_TIMESTAMP
     WHERE user_id = ? AND movie_id = ? AND review IS NOT NULL AND TRIM(review) <> ''`,
    [userId, movieId]
  );
  return result.affectedRows > 0;
}

async function deleteRating(userId, movieId) {
  const [result] = await pool.execute(
    'DELETE FROM ratings WHERE user_id = ? AND movie_id = ?', [userId, movieId]
  );
  return result.affectedRows > 0;
}

async function listByUser(userId) {
  const [rows] = await pool.execute(
    `SELECT r.rating_id, r.movie_id, m.title, m.release_year, m.poster_path,
      r.score, r.review, r.created_at, r.updated_at
     FROM ratings r INNER JOIN movies m ON r.movie_id = m.movie_id
     WHERE r.user_id = ? ORDER BY r.updated_at DESC, r.rating_id DESC`, [userId]
  );
  return rows;
}

module.exports = { getSummary, getReviews, findUserRating, saveRating, deleteReview, deleteRating, listByUser };
