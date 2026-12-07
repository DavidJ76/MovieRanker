const pool = require('../db');

// Only the repository communicates with MySQL.
async function getHistory(userId) {
  const [rows] = await pool.execute(`
    SELECT m.movie_id, m.title, m.release_year, r.score, r.review
    FROM ratings r JOIN movies m ON m.movie_id = r.movie_id
    WHERE r.user_id = ?
    ORDER BY r.updated_at DESC, r.rating_id DESC LIMIT 40`, [userId]);
  return rows;
}

async function getCandidates(userId) {
  const [rows] = await pool.execute(`
    SELECT m.movie_id, m.title, m.release_year, m.poster_path,
      LEFT(CONCAT_WS(' | ', CONCAT('Genres: ', ml.genres), m.description), 500) AS description
    FROM movies m
    LEFT JOIN (SELECT movie_id, COUNT(*) AS rating_count FROM ratings GROUP BY movie_id) r
      ON r.movie_id = m.movie_id
    LEFT JOIN (
      SELECT local_movie_id, MAX(genres) AS genres, MAX(dataset_rating_count) AS popularity
      FROM movielens_catalog GROUP BY local_movie_id
    ) ml ON ml.local_movie_id = m.movie_id
    WHERE NOT EXISTS (
      SELECT 1 FROM ratings mine WHERE mine.user_id = ? AND mine.movie_id = m.movie_id
    )
    ORDER BY COALESCE(r.rating_count, 0) DESC, COALESCE(ml.popularity, 0) DESC, m.movie_id DESC LIMIT 120`, [userId]);
  return rows;
}

module.exports = { getHistory, getCandidates };
