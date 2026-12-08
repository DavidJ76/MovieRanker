"use strict";
/*
  Tests the SAME getRecommendations() function used by MovieRanker's website.
  Does not write to MySQL or modify any registered MovieRanker users.
  Commands:
    node evaluation/evaluate-movielens.js --check
    node evaluation/evaluate-movielens.js --run
*/
const fs = require("node:fs");
const path = require("node:path");
const { performance } = require("node:perf_hooks");
require("dotenv").config({ path: path.resolve(__dirname, "../.env") });
const { parse } = require("csv-parse/sync");
const pool = require("../db");
const { getRecommendations } = require("../services/recommendationService");
const { buildCases, metricsFor } = require("./core");
const OUTPUT = path.join(__dirname, "results");
const CSV = path.resolve(__dirname, "../data/ml-latest-small/ratings.csv");

function csvEscape(value) {
  const str = value === null || value === undefined ? "" : String(value);
  return /[\r\n,\"]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
}
function htmlEscape(value) {
  return String(value).replace(
    /[&<>"']/g,
    (char) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        char
      ],
  );
}
function mean(values) {
  return values.length
    ? values.reduce((a, b) => a + b, 0) / values.length
    : null;
}
function nice(value, digits = 3) {
  return value === null || value === undefined
    ? "N/A"
    : Number(value).toFixed(digits);
}

function getPrice(key) {
  const raw = process.env[key];
  if (raw === undefined || raw === "") return null;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0)
    throw new Error(
      `${key} must be a nonnegative USD price per 1 million tokens.`,
    );
  return value;
}

async function prepare() {
  if (!fs.existsSync(CSV))
    throw new Error(
      `Missing ${CSV}. Restore data/ml-latest-small/ratings.csv before running.`,
    );
  const ratingRows = parse(fs.readFileSync(CSV, "utf8"), {
    columns: true,
    skip_empty_lines: true,
    bom: true,
  });
  const [catalogRows] = await pool.execute(`
    SELECT mc.movielens_id, mc.local_movie_id, mc.genres,
           m.title, m.release_year, m.description, m.poster_path
    FROM movielens_catalog mc
    INNER JOIN movies m ON m.movie_id = mc.local_movie_id
    ORDER BY mc.movielens_id
  `);
  const result = buildCases(ratingRows, catalogRows, {
    users: 10,
    holdout: 20,
    minHistory: 10,
  });
  return { ...result, ratingCount: ratingRows.length };
}

