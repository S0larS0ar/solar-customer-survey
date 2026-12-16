// Runs automatically after every VERIFIED "solar-customer-survey" submission
// (Netlify only triggers it once spam and reCAPTCHA checks have passed).
//
// It:
//   1. emails the customer what their answers mean, with the guide PDF attached
//      (public/guide/solar-guide.pdf), your customer-portal stats and how others answered
//   2. (optional) emails you a notification, if TO_EMAIL is set
//   3. sends the contact and answers to GoHighLevel (netlify/lib/ghl.js), if GHL is set up
//   4. saves an ANONYMOUS copy of the answers (no name, email or phone) for the stats screen
//
// Uses Resend (https://resend.com). No extra npm packages needed (built-in fetch, Node 18+).
//
// Settings:
//   Netlify environment variables (secret): RESEND_API_KEY, GHL_TOKEN
//   netlify/lib/config.js (not secret):     FROM_EMAIL, CONTACT_PHONE, CONTACT_EMAIL, CONTACT_URL, TO_EMAIL, GHL_LOCATION_ID

const { sendToGHL } = require("../lib/ghl.js");
const { subscribeToMailchimp } = require("../lib/mailchimp.js");
const { QUESTIONS, readPublicFile, readPortalStats, readEntries, aggregate, store } = require("../lib/shared.js");

let config = {};
try { config = require("../lib/config.js"); } catch (e) { /* no config file */ }
let LOGO_B64 = "";
try { LOGO_B64 = require("../lib/logo-email.js"); } catch (e) { /* no embedded logo */ }
const LOGO_ATTACHMENT = { filename: "logo.jpg", content: LOGO_B64, content_type: "image/jpeg", content_id: "logo" };
const cfg = (k) => process.env[k] || config[k] || "";

// ---- The guide PDF ----
const GUIDE_FILE = "guide/solar-guide.pdf";            // inside /public
const GUIDE_NAME = "Industrias-Solar-Maintenance-Guide.pdf"; // file name the customer sees
const GUIDE_ATTACH = true;   // attach the PDF to the customer email
const GUIDE_BUTTON = true;   // show a "Download the guide" button in the email

const STATS_MIN = 10;        // same rule as the website: no survey comparison until this many responses
const FORM_NAME = "solar-customer-survey";
const TITLE = "Solar System Health Check";   // same name as the website
const SKIP_STATS_EMAIL_WORDS = ["@example.com"]; // test entries with these in the email aren't counted in the stats

const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const clean = (s) => String(s ?? "").replace(/[\r\n\t]+/g, " ").trim();
const validEmail = (e) => /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(String(e || "").trim());
const pct = (n, t) => (t ? Math.round((n / t) * 100) : 0);
const H = "font-family:Georgia,serif;color:#092638";

// The customer's answers, matched to the question list.
function pickedAnswers(d) {
  return QUESTIONS.map((q) => ({ q, o: q.options.find((o) => o.code === String(d[q.field] || "")) })).filter((x) => x.o);
}

function guideAttachment() {
  if (!GUIDE_ATTACH) return null;
  const buf = readPublicFile(GUIDE_FILE);
  if (!buf) { console.error("Guide PDF not found, sending without it:", GUIDE_FILE); return null; }
  return { filename: GUIDE_NAME, content: buf.toString("base64"), content_type: "application/pdf" };
}

function logoImg(siteUrl, height) {
  const width = Math.round(height * 1920 / 560);
  const style = `display:block;border:0;height:${height}px;width:${width}px`;
  if (LOGO_B64) return `<img src="cid:logo" alt="Industrias Services Group" width="${width}" height="${height}" style="${style}">`;
  if (siteUrl) return `<img src="${esc(siteUrl)}/logo.jpg" alt="Industrias Services Group" width="${width}" height="${height}" style="${style}">`;
  return `<span style="color:#fff;font-size:18px">Industrias Services Group</span>`;
}

function barHtml(label, value, display, mine) {
  const w = Math.max(1, Math.min(100, Math.round(Number(value) || 0)));
  return `<tr><td style="padding:6px 0 2px;font-size:13px;color:#000">${esc(label)}${mine ? ' <span style="background:#092638;color:#fff;font-size:10px;padding:1px 6px;border-radius:9px">You</span>' : ""} <span style="color:#5a676f">${esc(display)}</span></td></tr>` +
    `<tr><td style="padding-bottom:6px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td width="${w}%" style="background:${mine ? "#ff7c0d" : "#006bad"};height:9px;font-size:1px;line-height:9px;border-radius:5px">&nbsp;</td><td style="background:#eef5fa;height:9px;font-size:1px;line-height:9px">&nbsp;</td></tr></table></td></tr>`;
}

