const ratings = require('../repositories/ratingRepository');
const movies = require('../repositories/movieRepository');

async function getMovieRatings(movieId) {
  const summary = await ratings.getSummary(movieId);
  const reviews = await ratings.getReviews(movieId);
  return { average_rating: summary.average_rating, rating_count: summary.rating_count, reviews };
}

async function saveRating(userId, movieId, score, review) {
  if (!(await movies.exists(movieId))) return false;
  await ratings.saveRating(userId, movieId, score, review || null);
  return true;
}

module.exports = { getMovieRatings, saveRating, findUserRating: ratings.findUserRating,
  deleteReview: ratings.deleteReview, deleteRating: ratings.deleteRating };
