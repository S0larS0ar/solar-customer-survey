// Adds survey respondents who ticked the newsletter box to the Industrias newsletter audience in Mailchimp.
// Called by netlify/functions/submission-created.js after Netlify's spam and reCAPTCHA checks.
//
// Needs (Netlify > Project configuration > Environment variables):
//   MAILCHIMP_API_KEY      secret. The server prefix (e.g. us14) is read from the end of the key.
//   MAILCHIMP_AUDIENCE_ID  the newsletter Audience ID (not secret, can also go in config.js)
//   MAILCHIMP_DOUBLE_OPTIN optional. Set to "true" to send Mailchimp's "confirm your subscription"
//                          email instead of subscribing people straight away.
//
// Only people who ticked the optional newsletter box are added. Someone who unsubscribed before but
// ticks the box again is sent Mailchimp's "confirm your subscription" email and only goes back on the
// list if they click the link in it. People Mailchimp has blocked (spam complaints, bounced addresses)
// stay off the list.

const crypto = require("crypto");

const TAG = "Solar Customer Survey";

async function subscribeToMailchimp(d, cfg) {
  const key = cfg("MAILCHIMP_API_KEY");
  const audience = cfg("MAILCHIMP_AUDIENCE_ID");
  if (!key || !audience) return;                 // not set up yet: skip quietly
  if (d.newsletter_consent !== "Yes") return;    // newsletter box not ticked, no newsletter

  const email = String(d.email || "").trim().toLowerCase();
  if (!email) return;

  const server = key.split("-").pop();           // "abc123-us14" -> "us14"
  const hash = crypto.createHash("md5").update(email).digest("hex");
  const base = `https://${server}.api.mailchimp.com/3.0/lists/${audience}/members/${hash}`;
  const headers = {
    Authorization: "Basic " + Buffer.from("survey:" + key).toString("base64"),
    "Content-Type": "application/json",
  };
  const doubleOptIn = String(cfg("MAILCHIMP_DOUBLE_OPTIN") || "").toLowerCase() === "true";

  try {
    // skip_merge_validation: the audience has required fields (e.g. Organisation) that the survey doesn't collect
    const res = await fetch(base + "?skip_merge_validation=true", {
      method: "PUT",
      headers,
      body: JSON.stringify({
        email_address: email,
        status_if_new: doubleOptIn ? "pending" : "subscribed",
        merge_fields: {
          FNAME: String(d.first_name || "").trim(),
          LNAME: String(d.last_name || "").trim(),
        },
      }),
    });
    if (!res.ok) {
      console.error("Mailchimp subscribe error", res.status, await res.text());
      return;
    }
    const member = await res.json().catch(() => ({}));
    // Unsubscribed before, ticked the box again: ask them to confirm. When they click the link, Mailchimp
    // tells netlify/functions/mailchimp-webhook.js, which removes the "newsletter-unsubscribed" tag in GHL.
    if (member.status === "unsubscribed") {
      const again = await fetch(base + "?skip_merge_validation=true", { method: "PATCH", headers, body: JSON.stringify({ status: "pending" }) });
      if (!again.ok) console.error("Mailchimp re-subscribe error", again.status, await again.text());
      else console.log("Mailchimp: confirmation email sent to a previously unsubscribed contact");
    }
    // Tag them so you can see in Mailchimp who came from the survey
    await fetch(`${base}/tags`, {
      method: "POST",
      headers,
      body: JSON.stringify({ tags: [{ name: TAG, status: "active" }] }),
    });
  } catch (err) {
    console.error("Mailchimp subscribe failed", err);
  }
}

module.exports = { subscribeToMailchimp };
