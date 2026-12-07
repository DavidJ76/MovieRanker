const express = require('express');
const ratings = require('../services/ratingService');
const router = express.Router();

function validMovieId(id) {
  const number = Number(id);
  return /^[1-9]\d*$/.test(String(id)) && Number.isSafeInteger(number) && number > 0;
}

router.get('/:movieId/ratings', async (req, res) => {
  const movieId = req.params.movieId;
  if (!validMovieId(movieId)) return res.status(400).json({ error: 'Invalid movie ID' });
  try {
    res.json(await ratings.getMovieRatings(movieId));
  } catch (error) {
    console.error('Get ratings error:', error);
    res.status(500).json({ error: 'Failed to retrieve ratings' });
  }
});

router.get('/:movieId/my-rating', async (req, res) => {
  if (!req.session || !req.session.userId) return res.status(401).json({ error: 'You must log in' });
  const movieId = req.params.movieId;
  if (!validMovieId(movieId)) return res.status(400).json({ error: 'Invalid movie ID' });
  try {
    res.json({ rating: await ratings.findUserRating(req.session.userId, movieId) });
  } catch (error) {
    console.error('My rating error:', error);
    res.status(500).json({ error: 'Failed to retrieve your rating' });
  }
});

router.post('/:movieId/ratings', async (req, res) => {
  if (!req.session || !req.session.userId) return res.status(401).json({ error: 'You must log in to rate movies' });
  const movieId = req.params.movieId;
  const { score, review } = req.body || {};
  if (!validMovieId(movieId)) return res.status(400).json({ error: 'Invalid movie ID' });
  if (!Number.isInteger(score) || score < 1 || score > 10) {
    return res.status(400).json({ error: 'Rating must be a whole number from 1 to 10' });
  }
  if (review !== undefined && review !== null && typeof review !== 'string') {
    return res.status(400).json({ error: 'Review must be text' });
  }
  const cleanReview = (review || '').trim();
  if (cleanReview.length > 2000) return res.status(400).json({ error: 'Review cannot exceed 2000 characters' });
  try {
    const saved = await ratings.saveRating(req.session.userId, movieId, score, cleanReview);
    if (!saved) return res.status(404).json({ error: 'Movie not found' });
    res.json({ message: 'Rating saved successfully!' });
  } catch (error) {
    console.error('Save rating error:', error);
    res.status(500).json({ error: 'Failed to save rating' });
  }
});

router.delete('/:movieId/review', async (req, res) => {
  console.log('DELETE REVIEW endpoint reached:', req.params.movieId);
  if (!req.session || !req.session.userId) return res.status(401).json({ error: 'You must log in to delete reviews' });
  const movieId = req.params.movieId;
  if (!validMovieId(movieId)) return res.status(400).json({ error: 'Invalid movie ID' });
  try {
    if (!(await ratings.deleteReview(req.session.userId, movieId))) {
      return res.status(404).json({ error: 'No written review found for this movie' });
    }
    console.log(`Written review deleted for movie ${movieId}`);
    res.json({ message: 'Review deleted. Your numerical rating was kept.' });
  } catch (error) {
    console.error('Delete review error:', error);
    res.status(500).json({ error: 'Failed to delete review' });
  }
});

router.delete('/:movieId/ratings', async (req, res) => {
  console.log('DELETE RATING endpoint reached:', req.params.movieId);
  if (!req.session || !req.session.userId) return res.status(401).json({ error: 'You must log in to delete ratings' });
  const movieId = req.params.movieId;
  if (!validMovieId(movieId)) return res.status(400).json({ error: 'Invalid movie ID' });
  try {
    if (!(await ratings.deleteRating(req.session.userId, movieId))) {
      return res.status(404).json({ error: 'You have not rated this movie' });
    }
    console.log(`Rating deleted for movie ${movieId}`);
    res.json({ message: 'Rating and review deleted successfully!' });
  } catch (error) {
    console.error('Delete rating error:', error);
    res.status(500).json({ error: 'Failed to delete rating' });
  }
});

console.log('MovieRanker ratings routes loaded.');
module.exports = router;
