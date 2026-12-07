const pool = require('../db');

async function listMovies(search, sort) {
  let sql = `SELECT m.movie_id, m.title, m.release_year, m.description,
      m.poster_path, m.tmdb_id, r.average_rating,
      COALESCE(r.rating_count, 0) AS rating_count
    FROM movies m
    LEFT JOIN (
      SELECT movie_id, ROUND(AVG(score), 2) AS average_rating,
        COUNT(*) AS rating_count FROM ratings GROUP BY movie_id
    ) r ON m.movie_id = r.movie_id
    WHERE m.title LIKE ?`;
  if (sort === 'top') {
    sql += ' AND r.rating_count > 0 ORDER BY r.average_rating DESC, r.rating_count DESC, m.title ASC';
  } else if (sort === 'newest') {
    sql += ' ORDER BY m.release_year DESC, m.title ASC';
  } else {
    sql += ' ORDER BY m.title ASC';
  }
  const [rows] = await pool.execute(sql + ' LIMIT 100', [`%${search.trim()}%`]);
  return rows;
}

async function findById(movieId) {
  const [rows] = await pool.execute('SELECT * FROM movies WHERE movie_id = ?', [movieId]);
  return rows[0] || null;
}

async function exists(movieId) {
  const [rows] = await pool.execute('SELECT movie_id FROM movies WHERE movie_id = ?', [movieId]);
  return rows.length > 0;
}

async function findByExternalId(externalId) {
  const [rows] = await pool.execute('SELECT movie_id FROM movies WHERE tmdb_id = ?', [externalId]);
  return rows[0] || null;
}

async function findManualMatches(title, year) {
  const [rows] = await pool.execute(
    `SELECT movie_id FROM movies WHERE title = ? AND release_year = ? AND tmdb_id IS NULL LIMIT 2`,
    [title.slice(0, 255), year]
  );
  return rows;
}

async function linkManualMovie(id, movie) {
  await pool.execute(
    `UPDATE movies SET tmdb_id = ?,
      poster_path = IF(poster_path IS NULL OR poster_path = '', ?, poster_path),
      description = IF(description IS NULL OR description = '', ?, description)
    WHERE movie_id = ? AND tmdb_id IS NULL`,
    [movie.tmdb_id, movie.poster_path, movie.description, id]
  );
}

async function insertExternalMovie(movie) {
  const [result] = await pool.execute(
    `INSERT INTO movies (title, release_year, description, poster_path, tmdb_id)
    VALUES (?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE movie_id = LAST_INSERT_ID(movie_id)`,
    [movie.title.slice(0, 255), movie.release_year, movie.description.slice(0, 60000), movie.poster_path, movie.tmdb_id]
  );
  return result;
}

module.exports = { listMovies, findById, exists, findByExternalId, findManualMatches, linkManualMovie, insertExternalMovie };
