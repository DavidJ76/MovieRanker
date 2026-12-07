'use strict';
const express = require('express');
const movies = require('../services/movieService');
const router = express.Router();

const TMDB_API = 'https://api.themoviedb.org/3';
const token = () => (process.env.TMDB_READ_TOKEN || '').trim();
const validId = value => /^[1-9]\d*$/.test(String(value)) && Number.isSafeInteger(Number(value));
const posterUrl = path => typeof path === 'string' && /^\/[a-zA-Z0-9_-]+\.(?:jpg|jpeg|png|webp)$/.test(path)
  ? `https://image.tmdb.org/t/p/w500${path}` : null;

async function requestTMDB(path, params = {}) {
  if (!token()) {
    const error = new Error('TMDB_READ_TOKEN is not configured in .env.');
    error.status = 503;
    throw error;
  }
  const url = new URL(`${TMDB_API}${path}`);
  url.searchParams.set('language', 'en-US');
  Object.entries(params).forEach(([key, value]) => url.searchParams.set(key, String(value)));
  let response;
  try {
    response = await fetch(url, { headers: { Authorization: `Bearer ${token()}`, accept: 'application/json' }, signal: AbortSignal.timeout(10000) });
  } catch (error) {
    const failure = new Error('TMDB is unavailable or timed out.');
    failure.status = 502;
    throw failure;
  }
  if (!response.ok) {
    const failure = new Error(response.status === 401 ? 'TMDB rejected your API Read Access Token.'
      : response.status === 429 ? 'TMDB request limit reached. Try again shortly.' : `TMDB returned HTTP ${response.status}.`);
    failure.status = response.status === 429 ? 429 : 502;
    throw failure;
  }
  return response.json();
}
function listItem(movie) {
  return {
    tmdb_id: movie.id,
    title: movie.title,
    release_year: /^\d{4}/.test(movie.release_date || '') ? Number(movie.release_date.slice(0, 4)) : null,
    description: movie.overview || '',
    poster_path: posterUrl(movie.poster_path)
  };
}
function handleTMDBError(res, error) {
  console.error('TMDB request failed:', error.message);
  return res.status(error.status || 500).json({ error: error.message || 'TMDB request failed.' });
}
router.get('/status', (req, res) => res.json({ enabled: Boolean(token()) }));
router.get('/search', async (req, res) => {
  const query = req.query.query;
  if (typeof query !== 'string' || query.trim().length < 2 || query.length > 100) {
    return res.status(400).json({ error: 'Search must be 2 to 100 characters.' });
  }
  try {
    const data = await requestTMDB('/search/movie', { query: query.trim(), include_adult: 'false', page: '1' });
    res.json({ results: (data.results || []).filter(m => !m.adult).slice(0, 18).map(listItem) });
  } catch (error) { return handleTMDBError(res, error); }
});
router.get('/popular', async (req, res) => {
  try {
    const data = await requestTMDB('/movie/popular', { page: '1' });
    res.json({ results: (data.results || []).filter(m => !m.adult).slice(0, 12).map(listItem) });
  } catch (error) { return handleTMDBError(res, error); }
});
router.post('/import', async (req, res) => {
  if (!req.session || !req.session.userId) return res.status(401).json({ error: 'Log in to add a movie from TMDB.' });
  const tmdbId = req.body?.tmdb_id;
  if (!validId(tmdbId)) return res.status(400).json({ error: 'Invalid TMDB movie ID.' });
  try {
    const data = await requestTMDB(`/movie/${Number(tmdbId)}`);
    const movie = listItem(data);
    if (!movie.title || typeof movie.title !== 'string') return res.status(502).json({ error: 'TMDB supplied invalid movie information.' });
    res.json(await movies.importMovie(movie));
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') {
      const existing = await movies.findByExternalId(Number(tmdbId));
      if (existing) return res.json({ movie_id: existing.movie_id, added: false });
    }
    return handleTMDBError(res, error);
  }
});
router.get('/trending', async (req, res) => {
  try {
    const data = await requestTMDB('/trending/movie/week', { page: 1 });
    const results = (data.results || []).filter(movie => movie && !movie.adult && movie.id && movie.title).slice(0, 5).map(listItem);
    res.json({ results });
  } catch (error) {
    console.error('TMDB trending request failed:', error.message);
    res.status(error.status || 502).json({ error: error.message || 'Unable to load trending movies.' });
  }
});
router.get('/movie/:id', async (req, res) => {
  const tmdbId = req.params.id;
  if (!validId(tmdbId)) return res.status(400).json({ error: 'Invalid TMDB movie ID.' });
  try {
    const [details, existing] = await Promise.all([
      requestTMDB(`/movie/${Number(tmdbId)}`), movies.findByExternalId(Number(tmdbId))
    ]);
    res.json({ ...listItem(details), movie_id: existing ? existing.movie_id : null });
  } catch (error) { return handleTMDBError(res, error); }
});
module.exports = router;
