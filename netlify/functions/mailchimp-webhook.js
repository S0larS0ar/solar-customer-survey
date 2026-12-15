// Records newsletter email events on the customer's GHL contact: unsubscribes, spam complaints and bounces.
//
// Mailchimp calls this address (Audience > Settings > Webhooks) for the newsletter audience:
//   https://<your site>/.netlify/functions/mailchimp-webhook
// Tick "Subscribes", "Unsubscribes" and "Cleaned email address" there.
//
// What Mailchimp sends, and what gets recorded:
//   unsubscribe                 -> tag "newsletter-unsubscribed"   + "Newsletter Unsubscribed Date"
//   unsubscribe, reason "abuse" -> tag "newsletter-spam-complaint" + "Newsletter Spam Complaint Date" (they marked it as spam)
//   cleaned (address bounced)   -> tag "newsletter-bounced"        + "Newsletter Bounced Date"
//   cleaned, reason "abuse"     -> recorded as a spam complaint, as above
//   subscribe                   -> removes the "newsletter-unsubscribed" tag (they re-confirmed their subscription)
//
// For each event it:
//   1. checks with Mailchimp that the person's status really has changed (so a fake request can't change anything),
//   2. finds the matching contact in GHL by email address (it never creates new contacts),
//   3. adds the tag and fills in the date field (Sydney time, same format as GHL's own date stamps).
// It does NOT touch "Newsletter Consent" (that stays as a record of what they originally agreed to),
// and it does NOT stop GHL emails: those have their own unsubscribe link and their own records.
//
// Uses the settings the survey already has: MAILCHIMP_API_KEY, MAILCHIMP_AUDIENCE_ID, GHL_TOKEN (Netlify)
// and GHL_LOCATION_ID (netlify/lib/config.js or Netlify).

const crypto = require("crypto");

let config = {};
try { config = require("../lib/config.js"); } catch (e) { /* no config file */ }
const cfg = (k) => process.env[k] || config[k] || "";

const GHL_API = "https://services.leadconnectorhq.com";
const GHL_VERSION = "2021-07-28";
// Tag and GHL custom field (Single line, found by name) for each kind of event.
const EVENTS = {
  unsubscribe: { tag: "newsletter-unsubscribed", field: "Newsletter Unsubscribed Date" },
  spam: { tag: "newsletter-spam-complaint", field: "Newsletter Spam Complaint Date" },
  bounce: { tag: "newsletter-bounced", field: "Newsletter Bounced Date" },
  resubscribe: { removeTags: ["newsletter-unsubscribed"] },
};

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
  const reason = String(p.get("data[reason]") || "").toLowerCase();

  // Which kind of event is this, and what should Mailchimp now say the person's status is?
  let kind = null;
  let expectedStatus = null;
  if (type === "unsubscribe") { kind = reason === "abuse" ? "spam" : "unsubscribe"; expectedStatus = "unsubscribed"; }
  else if (type === "cleaned") { kind = reason === "abuse" ? "spam" : "bounce"; expectedStatus = "cleaned"; }
  else if (type === "subscribe") { kind = "resubscribe"; expectedStatus = "subscribed"; }
  if (!kind) return ok("Ignored: " + (type || "no type"));
  if (!email) return ok("Ignored: no email");
  const ev = EVENTS[kind];

  const mcKey = cfg("MAILCHIMP_API_KEY");
  const audience = cfg("MAILCHIMP_AUDIENCE_ID");
  const token = process.env.GHL_TOKEN;
  const locationId = cfg("GHL_LOCATION_ID");
  if (!mcKey || !audience || !token || !locationId) { console.error("Mailchimp webhook: settings missing"); return ok("Not set up"); }
  if (listId && listId !== audience) return ok("Ignored: another audience");

  try {
    // Only act if Mailchimp agrees the status has changed.
    const status = await mailchimpStatus(mcKey, audience, email);
    if (status !== expectedStatus) {
      console.warn(`Mailchimp webhook: ${kind} for ${email} but Mailchimp status is "${status}". Nothing changed.`);
      return ok("Not " + expectedStatus);
    }

    const found = await ghl(token, "GET", `/contacts/search/duplicate?locationId=${encodeURIComponent(locationId)}&email=${encodeURIComponent(email)}`);
    const contact = found && found.contact;
    if (!contact || !contact.id) { console.log(`Mailchimp webhook: ${email} isn't in GHL. Nothing changed.`); return ok("No GHL contact"); }

    // They re-confirmed the newsletter: take off the old unsubscribed tag (the date field stays as history).
    if (ev.removeTags) {
      await ghl(token, "DELETE", `/contacts/${contact.id}/tags`, { tags: ev.removeTags });
      console.log(`Mailchimp webhook: ${email} resubscribed, removed ${ev.removeTags.join(", ")}`);
      return ok("Resubscribed");
    }

    const fields = (await ghl(token, "GET", `/locations/${encodeURIComponent(locationId)}/customFields?model=contact`)).customFields || [];
    const dateField = fields.find((f) => norm(f.name) === norm(ev.field));
    if (dateField) {
      await ghl(token, "POST", "/contacts/upsert", { locationId, email, customFields: [{ id: dateField.id, fieldValue: sydneyNow() }] });
    } else {
      console.warn(`Mailchimp webhook: no GHL custom field called "${ev.field}". Only the tag was added.`);
    }
    // Tags are added separately so the contact's existing tags are kept.
    await ghl(token, "POST", `/contacts/${contact.id}/tags`, { tags: [ev.tag] });

    console.log(`Mailchimp webhook: recorded newsletter ${kind} for ${email}.`);
    return ok("Recorded");
  } catch (e) {
    // Always answer 200 so Mailchimp doesn't switch the webhook off; the error is in the function log.
    console.error("Mailchimp webhook error:", e.message);
    return ok("Error logged");
  }
};
