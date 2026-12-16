// Sends each survey response to GoHighLevel (GHL) as a contact, using the GHL API (v2).
// Called by netlify/functions/submission-created.js after Netlify's spam and reCAPTCHA checks.
//
// Needs:
//   GHL_TOKEN        Netlify environment variable (secret): a Private Integration token from your GHL sub-account
//                    with the scopes "View/Edit Contacts" (contacts.readonly + contacts.write)
//                    and "View Custom Fields" (locations/customFields.readonly)
//   GHL_LOCATION_ID  in netlify/lib/config.js: your sub-account's Location ID
//
// It creates the contact, or updates the existing one with the same email/phone,
// fills in the survey custom fields, and adds the tag below (without removing other tags).

const { QUESTIONS } = require("./shared.js");

const API = "https://services.leadconnectorhq.com";
const VERSION = "2021-07-28";
const TAG = "solar-customer-survey";
const SOURCE = "Solar Customer Survey";

// The custom fields to create in GHL (Settings > Custom Fields, Contact fields).
// Name each field EXACTLY as below. The code finds them by name, so you don't need their IDs.
const FIELD_NAMES = {
  survey_q01_safety_confidence: "Survey Q1 Safety confidence",   // Dropdown (single)
  survey_q02_last_inspection:   "Survey Q2 Last inspection",     // Dropdown (single)
  survey_q03_generation_known:  "Survey Q3 Knows generation",    // Dropdown (single)
  survey_q04_issue_detection:   "Survey Q4 Issue detection",     // Dropdown (single)
  survey_q05_defects_addressed: "Survey Q5 Defects checked",     // Dropdown (single)
  survey_answers:               "Survey Answers",                // Multi-line text
  survey_form_version:          "Survey Form Version",           // Single-line text
  newsletter_consent:           "Newsletter Consent",            // Dropdown (single): Yes / No
  newsletter_consent_date:      "Newsletter Consent Date",       // Single-line text
  newsletter_consent_wording:   "Newsletter Consent Wording",    // Multi-line or single-line text
};

// The newsletter tick box wording, exactly as shown on the survey (kept on the contact as the consent record).
const NEWSLETTER_WORDING = "I agree to receive The Maintenance First newsletter from Industrias, including industry insights, regulatory updates and solar maintenance news. I can unsubscribe at any time.";

// Same format as GHL's own date stamps, e.g. "15/12/2026 09:58 AM" (Sydney time).
function sydneyNow() {
  const p = {};
  new Intl.DateTimeFormat("en-AU", { timeZone: "Australia/Sydney", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: true })
    .formatToParts(new Date()).forEach((x) => { p[x.type] = x.value; });
  return `${p.day}/${p.month}/${p.year} ${p.hour}:${p.minute} ${String(p.dayPeriod || "").toUpperCase()}`;
}

