const test = require('node:test');
const assert = require('node:assert/strict');
const { getRecommendations } = require('../services/recommendationService');
const history = [{ movie_id: 1, title: 'Alien', score: 9, review: 'I like suspense.', release_year: 1979 }];
const candidates = Array.from({ length: 6 }, (_, i) => ({ movie_id: i + 2, title: `Movie ${i + 2}`, release_year: 2000, description: 'A film.' }));
const repository = { getHistory: async id => { assert.equal(id, 42); return history; }, getCandidates: async id => { assert.equal(id, 42); return candidates; } };
const answer = ids => ({ preferences: 'Suspense', recommendations: ids.map(movie_id => ({ movie_id, reason: 'A suspenseful film.' })) });
const fakeResponse = data => ({ ok: true, json: async () => ({ status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(data) }] }] }) });
const call = (ids, repo = repository) => getRecommendations(42, { repository: repo, apiKey: 'fake-key', fetchImpl: async () => fakeResponse(answer(ids)) });
test('five valid catalog recommendations, no account identifiers sent', async () => {
  const result = await getRecommendations(42, { repository, includeReviews: true, apiKey: 'fake-key', fetchImpl: async (url, options) => {
    assert.equal(url, 'https://api.openai.com/v1/responses');
    const body = JSON.parse(options.body);
    assert.equal(body.store, false); assert.equal(body.text.format.strict, true);
    const input = JSON.parse(body.input);
    assert.equal(input.history[0].review, 'I like suspense.');
    assert.equal(input.history[0].user_id, undefined); assert.equal(input.userId, undefined);
    return fakeResponse(answer([2, 3, 4, 5, 6]));
  }});
  assert.equal(result.recommendations.length, 5); assert.equal(result.recommendations[0].title, 'Movie 2');
});
test('duplicate and unknown movie IDs rejected', async () => {
  await assert.rejects(call([2, 2, 4, 5, 6]), /invalid movie choices/);
  await assert.rejects(call([1, 3, 4, 5, 6]), /invalid movie choices/);
});
test('empty history never calls API', async () => {
  const result = await getRecommendations(42, { repository: { getHistory: async () => [] }, fetchImpl: async () => assert.fail(), apiKey: '' });
  assert.equal(result.recommendations.length, 0);
});
test('fewer candidates returns fewer recommendations', async () => {
  const result = await call([2, 3], { ...repository, getCandidates: async () => candidates.slice(0, 2) });
  assert.equal(result.recommendations.length, 2); assert.match(result.message, /Only 2/);
});
test('missing API key rejected', async () => {
  await assert.rejects(getRecommendations(42, { repository, apiKey: '' }), /not configured/);
});
test('incomplete response and rate limit handled', async () => {
  await assert.rejects(getRecommendations(42, { repository, apiKey: 'fake', fetchImpl: async () => ({ ok: true, json: async () => ({ status: 'incomplete' }) }) }), /complete recommendation/);
  await assert.rejects(getRecommendations(42, { repository, apiKey: 'fake', fetchImpl: async () => ({ ok: false, status: 429 }) }), /quota/);
});
test('automatic default excludes review text and returns poster metadata', async () => {
  const repo = {...repository, getCandidates: async () => candidates.map(m => ({...m, poster_path: 'https://example.com/poster.jpg'}))};
  const result = await getRecommendations(42, {repository:repo, apiKey:'fake', fetchImpl:async (url,options) => {
    const input = JSON.parse(JSON.parse(options.body).input);
    assert.equal(Object.hasOwn(input.history[0],'review'),false);
    return fakeResponse(answer([2,3,4,5,6]));
  }});
  assert.equal(result.recommendations[0].poster_path,'https://example.com/poster.jpg');
});
test('cache coalesces concurrent requests, isolates users and review preference, expires and invalidates', async () => {
  const {createCachedRecommender} = require('../services/recommendationCache');
  let calls=0, time=100000, score=9;
  const repo={getHistory:async()=>[{...history[0],score}],getCandidates:async()=>candidates};
  const recommend=createCachedRecommender({repository:repo, now:()=>time, ttl:100, cooldown:10, generate:async(id,{includeReviews})=>({id,includeReviews,calls:++calls})});
  const [a,b]=await Promise.all([recommend(1),recommend(1)]);
  assert.deepEqual(a,b); assert.equal(calls,1);
  await recommend(1); assert.equal(calls,1);
  await recommend(2); await recommend(1,true); assert.equal(calls,3);
  time+=11;score=8;await recommend(1);assert.equal(calls,4);
  time+=101;await recommend(1);assert.equal(calls,5);
});