// Stats from the customer portal spreadsheet (public/portal-stats.json)
function portalSection(p) {
  if (!p || (!(p.headlines || []).length && !(p.charts || []).length)) return "";
  const heads = p.headlines || [];
  const rows = [];
  for (let i = 0; i < heads.length; i += 2) {
    rows.push(`<tr>${heads.slice(i, i + 2).map((h) =>
      `<td width="50%" valign="top" style="padding:6px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eef5fa;border-radius:10px"><tr><td style="padding:12px;text-align:center">
        <div style="${H};font-size:28px;color:#ff7c0d;line-height:1.1">${esc(h.value)}</div>
        <div style="font-size:13px;line-height:1.35;color:#000;margin-top:4px">${esc(h.label)}</div>
        ${h.note ? `<div style="font-size:11px;color:#5a676f;margin-top:4px">${esc(h.note)}</div>` : ""}
      </td></tr></table></td>`).join("")}${heads.slice(i, i + 2).length === 1 ? '<td width="50%"></td>' : ""}</tr>`);
  }
  const charts = (p.charts || []).map((c) =>
    `<div style="font-size:14px;color:#092638;margin:14px 0 2px"><strong>${esc(c.title)}</strong></div>${c.sub ? `<div style="font-size:12px;color:#5a676f">${esc(c.sub)}</div>` : ""}` +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${(c.bars || []).map((b) => barHtml(b.label, b.value, b.display != null ? b.display : Math.round(b.value) + "%", false)).join("")}</table>`
  ).join("");
  const foot = [p.source ? `Source: ${p.source}.` : "", p.updated ? `Updated ${p.updated}.` : ""].join(" ").trim();
  return `<tr><td style="padding:8px 24px 4px"><div style="${H};font-size:20px;margin:14px 0 4px">${esc(p.title || "What we see across our customers’ systems")}</div>
    ${p.intro ? `<div style="font-size:13px;color:#5a676f;margin-bottom:6px">${esc(p.intro)}</div>` : ""}
    ${rows.length ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" >${rows.join("")}</table>` : ""}
    ${charts}${foot ? `<div style="font-size:11px;color:#5a676f;margin-top:8px">${esc(foot)}</div>` : ""}</td></tr>`;
}

// How other people answered this survey
function surveySection(s, picked) {
  if (!s || s.total < STATS_MIN) return "";
  const rows = picked.map(({ q, o }) => {
    const qs = (s.questions || {})[q.id];
    if (!qs || !qs.of) return "";
    return `<tr><td style="padding:10px 0 2px;font-size:13px;color:#5a676f">${esc(q.short)}</td></tr>` +
      q.options.map((opt) => barHtml(opt.t, pct(qs.counts[opt.code] || 0, qs.of), pct(qs.counts[opt.code] || 0, qs.of) + "%", opt.code === o.code)).join("");
  }).join("");
  return `<tr><td style="padding:8px 24px 4px"><div style="${H};font-size:20px;margin:14px 0 4px">How other people answered</div>
    <div style="font-size:13px;color:#5a676f;margin-bottom:4px">Anonymous totals from ${esc(s.total)} people who have taken the check.${s.at_least_one_gap != null ? ` ${pct(s.at_least_one_gap, s.total)}% weren’t sure about at least one area.` : ""}</div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0">${rows}</table></td></tr>`;
}

function customerEmail(d, siteUrl, stats, portal) {
  const picked = pickedAnswers(d);
  const survey = surveySection(stats, picked);   // empty until STATS_MIN people have taken the check
  const name = clean(d.first_name) || "there";
  const phone = cfg("CONTACT_PHONE");
  const email = cfg("CONTACT_EMAIL") || cfg("TO_EMAIL");
  const web = cfg("CONTACT_URL") || siteUrl;
  const gUrl = GUIDE_BUTTON && siteUrl ? `${siteUrl}/${GUIDE_FILE}` : "";

  const contactLines = [
    phone && `Call us on <a href="tel:${esc(phone.replace(/[^0-9+]/g, ""))}" style="color:#006bad;font-weight:700">${esc(phone)}</a>`,
    email && `Email <a href="mailto:${esc(email)}" style="color:#006bad;font-weight:700">${esc(email)}</a>`,
  ].filter(Boolean).join("<br>");

  const guideHtml = GUIDE_ATTACH || gUrl ? `<tr><td style="padding:16px 24px 6px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #d3dde4;border-left:5px solid #ff7c0d;border-radius:8px"><tr><td style="padding:14px 16px">
<div style="${H};font-size:18px;margin-bottom:4px">Your guide to looking after your system</div>
<div style="font-size:14px;line-height:1.5;color:#000">${GUIDE_ATTACH ? "We’ve attached our guide (PDF): why maintenance matters, what the industry data shows, and simple steps to protect your system." : "Our guide: why maintenance matters, what the industry data shows, and simple steps to protect your system."}</div>
${gUrl ? `<div style="margin-top:12px"><a href="${esc(gUrl)}" style="display:inline-block;background:#006bad;color:#fff;font-weight:700;text-decoration:none;padding:10px 18px;border-radius:9px;font-size:14px">Download the guide</a></div>` : ""}
</td></tr></table></td></tr>` : "";

  const answerCards = picked.map(({ q, o }) =>
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-bottom:8px;border:1px solid #d3dde4;border-left:5px solid ${o.good ? "#1f9d55" : "#ff7c0d"};border-radius:8px"><tr><td style="padding:10px 12px">
      <div style="font-size:11px;font-weight:700;color:#006bad;letter-spacing:.05em;text-transform:uppercase">${esc(q.cat)}</div>
      <div style="font-size:14px;color:#092638;margin:2px 0 4px"><strong>${esc(q.text)}</strong></div>
      <div style="font-size:13px;color:#5a676f;margin-bottom:4px">You said: <strong style="color:#000">${esc(o.t)}</strong>${o.good ? ' <span style="color:#1f9d55">&#10003;</span>' : ""}</div>
      <div style="font-size:14px;line-height:1.5;color:#000">${esc(o.tip)}</div>
    </td></tr></table>`).join("");

  const html = `<!doctype html><html><body style="margin:0;background:#f3f7fa;font-family:Helvetica,Arial,sans-serif;color:#5a676f">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:20px 10px">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#fff;border-radius:12px;overflow:hidden">
<tr><td style="background:#d36601;padding:16px 24px">${logoImg(siteUrl, 46)}</td></tr>
<tr><td style="padding:24px 24px 4px"><div style="${H};font-size:24px;margin-bottom:8px">Hi ${esc(name)}, here’s your ${TITLE}</div>
<div style="font-size:15px;line-height:1.55;color:#000">Thanks for taking the check. Below is what your answers mean${survey ? ", what we see across our customers’ systems, and how other people answered" : " and what we see across our customers’ systems"}.</div></td></tr>
${guideHtml}
<tr><td style="padding:4px 24px"><div style="${H};font-size:20px;margin:14px 0 8px">What your answers mean</div>${answerCards}</td></tr>
${portalSection(portal)}
${survey}
<tr><td style="padding:18px 24px 8px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eef5fa;border-radius:12px"><tr><td style="padding:18px 20px">
<div style="${H};font-size:20px;margin-bottom:6px">Questions about your system?</div>
<div style="font-size:14px;line-height:1.6;color:#000">If you’d like a hand understanding your answers, or want a professional to check your system, please get in touch.${contactLines ? `<br><br>${contactLines}` : ""}</div>
${web ? `<div style="margin-top:14px"><a href="${esc(web)}" style="display:inline-block;background:#ff7c0d;color:#092638;font-weight:700;text-decoration:none;padding:11px 20px;border-radius:9px;font-size:14px">Visit our website</a></div>` : ""}
</td></tr></table></td></tr>
<tr><td style="padding:12px 24px 24px;font-size:12px;line-height:1.5;color:#5a676f">This check is a general guide based on your answers. It is not an inspection and does not replace a licensed electrician or an accredited solar installer. Never open, touch or repair solar or battery equipment yourself.<br><br>You’re receiving this because you took the ${TITLE} and asked for a copy. &copy; Industrias Services Group</td></tr>
</table></td></tr></table></body></html>`;

  const text = [
    `Hi ${name}, here's your ${TITLE}.`,
    GUIDE_ATTACH ? "Our guide is attached as a PDF." + (gUrl ? ` You can also download it here: ${gUrl}` : "") : gUrl ? `Download our guide: ${gUrl}` : "",
    "",
    "What your answers mean:",
    ...picked.map(({ q, o }) => `- ${q.text}\n  You said: ${o.t}\n  ${o.tip}`),
    "",
    "Questions about your system? " + [phone && `Call ${phone}`, email && `email ${email}`, web].filter(Boolean).join(" | "),
    "",
    "This is a general guide, not an inspection.",
  ].join("\n");
  return { html, text };
}

function ownerEmail(d, siteUrl) {
  const picked = pickedAnswers(d);
  const gaps = picked.filter((x) => x.o.flag).length;
  const rows = picked.map(({ q, o }) =>
    `<tr><td style="padding:8px 12px;border-bottom:1px solid #e3eaef;color:#5a676f;width:42%">${esc(q.short)}</td><td style="padding:8px 12px;border-bottom:1px solid #e3eaef;color:#000;font-weight:${o.flag ? "700" : "400"}">${esc(o.t)}</td></tr>`).join("");
  return `<!doctype html><html><body style="margin:0;background:#f3f7fa;font-family:Helvetica,Arial,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:20px 10px">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#fff;border-radius:12px;overflow:hidden">
<tr><td style="background:#d36601;padding:16px 20px">${logoImg(siteUrl, 44)}</td></tr>
<tr><td style="padding:22px 20px 6px"><div style="font-size:13px;color:#5a676f">New ${TITLE} response</div>
<div style="font-size:22px;color:#092638;margin-top:6px">${esc(clean(d.first_name))} <span style="font-size:15px;color:#5a676f">· not sure about ${gaps} of ${picked.length} areas</span></div></td></tr>
<tr><td style="padding:10px 20px"><div style="font-size:15px;line-height:1.7;color:#000">Mobile: <a href="tel:${esc((d.mobile || "").replace(/[^0-9+]/g, ""))}" style="color:#006bad">${esc(d.mobile)}</a><br>Email: <a href="mailto:${esc(d.email)}" style="color:#006bad">${esc(d.email)}</a><br>Suburb: ${esc(d.suburb)}<br>Agreed to be contacted: ${esc(d.consent || "No")}<br>Newsletter: ${esc(d.newsletter_consent || "No")}</div></td></tr>
<tr><td style="padding:0 8px 20px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:14px">${rows}</table></td></tr>
</table></td></tr></table></body></html>`;
}

// Saves an anonymous record of the answers in Netlify Blobs (built in, no setup or secret needed).
async function recordForStats(event, payload, d) {
  try {
    const email = String(d.email || "").toLowerCase();
    if (SKIP_STATS_EMAIL_WORDS.some((w) => email.includes(w))) return;
    const a = {};
    pickedAnswers(d).forEach(({ q, o }) => (a[q.id] = o.code));
    if (!Object.keys(a).length) return;
    const entry = { t: payload.created_at || new Date().toISOString(), v: d.form_version || "", a };
    await store(event).setJSON("r/" + (payload.id || Date.now() + "-" + Math.random().toString(36).slice(2)), entry);
    console.log("Stats entry saved");
  } catch (e) {
    console.error("Could not save stats entry", e.message);
  }
}

async function surveyStats(event) {
  try { return aggregate(await readEntries(event)); }
  catch (e) { console.warn("Could not read survey stats", e.message); return null; }
}

async function send(label, body) {
  if (!process.env.RESEND_API_KEY || !cfg("FROM_EMAIL")) { console.error(`Email skipped (${label}): RESEND_API_KEY or FROM_EMAIL is missing`); return; }
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: cfg("FROM_EMAIL"), ...body }),
    });
    if (!res.ok) console.error(`Resend error (${label})`, res.status, await res.text());
    else console.log(`Email sent (${label})`);
  } catch (e) {
    console.error(`Email failed (${label})`, e.message);
  }
}

