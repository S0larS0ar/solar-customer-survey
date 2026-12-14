// Records newsletter unsubscribes on the customer's GHL contact.
//
// Mailchimp calls this address (Audience > Settings > Webhooks) whenever someone unsubscribes
// from the newsletter audience:  https://<your site>/.netlify/functions/mailchimp-webhook
//
// For each unsubscribe it:
//   1. checks with Mailchimp that the person really is unsubscribed (so a fake request can't change anything),
//   2. finds the matching contact in GHL by email address (it never creates new contacts),
//   3. adds the tag "newsletter-unsubscribed" and fills in "Newsletter Unsubscribed Date" (Sydney time).
// It does NOT touch "Newsletter Consent" (that stays as a record of what they originally agreed to),
// and it does NOT stop GHL emails: those have their own unsubscribe link.
//
// Uses the settings the survey already has: MAILCHIMP_API_KEY, MAILCHIMP_AUDIENCE_ID, GHL_TOKEN (Netlify)
// and GHL_LOCATION_ID (netlify/lib/config.js or Netlify).

const crypto = require("crypto");

let config = {};
try { config = require("../lib/config.js"); } catch (e) { /* no config file */ }
const cfg = (k) => process.env[k] || config[k] || "";

const GHL_API = "https://services.leadconnectorhq.com";
const GHL_VERSION = "2021-07-28";
const TAG = "newsletter-unsubscribed";
const DATE_FIELD = "Newsletter Unsubscribed Date"; // GHL custom field (Single line), found by name

const ok = (msg) => ({ statusCode: 200, body: msg });
const norm = (s) => String(s ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

async function ghl(token, method, path, body) {
  const res = await fetch(GHL_API + path, {
    method,
    headers: { Authorization: `Bearer ${token}`, Version: GHL_VERSION, "Content-Type": "application/json", Accept: "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`GHL ${method} ${path.split("?")[0]} -> ${res.status}: ${text.slice(0, 300)}`);
  try { return JSON.parse(text); } catch (e) { return {}; }
}

// Asks Mailchimp for the person's current status in the newsletter audience.
async function mailchimpStatus(key, audience, email) {
  const server = key.split("-").pop();
  const hash = crypto.createHash("md5").update(email).digest("hex");
  const res = await fetch(`https://${server}.api.mailchimp.com/3.0/lists/${audience}/members/${hash}`, {
    headers: { Authorization: "Basic " + Buffer.from("webhook:" + key).toString("base64") },
  });
  if (!res.ok) return null;
  const j = await res.json();
  return j.status || null;
}

// Same format as GHL's own date stamps, e.g. "15/12/2026 09:58 AM" (Sydney time).
function sydneyNow() {
  const p = {};
  new Intl.DateTimeFormat("en-AU", {
    timeZone: "Australia/Sydney", day: "2-digit", month: "2-digit", year: "numeric",
    hour: "2-digit", minute: "2-digit", hour12: true,
  }).formatToParts(new Date()).forEach((x) => { p[x.type] = x.value; });
  return `${p.day}/${p.month}/${p.year} ${p.hour}:${p.minute} ${String(p.dayPeriod || "").toUpperCase()}`;
}

exports.handler = async (event) => {
  // Mailchimp checks the address with a GET request when the webhook is created.
  if (event.httpMethod !== "POST") return ok("Mailchimp webhook ready");

  const raw = event.isBase64Encoded ? Buffer.from(event.body || "", "base64").toString("utf8") : (event.body || "");
  const p = new URLSearchParams(raw);
  const type = p.get("type");
  const email = String(p.get("data[email]") || "").trim().toLowerCase();
  const listId = p.get("data[list_id]");

  if (type !== "unsubscribe") return ok("Ignored: " + (type || "no type"));
  if (!email) return ok("Ignored: no email");

  const mcKey = cfg("MAILCHIMP_API_KEY");
  const audience = cfg("MAILCHIMP_AUDIENCE_ID");
  const token = process.env.GHL_TOKEN;
  const locationId = cfg("GHL_LOCATION_ID");
  if (!mcKey || !audience || !token || !locationId) { console.error("Mailchimp webhook: settings missing"); return ok("Not set up"); }
  if (listId && listId !== audience) return ok("Ignored: other audience");

  try {
    const status = await mailchimpStatus(mcKey, audience, email);
    if (status !== "unsubscribed") { console.warn(`Mailchimp webhook: ${email} is "${status}" in Mailchimp, not unsubscribed. Nothing changed.`); return ok("Not unsubscribed"); }

    const found = await ghl(token, "GET", `/contacts/search/duplicate?locationId=${encodeURIComponent(locationId)}&email=${encodeURIComponent(email)}`);
    const contact = found && found.contact;
    if (!contact || !contact.id) { console.log(`Mailchimp webhook: ${email} isn't in GHL. Nothing changed.`); return ok("No GHL contact"); }

    const fields = (await ghl(token, "GET", `/locations/${encodeURIComponent(locationId)}/customFields?model=contact`)).customFields || [];
    const dateField = fields.find((f) => norm(f.name) === norm(DATE_FIELD));
    if (dateField) {
      await ghl(token, "POST", "/contacts/upsert", { locationId, email, customFields: [{ id: dateField.id, fieldValue: sydneyNow() }] });
    } else {
      console.warn(`Mailchimp webhook: no GHL custom field called "${DATE_FIELD}". Only the tag was added.`);
    }
    // Tags are added separately so the contact's existing tags are kept.
    await ghl(token, "POST", `/contacts/${contact.id}/tags`, { tags: [TAG] });

    console.log(`Mailchimp webhook: recorded newsletter unsubscribe on GHL contact ${contact.id}`);
    return ok("Recorded");
  } catch (e) {
    console.error("Mailchimp webhook failed", e.message);
    return ok("Error logged"); // 200 so Mailchimp doesn't disable the webhook; the error is in the function log
  }
};
