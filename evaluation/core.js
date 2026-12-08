"use strict";

function buildCases(
  ratingRows,
  catalogRows,
  { users = 10, holdout = 20, minHistory = 10 } = {},
) {
  if (
    !Number.isSafeInteger(users) ||
    users < 1 ||
    !Number.isSafeInteger(holdout) ||
    holdout < 5 ||
    !Number.isSafeInteger(minHistory) ||
    minHistory < 1
  ) {
    throw new Error("Invalid evaluation settings.");
  }
  const catalog = new Map();
  const localIds = new Set();
  for (const item of catalogRows) {
    const movieLensId = Number(item.movielens_id);
    const localMovieId = Number(item.local_movie_id);
    if (
      !Number.isSafeInteger(movieLensId) ||
      !Number.isSafeInteger(localMovieId) ||
      !item.title ||
      localIds.has(localMovieId)
    )
      continue;
    catalog.set(movieLensId, { ...item, movie_id: localMovieId });
    localIds.add(localMovieId);
  }
  const byUser = new Map();
  for (const record of ratingRows) {
    const uid = Number(record.userId);
    const mid = Number(record.movieId);
    const score = Number(record.rating);
    const timestamp = Number(record.timestamp);
    const movie = catalog.get(mid);
    if (
      !movie ||
      !Number.isSafeInteger(uid) ||
      !Number.isSafeInteger(mid) ||
      !Number.isFinite(score) ||
      score < 0.5 ||
      score > 5 ||
      !Number.isFinite(timestamp)
    )
      continue;
    if (!byUser.has(uid)) byUser.set(uid, []);
    byUser.get(uid).push({ uid, mid, rating: score, timestamp, movie });
  }

  const cases = [];
  for (const [uid, records] of [...byUser.entries()].sort(
    (a, b) => a[0] - b[0],
  )) {
    // Timestamp-sorted: the last 20 ratings form the hidden test set.
    records.sort((a, b) => a.timestamp - b.timestamp || a.mid - b.mid);
    const dedup = new Map();
    for (const record of records) dedup.set(record.mid, record);
    const ratings = [...dedup.values()].sort(
      (a, b) => a.timestamp - b.timestamp || a.mid - b.mid,
    );
    if (ratings.length < minHistory + holdout) continue;
    const test = ratings.slice(-holdout);
    const relevant = test.filter((r) => r.rating >= 4).length;
    // At least some positive and negative labels make each ranking meaningful.
    if (relevant < 3 || holdout - relevant < 3) continue;
    const known = ratings.slice(0, -holdout).slice(-40); // Matches site's 40-rating limit.
    const history = known.map((r) => ({
      movie_id: r.movie.movie_id,
      title: r.movie.title,
      release_year: r.movie.release_year,
      score: r.rating * 2, // MovieLens 0.5-5 stars -> MovieRanker 1-10 scale.
      review: null,
    }));
    const candidates = test.map((r) => ({
      movie_id: r.movie.movie_id,
      title: r.movie.title,
      release_year: r.movie.release_year,
      poster_path: r.movie.poster_path,
      description:
        `Genres: ${r.movie.genres || "Unknown"} | ${r.movie.description || ""}`.slice(
          0,
          500,
        ),
    }));
    cases.push({
      userId: uid,
      history,
      candidates,
      withheld: test.map((r) => ({
        movie_id: r.movie.movie_id,
        rating: r.rating,
        title: r.movie.title,
      })),
      relevant,
    });
    if (cases.length === users) break;
  }
  return { cases, catalogCount: catalog.size, userCount: byUser.size };
}

function metricsFor(recommendations, withheld) {
  if (!Array.isArray(recommendations) || recommendations.length !== 5)
    throw new Error("Exactly five recommendations are required.");
  const known = new Map(
    withheld.map((r) => [Number(r.movie_id), Number(r.rating)]),
  );
  const selected = new Set();
  let hits = 0;
  for (const rec of recommendations) {
    const id = Number(rec.movie_id);
    if (!Number.isSafeInteger(id) || !known.has(id) || selected.has(id))
      throw new Error(`Invalid or duplicate recommended ID ${id}`);
    selected.add(id);
    if (known.get(id) >= 4) hits++;
  }
  const relevant = [...known.values()].filter((r) => r >= 4).length;
  if (!relevant) throw new Error("No relevant candidates in withheld set.");
  return { hits, relevant, precisionAt5: hits / 5, recallAt5: hits / relevant };
}

module.exports = { buildCases, metricsFor };