exports.handler = async (event) => {
  const { payload } = JSON.parse(event.body);
  if (payload.form_name !== FORM_NAME) return { statusCode: 200, body: "Not our form" };

  const d = payload.data || {};
  const siteUrl = String(payload.site_url || process.env.URL || "").replace(/\/$/, "");
  const replyTo = cfg("CONTACT_EMAIL") || cfg("TO_EMAIL");
  const logo = LOGO_B64 ? [LOGO_ATTACHMENT] : [];
  const jobs = [];

  if (validEmail(d.email)) {
    const stats = await surveyStats(event);
    const { html, text } = customerEmail(d, siteUrl, stats, readPortalStats());
    const attachments = [...logo, guideAttachment()].filter(Boolean);
    jobs.push(send("customer", {
      to: [String(d.email).trim()],
      ...(replyTo ? { reply_to: replyTo } : {}),
      subject: `Your ${TITLE} and free solar guide`,
      html, text,
      ...(attachments.length ? { attachments } : {}),
    }));
  }

  if (cfg("TO_EMAIL")) {
    jobs.push(send("owner", {
      to: [cfg("TO_EMAIL")],
      reply_to: String(d.email || "").trim() || undefined,
      subject: `New ${TITLE}: ${clean(d.first_name)}, ${clean(d.suburb)}`,
      html: ownerEmail(d, siteUrl),
      ...(logo.length ? { attachments: logo } : {}),
    }));
  }

  jobs.push(sendToGHL(d, cfg));
  jobs.push(subscribeToMailchimp(d, cfg));
  jobs.push(recordForStats(event, payload, d));
  await Promise.all(jobs);
  return { statusCode: 200, body: "Done" };
};
