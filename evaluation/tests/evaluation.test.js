'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {buildCases,metricsFor} = require('../core');
const movies=Array.from({length:40},(_,i)=>({movielens_id:i+1,local_movie_id:100+i,title:`Movie ${i}`,genres:'Drama',description:'',release_year:2000}));
const sample=Array.from({length:40},(_,i)=>({userId:'1',movieId:String(i+1),rating:String(i%2===0?5:2),timestamp:String(1+i)}));
test('makes 20 later hidden labels, earlier 1-10 scored history and no label leakage into candidates',()=>{
  const {cases,catalogCount}=buildCases(sample,movies);
  assert.equal(catalogCount,40);assert.equal(cases.length,1);
  assert.equal(cases[0].history.length,20);assert.equal(cases[0].withheld.length,20);
  assert.equal(cases[0].history[0].score,10);assert.equal(cases[0].history[1].score,4);
  assert.equal(cases[0].candidates[0].movie_id,120);
  assert.equal('rating' in cases[0].candidates[0],false);
  assert.equal(cases[0].relevant,10);
});
test('computes precision and recall from five constrained choices',()=>{
  const withheld=Array.from({length:20},(_,i)=>({movie_id:i+1,rating:i<8?4.5:2}));
  const m=metricsFor([{movie_id:1},{movie_id:2},{movie_id:3},{movie_id:9},{movie_id:10}],withheld);
  assert.equal(m.hits,3);assert.equal(m.precisionAt5,0.6);assert.equal(m.recallAt5,3/8);
});
test('unknown, duplicate and wrong-count choices are rejected',()=>{
  const labels=Array.from({length:20},(_,i)=>({movie_id:i+1,rating:4}));
  assert.throws(()=>metricsFor([{movie_id:1}],labels),/Exactly five/);
  assert.throws(()=>metricsFor([1,1,2,3,4].map(movie_id=>({movie_id})),labels),/Invalid or duplicate/);
  assert.throws(()=>metricsFor([1,2,3,4,99].map(movie_id=>({movie_id})),labels),/Invalid or duplicate/);
});
