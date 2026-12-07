const express = require('express');
const movies = require('../services/movieService');
const router = express.Router();

router.get('/', async (req, res) => {
  try {
    const search = req.query.search ?? '';
    const sort = req.query.sort ?? 'az';
    if (typeof search !== 'string' || search.length > 100) {
      return res.status(400).json({ error: 'Invalid search query' });
    }
    if (!['az', 'top', 'newest'].includes(sort)) {
      return res.status(400).json({ error: 'Invalid sorting option' });
    }
    res.json(await movies.listMovies(search, sort));
  } catch (error) {
    console.error('Movie retrieval error:', error);
    res.status(500).json({ error: 'Failed to retrieve movies' });
  }
});

router.get('/:id', async (req, res) => {
  try {
    const movieId = Number(req.params.id);
    if (!Number.isSafeInteger(movieId) || movieId <= 0) return res.status(400).json({ error: 'Invalid movie ID' });
    const movie = await movies.findById(movieId);
    if (!movie) return res.status(404).json({ error: 'Movie not found' });
    res.json(movie);
  } catch (error) {
    console.error('Individual movie error:', error);
    res.status(500).json({ error: 'Failed to retrieve movie' });
  }
});

module.exports = router;
