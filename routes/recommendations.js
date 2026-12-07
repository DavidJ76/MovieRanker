const express = require('express');
const { RecommendationError } = require('../services/recommendationService');
const { createCachedRecommender } = require('../services/recommendationCache');
const repository = require('../repositories/recommendationRepository');
const router = express.Router();
const recommend = createCachedRecommender({ repository });

router.post('/', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  if (!req.session?.userId) return res.status(401).json({ error: 'Log in to see personalized recommendations.' });
  if (!req.is('application/json')) return res.status(415).json({ error: 'Send a JSON request.' });
  // Only share review text after the user opts in. Ratings alone work automatically.
  const includeReviews = req.body?.includeReviews === true;
  try {
    res.json(await recommend(req.session.userId, includeReviews));
  } catch (error) {
    if (error instanceof RecommendationError) return res.status(error.status).json({ error: error.message });
    console.error('Recommendation failure:', error.code || error.name);
    res.status(500).json({ error: 'Could not load recommendations.' });
  }
});
module.exports = router;
