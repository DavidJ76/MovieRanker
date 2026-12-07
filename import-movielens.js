'use strict';
// Run from MovieRanker root. Only --apply writes to the database.
// Dataset: GroupLens MovieLens Latest Small (2018-09).
const fs = require('node:fs');
const path = require('node:path');

function selectMovies(dir, limit, parse) {
  const read = name => parse(fs.readFileSync(path.join(dir, name)), {
    columns: true, bom: true, skip_empty_lines: true
  });
  const movies = read('movies.csv');
  const links = new Map(read('links.csv').map(r => [r.movieId, r]));
  const counts = new Map();
  for (const r of read('ratings.csv')) {
    const score = Number(r.rating);
    if (!Number.isFinite(score) || score < 0.5 || score > 5) continue;
    const stat = counts.get(r.movieId) || { count: 0, sum: 0 };
    stat.count++; stat.sum += score; counts.set(r.movieId, stat);
  }
  const seen = new Set();
  return movies.map(m => {
    const link = links.get(m.movieId);
    const stat = counts.get(m.movieId) || { count: 0, sum: 0 };
    const year = /\((\d{4})\)\s*$/.exec(m.title);
    return { id: Number(m.movieId), title: m.title.replace(/\s*\(\d{4}\)\s*$/, ''), year: year ? Number(year[1]) : null,
      genres: m.genres, externalId: Number(link?.tmdbId), imdbId: link?.imdbId ? `tt${link.imdbId}` : null,
      count: stat.count, average: stat.count ? stat.sum / stat.count : null };
  }).filter(m => Number.isSafeInteger(m.id) && m.id > 0 && Number.isSafeInteger(m.externalId) && m.externalId > 0 && m.year && m.count)
    .sort((a,b) => b.count-a.count || a.id-b.id)
    .filter(m => { if (seen.has(m.externalId)) return false; seen.add(m.externalId); return true; }).slice(0,limit);
}

async function metadata(movie, token) {
  const url = `https://api.themoviedb.org/3/movie/${movie.externalId}?language=en-US`;
  let response;
  for (let tries=0; tries<3; tries++) {
    response = await fetch(url, {headers:{Authorization:`Bearer ${token}`,accept:'application/json'},signal:AbortSignal.timeout(15000)});
    if (response.status !== 429) break;
    await new Promise(resolve => setTimeout(resolve, Math.min(30, Math.max(1,Number(response.headers.get('retry-after'))||3))*1000));
  }
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`Movie metadata service HTTP ${response.status}; check token or retry later.`);
  const data = await response.json();
  if (!data.title || data.adult || Number(data.id)!==movie.externalId) return null;
  return {title:String(data.title).slice(0,255), year:/^\d{4}/.test(data.release_date||'')?Number(data.release_date.slice(0,4)):movie.year,
    description:String(data.overview||'').slice(0,15000), poster:typeof data.poster_path==='string' && /^\/[a-zA-Z0-9_-]+\.(jpg|jpeg|png|webp)$/.test(data.poster_path)?`https://image.tmdb.org/t/p/w500${data.poster_path}`:''};
}