function chartSvg(rows) {
  const w = 860,
    h = Math.max(260, 90 + rows.length * 43);
  const lines = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="Precision at 5 and Recall at 5 by MovieLens test user">`,
    '<rect width="100%" height="100%" fill="#ffffff"/>',
    '<text x="18" y="29" font-family="Arial" font-size="20" font-weight="700" fill="#202124">Recommendation quality by test user</text>',
    '<rect x="520" y="15" width="14" height="14" fill="#3968a6"/><text x="540" y="27" font-family="Arial" font-size="13" fill="#202124">Precision@5</text>',
    '<rect x="675" y="15" width="14" height="14" fill="#70a7c7"/><text x="695" y="27" font-family="Arial" font-size="13" fill="#202124">Recall@5</text>',
  ];
  rows.forEach((r, i) => {
    const y = 65 + i * 43;
    lines.push(
      `<text x="18" y="${y + 16}" font-family="Arial" font-size="13" fill="#202124">User ${r.userId}</text>`,
    );
    lines.push(
      `<rect x="135" y="${y}" width="${Math.max(0, 450 * r.precisionAt5)}" height="15" fill="#3968a6"/>`,
    );
    lines.push(
      `<rect x="135" y="${y + 17}" width="${Math.max(0, 450 * r.recallAt5)}" height="15" fill="#70a7c7"/>`,
    );
    lines.push(
      `<text x="600" y="${y + 14}" font-family="Arial" font-size="12" fill="#202124">P ${nice(r.precisionAt5, 2)} · R ${nice(r.recallAt5, 2)}</text>`,
    );
  });
  lines.push("</svg>");
  return lines.join("\n");
}

function saveReports(rows, failures, info, model, rates) {
  fs.mkdirSync(OUTPUT, { recursive: true });
  const summary = {
    model,
    source:
      "MovieLens Latest Small ratings.csv (selected movies mapped by movielens_catalog)",
    method:
      "chronological withheld-rated-candidates re-ranking; 20 withheld labelled movies per user; 5 selections; relevance=MovieLens rating>=4/5",
    knownRatingsScale:
      "MovieLens 0.5-5 stars converted to MovieRanker 1-10 by multiplying by two",
    reviewsTested: false,
    evaluatedUsers: rows.length,
    labelledTestRecords: rows.length * 20,
    meanPrecisionAt5: mean(rows.map((r) => r.precisionAt5)),
    meanRecallAt5: mean(rows.map((r) => r.recallAt5)),
    meanLatencyMs: mean(rows.map((r) => r.latencyMs)),
    inputTokens: rows.reduce((s, r) => s + r.inputTokens, 0),
    outputTokens: rows.reduce((s, r) => s + r.outputTokens, 0),
    estimatedCostUSD:
      rates.input === null || rates.output === null
        ? null
        : rows.reduce((s, r) => s + (r.estimatedCostUSD ?? 0), 0),
    estimatedCostPer100RequestsUSD:
      rates.input === null || rates.output === null
        ? null
        : (rows.reduce((s, r) => s + (r.estimatedCostUSD ?? 0), 0) /
            rows.length) *
          100,
    failures,
    generatedAt: new Date().toISOString(),
  };
  const headers = [
    "userId",
    "knownRatings",
    "labelledCandidates",
    "relevantCandidates",
    "hits",
    "precisionAt5",
    "recallAt5",
    "latencyMs",
    "inputTokens",
    "outputTokens",
    "estimatedCostUSD",
  ];
  const csv =
    [
      headers.join(","),
      ...rows.map((r) => headers.map((h) => csvEscape(r[h])).join(",")),
    ].join("\n") + "\n";
  fs.writeFileSync(path.join(OUTPUT, "results.csv"), csv);
  fs.writeFileSync(
    path.join(OUTPUT, "summary.json"),
    JSON.stringify(summary, null, 2) + "\n",
  );
  fs.writeFileSync(path.join(OUTPUT, "chart.svg"), chartSvg(rows));
  const tr = rows
    .map(
      (r) =>
        `<tr>${[r.userId, r.knownRatings, r.relevantCandidates, r.hits, nice(r.precisionAt5, 3), nice(r.recallAt5, 3), nice(r.latencyMs, 0), r.inputTokens, r.outputTokens].map((v) => `<td>${htmlEscape(v)}</td>`).join("")}</tr>`,
    )
    .join("");
  const html = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>MovieRanker AI Evaluation</title><style>body{font:16px/1.55 system-ui,Arial;max-width:1000px;padding:24px;margin:auto;color:#202124}table{border-collapse:collapse;width:100%;overflow:auto;display:block}th,td{border:1px solid #ddd;padding:7px 10px;white-space:nowrap}th{background:#f3f4f6}img{max-width:100%}small{color:#565e66}</style><h1>MovieRanker AI — MovieLens evaluation</h1><p><b>Model:</b> ${htmlEscape(model)} | <b>Evaluated users:</b> ${rows.length} | <b>Labelled records:</b> ${summary.labelledTestRecords}</p><p><b>Mean Precision@5:</b> ${nice(summary.meanPrecisionAt5, 3)} | <b>Mean Recall@5:</b> ${nice(summary.meanRecallAt5, 3)} | <b>Mean latency:</b> ${nice(summary.meanLatencyMs, 0)} ms</p><p><b>API tokens:</b> ${summary.inputTokens} input / ${summary.outputTokens} output. <b>Estimated cost per 100 requests:</b> ${summary.estimatedCostPer100RequestsUSD === null ? "Not configured (provide USD token rates in .env)" : "$" + nice(summary.estimatedCostPer100RequestsUSD, 4)}.</p><img src="chart.svg" alt="Per-user precision and recall chart"><h2>Results by test user</h2><table><thead><tr>${["User", "Known ratings", "Relevant withheld", "Hits in top 5", "Precision@5", "Recall@5", "Latency (ms)", "Input tokens", "Output tokens"].map((t) => `<th>${t}</th>`).join("")}</tr></thead><tbody>${tr}</tbody></table><h2>Method and limitations</h2><p>Original MovieLens ratings.csv; for each selected user, sort their ratings in time order. Use up to 40 earlier ratings as the user profile and hold out the last 20 rated movies. Ask the website's existing <code>getRecommendations()</code> service to choose five from those 20 candidate movies without showing withheld ratings. A movie is relevant if its withheld score is at least 4/5. No reviews were available in this dataset, so the evaluation tests numerical-rating preferences only.</p><p><b>Scope:</b> This is constrained re-ranking of already-rated candidates, not full-catalog discovery. It does not measure cold starts, review-text analysis, or whether recommendations are good for unseen/unrated movies. Users are selected for having sufficient data with mixed labels, so results may not generalize to every MovieRanker user.</p><p><small>Failures: ${failures.length}. Generated ${htmlEscape(summary.generatedAt)}.</small></p></html>`;
  fs.writeFileSync(path.join(OUTPUT, "evaluation-report.html"), html);
  return summary;
}

