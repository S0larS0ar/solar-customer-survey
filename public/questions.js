/* =====================================================================
   THE SURVEY QUESTIONS  (one file used by the web page AND the email/stats functions)

   To change a question, answer or tip, edit it here only.
   - id      : short name, never change it once the survey is live (stats are stored by it)
   - field   : the Netlify field name for the answer
   - cat     : small label shown above the question
   - short   : short label used in emails and stats
   - options : the answers, in order. Each has:
               code  = short code stored in Netlify and the stats (GHL gets the answer text) (never reuse a code for a different meaning)
               t     = the answer text the customer sees
               good  = true for the "best" answer (shown with a tick on the result)
               flag  = true if this answer counts as a "gap" in the stats screen
               tip   = what this answer means for them, shown on the result and in the email
   If you change the questions or answers, also bump FORM_VERSION below (v1 -> v2).
   ===================================================================== */
(function (root) {
  var FORM_VERSION = "v1";

  var QUESTIONS = [
    {
      id: "q01_safety_confidence", field: "survey_q01_safety_confidence", cat: "Safety",
      text: "How confident are you that your solar system is operating safely?",
      short: "Confident the system is safe",
      options: [
        { code: "very_confident", t: "Very confident", good: true,
          tip: "Good. Confidence is best backed by evidence, so keep a record of each inspection and what was checked." },
        { code: "somewhat_confident", t: "Somewhat confident", flag: true,
          tip: "Many faults can’t be seen from the ground. A professional inspection will tell you for sure whether your system is safe." },
        { code: "not_sure", t: "I’m not sure", flag: true,
          tip: "If you’re not sure your system is safe, it’s worth finding out. Call Industrias on 1300 73 66 98 to book an inspection by a licensed electrician or accredited solar technician." }
      ]
    },
    {
      id: "q02_last_inspection", field: "survey_q02_last_inspection", cat: "Inspections",
      text: "When was your solar system last professionally inspected?",
      short: "Last professional inspection",
      options: [
        { code: "within_12_months", t: "Within the last 12 months", good: true,
          tip: "Great. A yearly inspection is what we recommend. Keep the report so you can compare next time." },
        { code: "over_12_months", t: "More than 12 months ago", flag: true,
          tip: "It’s been more than a year. An annual inspection catches small faults before they turn into costly repairs." },
        { code: "never_or_unknown", t: "I don’t know / Never", flag: true,
          tip: "A system that has never been inspected may be carrying hidden faults from installation day. Call Industrias on 1300 73 66 98 to book a full inspection." }
      ]
    },
    {
      id: "q03_generation_known", field: "survey_q03_generation_known", cat: "Performance",
      text: "Do you know whether your solar system is generating as much electricity as it should?",
      short: "Knows if it generates as it should",
      options: [
        { code: "regularly_check", t: "Yes, we regularly check", good: true,
          tip: "Keep it up. Comparing output month by month is the easiest way to spot a drop early." },
        { code: "reports_unsure", t: "We receive reports but don’t really know", flag: true,
          tip: "Reports only help if someone reads them. Compare each month with the same month last year, or ask us to review them with you." },
        { code: "not_sure", t: "No, I’m not sure", flag: true,
          tip: "Without checking output, a fault can quietly cost you money for months. Monitoring or a performance check will show where you stand." }
      ]
    },
    {
      id: "q04_issue_detection", field: "survey_q04_issue_detection", cat: "Monitoring",
      text: "If your solar system developed a safety issue, how would you find out?",
      short: "How they’d find out about a safety issue",
      options: [
        { code: "monitoring_alerts", t: "We have monitoring and alerts", good: true,
          tip: "Alerts help, but monitoring can’t see physical problems like loose connectors or water in isolators. Pair it with a yearly on-site inspection." },
        { code: "provider_would_tell", t: "Our installer or maintenance provider would tell us", flag: true,
          tip: "Check what your provider actually watches and how quickly they’d tell you. Many faults only show up on a site visit." },
        { code: "not_sure", t: "I’m not sure", flag: true,
          tip: "Not knowing how you’d find out is common. Ask about monitoring with alerts, plus a yearly inspection." }
      ]
    },
    {
      id: "q05_defects_addressed", field: "survey_q05_defects_addressed", cat: "Installation",
      text: "Are you confident that any installation defects or warranty issues have been identified and addressed?",
      short: "Installation defects and warranty issues checked",
      options: [
        { code: "checked", t: "Yes, we’ve had this checked", good: true,
          tip: "Good. Keep the report, and note when the warranties on your panels, inverter and battery end." },
        { code: "rely_on_installer", t: "We rely on the original installer", flag: true,
          tip: "Installers don’t always check back after handover. An independent inspection can find workmanship faults while they’re still under warranty." },
        { code: "not_sure", t: "I’m not sure", flag: true,
          tip: "Many serious faults start on installation day. An independent check can find them, ideally while warranties still apply." }
      ]
    }
  ];

  var api = { FORM_VERSION: FORM_VERSION, QUESTIONS: QUESTIONS };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.SURVEY = api;
})(this);