const norm = (s) => String(s ?? "").toLowerCase().replace(/[’‘`]/g, "'").replace(/[^a-z0-9']+/g, " ").trim();
const plain = (s) => String(s ?? "").replace(/[’‘]/g, "'");

// Australian mobile/phone to +61 format, which GHL prefers.
function auPhone(p) {
  const d = String(p || "").replace(/[^0-9+]/g, "");
  if (/^\+/.test(d)) return d;
  if (/^61\d{9}$/.test(d)) return "+" + d;
  if (/^0\d{9}$/.test(d)) return "+61" + d.slice(1);
  return d;
}

async function call(token, method, path, body) {
  const res = await fetch(API + path, {
    method,
    headers: { Authorization: `Bearer ${token}`, Version: VERSION, "Content-Type": "application/json", Accept: "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch (e) { /* not JSON */ }
  if (!res.ok) throw new Error(`GHL ${method} ${path.split("?")[0]} -> ${res.status}: ${text.slice(0, 300)}`);
  return json || {};
}

let fieldCache = null;
async function customFields(token, locationId) {
  if (fieldCache) return fieldCache;
  const r = await call(token, "GET", `/locations/${encodeURIComponent(locationId)}/customFields?model=contact`);
  fieldCache = r.customFields || [];
  return fieldCache;
}

// Finds the GHL field for one of ours: by name (as above), or by field key.
function findField(fields, ours) {
  const want = norm(FIELD_NAMES[ours]);
  return fields.find((f) => norm(f.name) === want) ||
    fields.find((f) => String(f.fieldKey || "").replace(/^contact\./, "") === ours) ||
    fields.find((f) => norm(f.name) === norm(ours));
}

// For dropdowns, use the option exactly as it's written in GHL (ignoring capitals and curly apostrophes).
function optionValue(field, text) {
  const opts = field && (field.picklistOptions || field.options || []);
  if (!opts || !opts.length) return plain(text);
  const hit = opts.map((o) => (typeof o === "string" ? o : o.value || o.label || o.name)).find((o) => norm(o) === norm(text));
  if (!hit) console.warn(`GHL: "${text}" isn't an option in "${field.name}". Add it to the dropdown.`);
  return hit || plain(text);
}

// The contact ID from the email link, if it's a real contact in this sub-account. Otherwise "".
async function linkedContact(token, locationId, cid) {
  cid = String(cid || "").trim();
  if (!/^[A-Za-z0-9]{10,40}$/.test(cid)) return "";
  try {
    const r = await call(token, "GET", `/contacts/${cid}`);
    const c = r.contact || {};
    return c.id && c.locationId === locationId ? c.id : "";
  } catch (e) {
    console.warn("GHL: contact from the email link not found, matching by email instead.", e.message);
    return "";
  }
}

async function sendToGHL(d, cfg) {
  const token = process.env.GHL_TOKEN;
  const locationId = cfg("GHL_LOCATION_ID");
  if (!token || !locationId) { console.log("GHL skipped: GHL_TOKEN or GHL_LOCATION_ID not set"); return; }

  try {
    let fields = [];
    try { fields = await customFields(token, locationId); }
    catch (e) { console.error("GHL: couldn't read the custom fields (check the token has View Custom Fields).", e.message); }

    const values = {};
    QUESTIONS.forEach((q) => {
      const o = q.options.find((x) => x.code === String(d[q.field] || ""));
      if (o) values[q.field] = o.t;
    });
    values.survey_answers = d.answers || "";
    values.survey_form_version = d.form_version || "";
    // Newsletter tick box. Ticked: Yes, with the date and wording as the consent record.
    // Not ticked: "No" is added further down, but only if the contact has no answer yet, so a later
    // survey left unticked doesn't overwrite an earlier "Yes" (they'd still be subscribed in Mailchimp).
    if (d.newsletter_consent === "Yes") {
      values.newsletter_consent = "Yes";
      values.newsletter_consent_date = sydneyNow();
      values.newsletter_consent_wording = NEWSLETTER_WORDING;
    }

    const custom = [];
    Object.keys(FIELD_NAMES).forEach((ours) => {
      if (values[ours] === undefined || values[ours] === "") return;
      const f = findField(fields, ours);
      if (f) custom.push({ id: f.id, fieldValue: optionValue(f, values[ours]) });
      else if (fields.length) console.warn(`GHL: no custom field called "${FIELD_NAMES[ours]}". Create it, or that answer won't be saved.`);
      else custom.push({ key: ours, fieldValue: plain(values[ours]) }); // couldn't read fields: try by key
    });

    const body = {
      locationId,
      firstName: String(d.first_name || "").trim(),
      email: String(d.email || "").trim(),
      phone: auPhone(d.mobile),
      city: String(d.suburb || "").trim(),
      country: "AU",
      source: SOURCE,
      customFields: custom,
    };
    // Came from an outreach email (?cid=): update that exact contact, even if they typed another
    // email. Their name and email in GHL are kept; phone, suburb and answers are added.
    let id = await linkedContact(token, locationId, d.ghl_contact_id);
    if (id) {
      const { locationId: _l, firstName, email, source, ...update } = body;
      if (!update.phone) delete update.phone;
      try { await call(token, "PUT", `/contacts/${id}`, update); }
      catch (e) {   // e.g. the phone is already on another contact: save the rest without it
        console.warn("GHL: update failed, retrying without the phone.", e.message);
        delete update.phone;
        await call(token, "PUT", `/contacts/${id}`, update);
      }
      console.log(`GHL contact updated (from email link): ${id}`);
    } else {
      const r = await call(token, "POST", "/contacts/upsert", body);
      id = r.contact && r.contact.id;
      console.log(`GHL contact ${r.new ? "created" : "updated"}: ${id}`);
    }

    // Add the tag separately, because tags sent with the contact would replace its existing tags.
    if (id && TAG) await call(token, "POST", `/contacts/${id}/tags`, { tags: [TAG] });

    // Newsletter not ticked: record "No" only if the contact doesn't already have an answer.
    if (id && d.newsletter_consent !== "Yes") {
      try {
        const f = findField(fields, "newsletter_consent");
        if (f) {
          const c = (await call(token, "GET", `/contacts/${id}`)).contact || {};
          const had = (c.customFields || []).find((x) => x.id === f.id);
          const cur = had ? (had.value ?? had.fieldValue ?? had.field_value) : "";
          if (cur === undefined || cur === null || String(cur).trim() === "") {
            await call(token, "PUT", `/contacts/${id}`, { customFields: [{ id: f.id, fieldValue: optionValue(f, "No") }] });
          }
        }
      } catch (e) { console.warn("GHL: couldn't record Newsletter Consent = No.", e.message); }
    }
  } catch (e) {
    console.error("GHL send failed", e.message);
  }
}

module.exports = { sendToGHL, FIELD_NAMES, auPhone };
