# Solar System Confidence Check (Industrias)

A five-question survey site, hosted on Netlify. It looks and works like the Solar System Health Check, without the score or traffic light. When someone finishes:

- they see what each of their answers means, a "Download the guide" button, and a "See how others compare" screen
- they get an email with what their answers mean, the guide PDF attached, your customer-portal stats and how other people answered
- you can get a notification email, and the response can go to HubSpot

## What's in the repository

| Path | What it is |
|---|---|
| `public/` | **The website.** Only this folder is published. |
| `public/index.html` | The page: intro, questions, contact form, answers, stats screen |
| `public/questions.js` | **The questions, answers and tips.** The page, emails and stats all read this one file. |
| `public/guide/solar-guide.pdf` | The guide that's attached to every email and linked from the button. To change it, replace this file and keep the same name. |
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
2. In Netlify: **Forms → enable form detection**. The form is called `solar-survey`.
3. In Netlify **environment variables** add:
   - `RESEND_API_KEY` (can be the same key as the Health Check site)
   - `SITE_RECAPTCHA_SECRET` (the same legacy secret key as the Health Check site)
4. In **Google reCAPTCHA**, add the new site's domain to the existing key (Settings → Domains). Otherwise the checkbox won't show on the new site.
5. Fill in `netlify/lib/config.js` (use an address on your Resend-verified domain for `FROM_EMAIL`).
6. Add `public/privacy-policy.pdf`, then push. All the files go in one commit, because each deploy uses credits.

Test emails with `@example.com` in the address are left out of the stats.

## HubSpot (off until you set it up)

1. In HubSpot, create these **contact properties** (all *single-line text*):
   `survey_q01_safety_confidence`, `survey_q02_last_inspection`, `survey_q03_generation_known`, `survey_q04_issue_detection`, `survey_q05_defects_addressed`, `survey_form_version`, plus `survey_answers` (*multi-line text*).
2. Create a new HubSpot form with: first name, email, mobile phone, city, and the properties above.
3. Put the new form's ID in `public/index.html` (`var HS_FORM = "..."`) and authorise the new domain in HubSpot (the step that fixed the Health Check).

Answers are sent as short codes (for example `not_sure`, `within_12_months`). The codes are listed in `public/questions.js`.

## Changing questions or tips

Edit `public/questions.js`. If you change the questions or answers, bump `FORM_VERSION` to `v2` in that file. If you add or remove a question, also add or remove its hidden field in the form in `index.html` (one `<input type="hidden" name="survey_q..">` per question, so Netlify detects it).

## Updating your customer-portal stats (Stats Builder)

1. Export the spreadsheet from your portal (.xlsx or .csv).
2. Double-click `tools/stats-builder.html` to open it in Chrome or Edge. Your spreadsheet isn't uploaded anywhere.
3. **First time:** load the spreadsheet, choose the sheet and heading row, then add your headline numbers and charts. Each one can be:
   - a **percentage** of rows matching a condition (e.g. *Critical fault* is *Yes*), shown as "24%" or "1 in 4"
   - a **count**, **average**, **median**, **total**, **lowest** or **highest** value of a column
   - a number you **type in**
   - optionally limited to some rows (e.g. only *Customer type* is *Residential*)
   - a chart: the **breakdown** of one column, or **several percentages** side by side
4. Download `portal-stats.json`, replace `public/portal-stats.json`, and push.
5. **Next time:** load your current `portal-stats.json` *and* the new export. Every number is recalculated from the new spreadsheet using the same settings. Check the preview, download, replace and push.

The column headings in the new export need to match the old ones. The builder warns you if a column is missing.
