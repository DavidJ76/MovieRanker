const { createHash } = require('node:crypto');
const { getRecommendations, RecommendationError } = require('./recommendationService');

function createCachedRecommender({ repository, generate = getRecommendations,
  now = Date.now, ttl = 15 * 60 * 1000, cooldown = 30 * 1000 } = {}) {
  const cache = new Map(), pending = new Map(), lastAttempt = new Map();
  const maxEntries = 1000, maxConcurrent = 3;
  return async function recommend(userId, includeReviews = false) {
    const time = now();
    for (const [key, entry] of cache) if (entry.expires <= time) cache.delete(key);
    for (const [key, attempted] of lastAttempt) if (time - attempted >= cooldown) lastAttempt.delete(key);
    const key = `${userId}:${includeReviews ? 1 : 0}`;
    const history = await repository.getHistory(userId);
    if (!history.length) return { preferences: '', recommendations: [], message: 'Rate a few movies to unlock your personalized recommendations.' };
    const candidates = await repository.getCandidates(userId);
    if (!candidates.length) return { preferences: '', recommendations: [], message: 'No unrated movies are available in the catalog yet.' };
    const fingerprint = createHash('sha256').update(JSON.stringify({
      history: history.map(m => [m.movie_id, m.title, m.release_year, m.score, includeReviews ? m.review : null]),
      candidates: candidates.map(m => [m.movie_id, m.title, m.release_year, m.description, m.poster_path])
    })).digest('hex');
    const saved = cache.get(key);
    if (saved?.fingerprint === fingerprint && saved.expires > now()) return saved.result;
    const active = pending.get(key);
    if (active) {
      if (active.fingerprint === fingerprint) return active.promise;
      throw new RecommendationError(429, 'Recommendations are updating. Refresh shortly.');
    }
    if (lastAttempt.has(key) || pending.size >= maxConcurrent || lastAttempt.size >= maxEntries) {
      throw new RecommendationError(429, 'Recommendations are updating. Refresh shortly.');
    }
    lastAttempt.set(key, now());
    const promise = Promise.resolve().then(() => generate(userId, {
      repository: { getHistory: async () => history, getCandidates: async () => candidates }, includeReviews
    })).then(result => {
      if (cache.size >= maxEntries) cache.delete(cache.keys().next().value);
      cache.set(key, { fingerprint, result, expires: now() + ttl });
      return result;
    }).finally(() => pending.delete(key));
    pending.set(key, { fingerprint, promise });
    return promise;
  };
}
module.exports = { createCachedRecommender };