async function main() {
  const {parse} = require('csv-parse/sync');
  const args = process.argv.slice(2);
  const dir = path.resolve(args.find(a=>!a.startsWith('--')) || 'data/ml-latest-small');
  const limitArg = args.find(a=>a.startsWith('--limit='));
  const limit = limitArg ? Number(limitArg.split('=')[1]) : 200;
  if (!Number.isSafeInteger(limit) || limit<1 || limit>1000) throw new Error('Use --limit=1 through --limit=1000.');
  const selected = selectMovies(dir,limit,parse);
  if (!selected.length) throw new Error('No eligible movies found. Check the CSV files.');
  console.log(`Selected ${selected.length} movies by number of MovieLens ratings.`);
  console.table(selected.slice(0,10).map(m=>({title:m.title,year:m.year,ratings:m.count})));
  if (!args.includes('--apply')) {console.log('Preview only. Add --apply to import into MySQL.');return;}
  require('dotenv').config({path:path.join(__dirname,'.env')});
  const token = (process.env.TMDB_READ_TOKEN||'').trim();
  if (!token) throw new Error('TMDB_READ_TOKEN is missing from .env. The existing movie metadata integration supplies posters and descriptions.');
  const pool = require('./db');
  let inserted=0, matched=0, skipped=0;
  try {
    // Fail before writing if required application columns are missing.
    await pool.execute('SELECT movie_id,title,release_year,description,poster_path,tmdb_id FROM movies LIMIT 0');
    // New provenance table; no changes to existing app tables or community ratings.
    await pool.execute(`CREATE TABLE IF NOT EXISTS movielens_catalog (
      movielens_id INT PRIMARY KEY, local_movie_id BIGINT NOT NULL,
      imdb_id VARCHAR(20), genres VARCHAR(255) NOT NULL,
      dataset_rating_count INT NOT NULL, dataset_average DECIMAL(4,2),
      INDEX idx_ml_local_movie (local_movie_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
    // Least popular first so the existing newest-ID fallback favors popular movies.
    for (const m of [...selected].reverse()) {
      const [existing] = await pool.execute('SELECT movie_id FROM movies WHERE tmdb_id = ? LIMIT 2',[m.externalId]);
      if (existing.length>1) {skipped++;console.log(`Skipped ambiguous external ID: ${m.id}`);continue;}
      let info = null;
      if (!existing.length) {
        info = await metadata(m,token);
        if (!info) {skipped++;console.log(`Skipped unavailable metadata: ${m.id}`);continue;}
      }
      const conn=await pool.getConnection();
      let created=false;
      try {
        await conn.beginTransaction();
        const [current] = await conn.execute('SELECT movie_id FROM movies WHERE tmdb_id = ? LIMIT 2',[m.externalId]);
        if (current.length>1) {await conn.rollback();skipped++;continue;}
        let localId=current[0]?.movie_id;
        if (!localId) {
          if (!info) throw new Error('Catalog changed during import. Stop the website and rerun.');
          const [same] = await conn.execute('SELECT movie_id,tmdb_id FROM movies WHERE title = ? AND release_year = ? LIMIT 2',[info.title,info.year]);
          if (same.length) { // Do not create a duplicate or alter manually-added movies.
            if (same.length!==1 || same[0].tmdb_id!==null) {await conn.rollback();skipped++;console.log(`Skipped ambiguous title: ${info.title}`);continue;}
            localId=same[0].movie_id;
            // Link the existing manual row only in the provenance table; do not update it.
          } else {
            const [result]=await conn.execute('INSERT INTO movies (title,release_year,description,poster_path,tmdb_id) VALUES (?,?,?,?,?)',[info.title,info.year,info.description,info.poster,m.externalId]);
            localId=result.insertId;created=true;
          }
        }
        await conn.execute(`INSERT INTO movielens_catalog (movielens_id,local_movie_id,imdb_id,genres,dataset_rating_count,dataset_average)
          VALUES (?,?,?,?,?,?) ON DUPLICATE KEY UPDATE local_movie_id=VALUES(local_movie_id),imdb_id=VALUES(imdb_id),genres=VALUES(genres),dataset_rating_count=VALUES(dataset_rating_count),dataset_average=VALUES(dataset_average)`,
          [m.id,localId,m.imdbId,m.genres,m.count,m.average]);
        await conn.commit();
        if (created) inserted++;else matched++;
        if ((inserted+matched)%25===0) console.log(`Processed ${inserted+matched} movies (${inserted} added, ${matched} matched).`);
      } catch(error) {await conn.rollback();throw error;} finally {conn.release();}
    }
    console.log(`Done: ${inserted} new movies, ${matched} existing movies mapped, ${skipped} skipped. Community ratings unchanged.`);
  } finally {await pool.end();}
}
if(require.main===module)main().catch(e=>{console.error('Import stopped:',e.message);console.error('Previously committed rows are retained; fix the issue and rerun.');process.exitCode=1;});
module.exports={selectMovies};
