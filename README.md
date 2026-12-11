# Solar System Confidence Check (Industrias)

A five-question survey site, hosted on Netlify. It looks and works like the Solar System Health Check, without the score or traffic light. When someone finishes: 

- they see what each of their answers means, a "Download the guide" button, and a "See how others compare" screen
- they get an email with what their answers mean, the guide PDF attached, your customer-portal stats and how other people answered
- you can get a notification email, and the contact and answers go to GoHighLevel (GHL)

## What's in the repository

| Path | What it is |
|---|---|
| `public/` | **The website.** Only this folder is published. |
| `public/index.html` | The page structure (HTML): intro, questions, contact form, answers, stats screen, fault photos |
| `public/css/styles.css` | All the styling: brand colours, fonts, layout |
| `public/js/app.js` | How the page behaves: questions, form sending, reCAPTCHA, results and stats. Settings near the top: guide PDF, stats, reCAPTCHA key |
| `public/questions.js` | **The questions, answers and tips.** The page, emails and stats all read this one file. |
| `public/guide/solar-guide.pdf` | The guide that's attached to every email and linked from the button. To change it, replace this file and keep the same name. |
| `public/images/faults/` | Photos of real faults, shown with labels on the final "How others compare" screen. To change a photo or its label, edit the "What we find on real systems" list in `index.html`. |
| `public/portal-stats.json` | Your customer-portal stats. Make it with the Stats Builder (below). It's empty to start with, so that section stays hidden until you fill it. |
| `public/privacy-policy.pdf` | **Add this yourself** (the same PDF as the Health Check). |
| `public/fonts/` | Univia Pro web font files (see `fonts/README.txt`). |
| `netlify/functions/submission-created.js` | Runs after each verified submission: emails the customer (and you), and saves an anonymous record for the stats. |
| `netlify/functions/stats.js` | Adds up the anonymous records for the stats screen (`/.netlify/functions/stats`). |
| `netlify/lib/config.js` | Email settings (not secret): `FROM_EMAIL`, `CONTACT_PHONE`, `CONTACT_EMAIL`, `CONTACT_URL`, `TO_EMAIL`. |
| `netlify/lib/` | Shared code and the logo embedded in the emails. |
| `tools/stats-builder.html` | **Portal Stats Builder.** Open it on your computer. It isn't published. |
| `tools/sample-portal-export.xlsx` | A made-up spreadsheet for trying the Stats Builder. |

## Setting up the new Netlify site

1. Create a new **private** GitHub repository, add these files, and connect it to a new Netlify site (Git deploys, so the functions work).
2. In Netlify: **Forms → enable form detection**. The form is called `solar-customer-survey`.
3. In Netlify **environment variables** add:
   - `RESEND_API_KEY` (can be the same key as the Health Check site)
   - `SITE_RECAPTCHA_SECRET` (the same legacy secret key as the Health Check site)
4. In **Google reCAPTCHA**, add the new site's domain to the existing key (Settings → Domains). Otherwise the checkbox won't show on the new site.
5. Fill in `netlify/lib/config.js` (use an address on your Resend-verified domain for `FROM_EMAIL`).
6. Add `public/privacy-policy.pdf`, then push. All the files go in one commit, because each deploy uses credits.

Test emails with `@example.com` in the address are left out of the stats.

## GoHighLevel (GHL)

After each verified response, the email function creates or updates the contact in GHL and fills in the survey fields. It matches on email or phone, following your "Allow duplicate contacts" setting. It also adds the tag `solar-customer-survey` without removing the contact's other tags, and sets the source to "Solar Customer Survey". Your GHL token never appears in the web page. If GHL isn't set up yet, or fails, the emails still go out.

1. **Create the custom fields** in your sub-account under **Settings → Custom Fields**, as **Contact** fields. Use these exact names; the code finds them by name.

   | Field name | Type | Options (copy exactly) |
   |---|---|---|
   | Survey Q1 Safety confidence | Dropdown (single) | Very confident / Somewhat confident / I'm not sure |
   | Survey Q2 Last inspection | Dropdown (single) | Within the last 12 months / More than 12 months ago / I don't know / Never |
   | Survey Q3 Knows generation | Dropdown (single) | Yes, we regularly check / We receive reports but don't really know / No, I'm not sure |
   | Survey Q4 Issue detection | Dropdown (single) | We have monitoring and alerts / Our installer or maintenance provider would tell us / I'm not sure |
   | Survey Q5 Defects checked | Dropdown (single) | Yes, we've had this checked / We rely on the original installer / I'm not sure |
   | Survey Answers | Multi-line text | |
   | Survey Form Version | Single-line text | |

2. **Create a Private Integration token:** **Settings → Private Integrations → Create new integration**. Name it "Solar Customer Survey" and give it these scopes:
   - View Contacts and Edit Contacts
   - View Custom Fields

   Copy the token, which starts with `pit-`.
3. **Netlify:** add an environment variable `GHL_TOKEN` with the token. Tick *Contains secret values*.
4. **`netlify/lib/config.js`:** put your **Location ID** in `GHL_LOCATION_ID`. It's under **Settings → Business Profile**, and it's also the ID in your sub-account's web address.
5. Push, submit a test response, and check the contact in GHL. If something's missing, look in **Netlify → Logs → Functions → submission-created**. Lines starting `GHL` say what happened: a missing field name, an option that doesn't match, or a token without the right scopes.

To report on answers in GHL, group or filter by the dropdown fields.

## Changing questions or tips

Edit `public/questions.js`. If you change the questions or answers, bump `FORM_VERSION` to `v2` in that file. If you add or remove a question, also add or remove its hidden field in the form in `index.html` (one `<input type="hidden" name="survey_q..">` per question, so Netlify detects it).

## Updating your customer-portal stats (Stats Builder)

`public/portal-stats.json` holds a **draft** built from your Faults exports (Nov 2024 to Nov 2026). Check it before the site goes live.

1. Export the faults from your portal (.xlsx or .csv). You can export active and closed faults separately.
2. Double-click `tools/stats-builder.html` to open it in Chrome or Edge. Your spreadsheets aren't uploaded anywhere.
3. Load **all the exports at once**. They're combined, and rows that appear in two files are only counted once.
4. Load the current `public/portal-stats.json` as well. Every number is recalculated from the new exports with the same settings: the leave-out rules (demo and test sites), the headline numbers and the charts. Check the preview.
5. Download `portal-stats.json`, replace `public/portal-stats.json`, and push.

What the builder can work out:
- **Per site:** the percentage of sites with at least one matching row (e.g. *Fault Type* is *Safety/Performance Related Issue*), the number of different sites, and the average number of rows per site. "Site" can be any column, e.g. *Site Ref* or *Client Name*.
- **Per row:** percentages, counts, average, median, total, lowest and highest value.
- **Dates:** conditions like "is on or after 01/01/2026" or "is in the last 365 days".
- **Text:** "contains" with several words separated by | (e.g. *soiling* or *rust|corrosion|oxidation*). This is how the "What we find most often" chart groups the fault descriptions.
- **Charts:** a breakdown of one column, or several percentages side by side, counted per row or per site.

The column headings in new exports need to match the old ones. The builder warns you if a column is missing.

**Names are never published.** `portal-stats.json` is public, so the builder treats columns that hold names or IDs as private: Client Name, Account Name, Site Name, Site Ref, System Name, Job Engineer, Fault ID, Job ID and anything similar. You can still use them to count per site, filter and leave out rows, but they can't be charted. Before you download, the builder checks every piece of text in the file (labels, chart bars and saved conditions) against all the names in your spreadsheets. If it finds one, it won't let you download until you remove it.
