// Public, anonymous totals for the website's "How others compare" screen.
// Served at /.netlify/functions/stats
// Adds up the anonymous records saved by submission-created.js (Netlify Blobs). No names or contact details.

const { readEntries, aggregate } = require("../lib/shared.js");

let cache = { t: 0, data: null };

exports.handler = async (event) => {
  const headers = { "Content-Type": "application/json", "Cache-Control": "public, max-age=60" };
  try {
    if (!cache.data || Date.now() - cache.t > 60000) {
      cache = { t: Date.now(), data: aggregate(await readEntries(event)) };
    }
    return { statusCode: 200, headers, body: JSON.stringify(cache.data) };
  } catch (e) {
    console.error("stats failed", e.message);
    return { statusCode: 500, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ error: "unavailable" }) };
  }
};
