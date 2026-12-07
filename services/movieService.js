const movies = require('../repositories/movieRepository');

// Preserve the existing external-catalog import behavior and local movie IDs.
async function importMovie(movie) {
  const existing = await movies.findByExternalId(movie.tmdb_id);
  if (existing) return { movie_id: existing.movie_id, added: false };

  if (movie.release_year !== null) {
    const matches = await movies.findManualMatches(movie.title, movie.release_year);
    if (matches.length > 1) {
      const error = new Error('Multiple manual movies match this title and year. Link them manually first.');
      error.status = 409;
      throw error;
    }
    if (matches.length === 1) {
      const id = matches[0].movie_id;
      await movies.linkManualMovie(id, movie);
      return { movie_id: id, added: false, linked_manual: true };
    }
  }
  const result = await movies.insertExternalMovie(movie);
  return { movie_id: result.insertId, added: result.affectedRows === 1 };
}

module.exports = { listMovies: movies.listMovies, findById: movies.findById,
  findByExternalId: movies.findByExternalId, importMovie };
