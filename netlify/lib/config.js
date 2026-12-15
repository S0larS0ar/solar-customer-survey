// Non-secret settings for the emails (used by netlify/functions/submission-created.js). Edit them here, no Netlify environment variables needed.
// (A Netlify environment variable with the same name, if you ever add one, takes priority.)
// Only the Resend API key is a secret, and it stays in Netlify.
module.exports = {

  FROM_EMAIL: "Industrias Services Group <daniel@industrias.com.au>",      // e.g. "Industrias Services Group <survey@yourdomain.com.au>" (a domain verified in Resend)
  CONTACT_PHONE: "1300 73 66 98",   // shown in the customer's email, e.g. "0400 000 000"
  CONTACT_EMAIL: "daniel@industrias.com.au",   // shown in the customer's email and used as Reply-To
  CONTACT_URL: "https://industrias.com.au/",     // optional: your website address for the email button
  TO_EMAIL: "daniel.lazarus@industrias.com.au",        // optional: your own notification email. Leave empty to skip it
  GHL_LOCATION_ID: "V4AZNE8qj6jPlJJuVQ4x", // GoHighLevel sub-account Location ID (Settings > Business Profile). The GHL_TOKEN stays in Netlify.

};