async function main() {
  const command = process.argv[2];
  if (!["--check", "--run"].includes(command)) {
    console.log("Usage: node evaluation/evaluate-movielens.js --check | --run");
    return;
  }
  const info = await prepare();
  console.log(
    `MovieLens source: ${info.ratingCount} ratings, ${info.catalogCount} mapped movies, ${info.userCount} users with mapped ratings.`,
  );
  console.log(
    `Eligible selected users: ${info.cases.length} (each has 20 hidden labelled candidate movies and >=10 known ratings).`,
  );
  console.table(
    info.cases.map((c) => ({
      userId: c.userId,
      known: c.history.length,
      withheld: c.withheld.length,
      relevant: c.relevant,
    })),
  );
  if (info.cases.length < 3) {
    throw new Error(
      "Fewer than 3 eligible test users (=60 labelled records). Import more catalogue movies using import-movielens.js --limit=... --apply, then retry. Do not change registered user ratings.",
    );
  }
  if (command === "--check") {
    console.log(
      `CHECK PASSED: ${info.cases.length * 20} labelled records available. No OpenAI calls made.`,
    );
    return;
  }
  if (!process.env.OPENAI_API_KEY)
    throw new Error("OPENAI_API_KEY missing from your .env.");
  const rates = {
    input: getPrice("OPENAI_INPUT_USD_PER_M"),
    output: getPrice("OPENAI_OUTPUT_USD_PER_M"),
  };
  const model = process.env.OPENAI_MODEL || "gpt-5.4-mini";
  const results = [],
    failures = [];
  for (const [index, c] of info.cases.entries()) {
    console.log(
      `Evaluating ${index + 1}/${info.cases.length}: MovieLens user ${c.userId}...`,
    );
    const usage = { input: 0, output: 0 };
    const captureFetch = async (url, options) => {
      const response = await fetch(url, options);
      try {
        const clone = await response.clone().json();
        usage.input += Number(clone?.usage?.input_tokens) || 0;
        usage.output += Number(clone?.usage?.output_tokens) || 0;
      } catch (_) {
        /* The regular service handles invalid API responses. */
      }
      return response;
    };
    const repo = {
      getHistory: async () => c.history,
      getCandidates: async () => c.candidates,
    };
    const start = performance.now();
    try {
      const result = await getRecommendations(c.userId, {
        repository: repo,
        fetchImpl: captureFetch,
        model,
        apiKey: process.env.OPENAI_API_KEY,
        includeReviews: false,
      });
      const latencyMs = performance.now() - start;
      const accuracy = metricsFor(result.recommendations, c.withheld);
      const estimatedCostUSD =
        rates.input === null || rates.output === null
          ? null
          : (usage.input * rates.input + usage.output * rates.output) / 1e6;
      results.push({
        userId: c.userId,
        knownRatings: c.history.length,
        labelledCandidates: c.withheld.length,
        relevantCandidates: accuracy.relevant,
        hits: accuracy.hits,
        precisionAt5: accuracy.precisionAt5,
        recallAt5: accuracy.recallAt5,
        latencyMs: Math.round(latencyMs),
        inputTokens: usage.input,
        outputTokens: usage.output,
        estimatedCostUSD,
      });
      console.log(
        `  P@5=${nice(accuracy.precisionAt5, 2)} R@5=${nice(accuracy.recallAt5, 2)} latency=${Math.round(latencyMs)}ms`,
      );
    } catch (error) {
      failures.push({ userId: c.userId, error: error.message });
      console.error(`  FAILED: ${error.message}`);
      break;
    }
  }
  if (!results.length)
    throw new Error(
      "No successful AI evaluations; review the error shown above.",
    );
  const summary = saveReports(results, failures, info, model, rates);
  console.log(
    `Saved ${results.length} test-user results to evaluation/results/evaluation-report.html`,
  );
  console.log(
    `Average Precision@5=${nice(summary.meanPrecisionAt5)} Recall@5=${nice(summary.meanRecallAt5)} latency=${nice(summary.meanLatencyMs, 0)}ms`,
  );
  if (failures.length) {
    process.exitCode = 1;
    console.error(
      "Results are PARTIAL due to an error. Fix the issue and rerun before presenting metrics.",
    );
  } else if (summary.labelledTestRecords < 50) {
    process.exitCode = 1;
    console.error("Only partial evaluation completed (<50 labelled records).");
  }
}

main()
  .catch((error) => {
    console.error("Evaluation failed:", error.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    try {
      await pool.end();
    } catch (_) {}
  });
