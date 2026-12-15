// Shared helpers for the functions (not a function itself, because it sits outside netlify/functions).

const fs = require("fs");
const path = require("path");
const { QUESTIONS, FORM_VERSION } = require("../../public/questions.js");

// Netlify Blobs store for the anonymous records behind "How other people answered".
// To start the stats again from zero (e.g. at launch), give it a new name. Older entries stay in the old
// store (Netlify > Blobs), unused. "responses" held the testing entries up to 15 Dec 2026.
const STORE = "responses-v2";

// Find a file from /public that netlify.toml bundles with the functions (included_files).
function readPublicFile(rel) {
  const places = [
    path.join(__dirname, "..", "..", "public", rel),
    path.join(process.cwd(), "public", rel),
    process.env.LAMBDA_TASK_ROOT ? path.join(process.env.LAMBDA_TASK_ROOT, "public", rel) : "",
  ].filter(Boolean);
  for (const p of places) {
    try { return fs.readFileSync(p); } catch (e) { /* try the next place */ }
  }
  return null;
}

function readPortalStats() {
  try {
    const buf = readPublicFile("portal-stats.json");
    return buf ? JSON.parse(buf.toString("utf8")) : null;
  } catch (e) {
    console.warn("portal-stats.json could not be read", e.message);
    return null;
  }
}

function store(event) {
  const { connectLambda, getStore } = require("@netlify/blobs");
  connectLambda(event);
  return getStore(STORE);
}

async function readEntries(event) {
  const s = store(event);
  const keys = [];
  for await (const page of s.list({ paginate: true, prefix: "r/" })) page.blobs.forEach((b) => keys.push(b.key));
  const out = [];
  for (let i = 0; i < keys.length; i += 20) {
    const batch = await Promise.all(keys.slice(i, i + 20).map((k) => s.get(k, { type: "json" }).catch(() => null)));
    batch.forEach((e) => e && out.push(e));
  }
  return out;
}

// Adds up the anonymous records: for each question, how many people picked each answer.
function aggregate(entries) {
  const stats = { generated: new Date().toISOString().slice(0, 10), total: 0, at_least_one_gap: 0, questions: {} };
  QUESTIONS.forEach((q) => {
    const counts = {};
    q.options.forEach((o) => (counts[o.code] = 0));
    stats.questions[q.id] = { of: 0, counts };
  });
  entries.forEach((e) => {
    const a = e.a || {};
    stats.total++;
    let gap = false;
    QUESTIONS.forEach((q) => {
      const code = a[q.id];
      const qs = stats.questions[q.id];
      if (!code || qs.counts[code] === undefined) return;
      qs.of++;
      qs.counts[code]++;
      const opt = q.options.find((o) => o.code === code);
      if (opt && opt.flag) gap = true;
    });
    if (gap) stats.at_least_one_gap++;
  });
  return stats;
}

module.exports = { QUESTIONS, FORM_VERSION, STORE, readPublicFile, readPortalStats, store, readEntries, aggregate };
