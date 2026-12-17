# Fix: stop the dead end, hand off to NAFDAC and compare

Date: 15 December 2026. Written from your screenshot of true-label-rho.vercel.app/result and a read of the NAFDAC verify page. I could not open your code or run your app, so the code-level steps are for Antigravity to confirm against the repo.

## 1. What is wrong on that screen

1. **A dead end.** The verdict says "Could not confirm" and the only reason is that TrueLabel's own list is small. The person leaves with nothing to do. You are right that this is a product failure.
2. **The real fix is missing.** NAFDAC's own register can answer the question. The app should send the person there with the number ready, then help them compare what NAFDAC shows with the pack.
3. **Jargon.** "Documentary Evidence Comparison", "curated statutory reference dataset", "Coverage: PARTIAL" mean nothing to a shopper. "NOT" in capitals reads as shouting.
4. **Expiry looks wrong.** The expiry shows as `131026`. Read as 13 Oct 2026, it is already past (the screenshot date is 15 Dec 2026), so an expired notice should show. It does not. Either the date was not parsed or the format was never confirmed.
5. **Order.** Details come before the next step. The next step should come first.

## 2. What NAFDAC offers (checked 15 December 2026)

| Need | Official place | What I confirmed |
| --- | --- | --- |
| Food, water, veterinary and other non-drug products | NAPAMS verify page: https://registration.nafdac.gov.ng/Home#verify | The page has one verify form: "Enter the NAFDAC Number of the product to verify". Number only. I could not see the result page, so I do not know which fields it returns. |
| Medicines and other medical products | Greenbook: https://greenbook.nafdac.gov.ng | Free public website. Search by product name, active ingredient or registration number. NAFDAC also has a Greenbook app for Android and iPhone. |
| Public alerts | NAFDAC "Recalls and Alerts" section on nafdac.gov.ng | Exists. Confirm the exact path in the browser. |
| Scratch-code check | NAFDAC Mobile Authentication Service (MAS) | Link to NAFDAC's MAS page. Do not hard-code short codes. They can change. |
| Report a concern | 0800-1-623322 (complaints), sf.alert@nafdac.gov.ng, PRASCOR SMS 20543 | Listed on NAFDAC's own pages. |

Two limits that shape the design:
- **No prefill is proven.** The verify form is a page form. I found no evidence that a web address can fill the number in for you. So the app copies the number and opens the page. It must not say "we filled it in".
- **No automatic reading.** TrueLabel cannot read NAFDAC's result for the person, and the PRD forbids automated NAFDAC queries without written permission. The person looks at NAFDAC's result, then tells TrueLabel what it showed.

About "every other verification website": I recommend against adding third-party checkers. They cannot be verified, some are scams, and they break the evidence-only stance. Use NAFDAC's own tools plus the maker's own channels. The config below lets you add a source later, but only after review.

## 3. The new flow

```
Scan or type the number
  -> Confirm what we read
  -> Result: "Could not confirm" (when our list has no match)
       Primary card: "Check it on NAFDAC"
         1  Copy the number            [Copy A1-7128]
         2  Open NAFDAC's register     [Open NAPAMS]   (Greenbook for medicines)
         3  Tell us what NAFDAC showed [I have the result]
  -> "What did NAFDAC show?"
       Found a record  -> enter product name, maker or applicant, status/expiry if shown
       No record found -> confirm the number was typed exactly
       I could not tell -> back to result with other ways to check
  -> New result: same four verdicts, now with the evidence labelled
       "Based on the NAFDAC result you entered on [date]."
```

Rules for the new verdicts (all deterministic, no model involved):
- **Record found and the details match the pack** (name, maker, status) -> Registered and matches. Show the standard reminder that a number can be copied onto another pack. Label the evidence "from the NAFDAC result you entered".
- **Record found but name or maker differ** -> Number problem: "NAFDAC's record for this number describes a different product or maker."
- **NAFDAC shows the registration as expired or inactive** -> Number problem, with the date NAFDAC shows.
- **No record found** -> Number problem: "You reported that NAFDAC's register showed no record for this number." Add: "Check that the number was typed exactly. For medicines, also search the Greenbook." Keep the wording as the person's report, not as a TrueLabel finding.
- **Could not tell** -> stay on Could not confirm, show other ways to check.
- Alerts still take priority. If an alert matches, that verdict wins.
- Evidence entered by the person is labelled as such everywhere, including the share receipt.

## 4. Screen changes (result page)

Order, top to bottom: expired notice (if any), verdict card, **Check it on NAFDAC card**, what we read (the details), other ways to check, report.

Copy deck (sentence case, no banned words in our own text):

| Where | New text |
| --- | --- |
| Page label | "Result. Typed number" (was "Documentary Evidence Comparison · Manual Entry") |
| Heading | "What we found" |
| Reason line | "We could not check A1-7128 ourselves. Our list covers only some NAFDAC records, so this is not a sign that the product is unregistered." |
| Footer line | "Checked against TrueLabel's reference list. It covers only some products. Last updated [date]." |
| Card title | "Check it on NAFDAC" |
| Card intro | "NAFDAC's own register can answer this. It takes about a minute." |
| Step 1 | "Copy the number" button: "Copy A1-7128". Toast: "Number copied" |
| Step 2 | "Open NAFDAC's register" button. Helper: "Paste the number into the box that says Enter the NAFDAC Number." |
| Step 3 | "I have the result" button |
| Medicines | Step 2 reads "Open the NAFDAC Greenbook". Helper: "Search by registration number or product name." |
| Reminder after a match | "A registration number can be copied onto another pack. Compare this pack with what NAFDAC shows." |
| Evidence label | "Based on the NAFDAC result you entered on 15 Dec 2026." |

Design notes: the card uses the Filled 64 px button for step 2 only. One filled button on the screen. Steps are a numbered list because they are a sequence. External links open in a new tab and say so in the accessible name ("Open NAFDAC's register, opens in a new tab").

## 5. Source registry (put in `src/data/officialSources.ts`)

~~~ts
export type OfficialSource = {
  id: "napams" | "greenbook" | "alerts" | "mas" | "report-phone" | "report-email" | "prascor-sms";
  label: string;
  url?: string;               // https links only
  appliesTo: Array<"food" | "beverage" | "water" | "cosmetic" | "toothpaste" | "household" | "medicine" | "other">;
  kind: "register" | "alerts" | "scratch" | "report";
  helperKey: string;          // i18n key for the one-line instruction
  lastVerifiedOn: string;     // ISO date a human last opened it
  verifiedBy: string;
};

export const OFFICIAL_SOURCES: OfficialSource[] = [
  { id: "napams", label: "NAFDAC register (NAPAMS)", url: "https://registration.nafdac.gov.ng/Home#verify",
    appliesTo: ["food", "beverage", "water", "cosmetic", "toothpaste", "household", "other"], kind: "register",
    helperKey: "official.napams.helper", lastVerifiedOn: "2026-12-15", verifiedBy: "owner" },
  { id: "greenbook", label: "NAFDAC Greenbook", url: "https://greenbook.nafdac.gov.ng/",
    appliesTo: ["medicine"], kind: "register", helperKey: "official.greenbook.helper",
    lastVerifiedOn: "2026-12-15", verifiedBy: "owner" },
  { id: "alerts", label: "NAFDAC recalls and alerts", url: "https://nafdac.gov.ng/category/recalls-and-alerts/",
    appliesTo: ["food", "beverage", "water", "cosmetic", "toothpaste", "household", "medicine", "other"], kind: "alerts",
    helperKey: "official.alerts.helper", lastVerifiedOn: "UNVERIFIED", verifiedBy: "" },
  { id: "report-phone", label: "NAFDAC complaints line 0800-1-623322", url: "tel:08001623322",
    appliesTo: ["food", "beverage", "water", "cosmetic", "toothpaste", "household", "medicine", "other"], kind: "report",
    helperKey: "official.report.phone", lastVerifiedOn: "2026-12-15", verifiedBy: "owner" },
  { id: "report-email", label: "sf.alert@nafdac.gov.ng", url: "mailto:sf.alert@nafdac.gov.ng",
    appliesTo: ["food", "beverage", "water", "cosmetic", "toothpaste", "household", "medicine", "other"], kind: "report",
    helperKey: "official.report.email", lastVerifiedOn: "2026-12-15", verifiedBy: "owner" },
];
// Add the MAS page and PRASCOR SMS 20543 after you open NAFDAC's pages and confirm the exact URLs and wording.
~~~

Rules for this file:
- A source with `lastVerifiedOn: "UNVERIFIED"` must not be shown to users. The owner opens the link, confirms it, and sets the date.
- Every source needs a human check at least every 90 days. Do not write a script that visits NAFDAC sites.
- Adding any non-NAFDAC source needs a written reason and the owner's sign-off.

## 6. Antigravity prompt (paste in Planning mode)

```
Role: Principal Product Manager and Senior Full-Stack Engineer.

Problem: when TrueLabel's own reference list has no match, the result screen ends in a dead end ("Could not confirm", with jargon about a partial dataset). Fix it by handing the person to NAFDAC's own register with the number ready, then letting them tell us what NAFDAC showed, and running that through our deterministic verdict engine.

Read first: AGENTS.md, docs/PRD.md, the rules in .agents/rules, design-system/UI_STANDARDS.md, and docs/engineering/NAFDAC_HANDOFF_FIX.md (this plan). If they conflict, stop and ask.

Hard rules
- Do NOT call, scrape, iframe or automate any NAFDAC website or API, in code, tests or scripts. Use fixtures. A person does the lookup in their own browser.
- Do NOT claim the number is prefilled on NAFDAC's page. Copy it to the clipboard and open the page in a new tab (rel="noopener noreferrer").
- The verdict engine stays deterministic. No model chooses a verdict. Alerts still win first.
- Evidence typed by the person is labelled "Based on the NAFDAC result you entered on [date]" everywhere, including the share receipt and share page.
- No banned words in our own text (genuine, fake, safe, authentic, original, real, legit, counterfeit, "is OK", "good to use"). Sentence case. No capitals for emphasis. Product names typed by users are data, shown as entered.
- No third-party verification sites. Only sources listed in src/data/officialSources.ts, and only those with a verified date.
- Single root AGENTS.md stays. One filled button per screen. Design system v2 tokens only.

Tasks
1. Discovery (report before coding): find where the result page, the Could not confirm copy, the expiry parsing and the manual-entry flow live. List files you will change. Reproduce the screenshot case: manual entry, number A1-7128, expiry 131026, category food. Say what the expiry parser does with "131026" today and why no expired notice appears.
2. Source registry: add src/data/officialSources.ts as in the plan. Unverified entries never render. Add a unit test for that rule.
3. Official check card: add an OfficialCheckCard to the result page for verdict could_not_confirm and for any partial-coverage case. Steps: Copy the number, Open NAFDAC's register (NAPAMS for non-drug categories, Greenbook for medicines), I have the result. Clipboard with a fallback (select the text and show "Press and hold to copy"). Open links in a new tab. Accessible names say "opens in a new tab". Store the step in sessionStorage so a reload keeps place.
4. Result entry sheet "What did NAFDAC show?": choices Found a record, No record found, I could not tell. If found: product name, manufacturer or applicant, status or expiry date if shown. If no record: ask them to confirm the number was typed exactly, and for medicines suggest the Greenbook. Validate with Zod. Never store free text beyond the current result and share record.
5. Domain: add OfficialCheckInput { outcome: "found" | "not_found" | "unclear", productName?, maker?, status?, expiresOn?, enteredAt } and evidence tier "user_entered_official". Rules (deterministic, versioned, unit-tested):
   - found + name and maker match the pack after normalisation (existing normaliser and thresholds) + active -> registered_matches with the standard reminder.
   - found + name or maker differ -> number_problem ("NAFDAC's record for this number describes a different product or maker").
   - found + expired or inactive -> number_problem with NAFDAC's date.
   - not_found -> number_problem worded as the person's report ("You reported that NAFDAC's register showed no record for this number"). Add the typed-exactly and Greenbook hints.
   - unclear -> could_not_confirm.
   - A matching alert still returns alert first.
   Add the evidence label and enteredAt to the verdict result and to the share record (server recomputes from inputs).
6. Copy: apply the copy deck in the plan (page label, heading, reason line, footer line, card text, reminder, evidence label). Add i18n keys in en.json. Add pcm keys marked needs-native-review. Do not write Pidgin yourself.
7. Layout: order the result page as expired notice, verdict, Check it on NAFDAC card, what we read, other ways to check (alerts, scratch-code service if verified, report options), report. Remove jargon and all-caps emphasis.
8. Expiry: parse 6-digit and other common formats (DDMMYY, MMYY, MM/YYYY, DD/MM/YYYY, month names). When ambiguous, ask the person to confirm the format with a plain question and show the date you understood ("13 Oct 2026"). Use the server date. Show the expired notice above the verdict when the date is past. Month-only dates expire at month end.
9. Events: add enum values official_check_opened and official_result_entered. No free text, no product text in events.
10. Tests: 
   - Unit: every rule in task 5, the registry rule in task 2, the expiry cases (include 131026 on 15 Dec 2026 = expired).
   - E2E (Playwright, no NAFDAC network calls, block the network to NAFDAC hosts to prove it): partial-coverage number -> Could not confirm -> card visible -> Copy puts the number on the clipboard -> Open link has the right href, target and rel -> entering matching details gives Registered and matches with the evidence label -> entering "no record" gives Number problem wording -> mismatch gives Number problem.
   - Wording audit passes. Grid, contrast and typecheck pass.
11. Docs: update docs/PRD.md (verdict rules, new evidence tier, source registry, human 90-day source check) and docs/product-governance/DECISION_REGISTER.md with a decision entry. Add a short "How to refresh official sources" note for the owner.
12. Report honestly: done, partly, not done, with evidence. List what needs a real phone. Do not claim you saw NAFDAC's result page. Ask me to run one real lookup and paste the fields it shows, so the entry form matches what NAFDAC returns.
```

## 7. What you do by hand (15 minutes)

1. Run one real lookup on https://registration.nafdac.gov.ng/Home#verify with a food number from a pack you own. Write down every field the result page shows (names of the fields, not just values). Send them to the agent so the entry sheet matches.
2. Do the same on https://greenbook.nafdac.gov.ng with a medicine pack. Note the fields.
3. Open NAFDAC's Recalls and Alerts page and the MAS page. Copy the exact URLs into the source file and set the verified date.
4. Test the Copy and Open buttons on a Tecno or Infinix phone and on an iPhone.

## 8. The longer fix: ask NAFDAC for access

A hand-off works today, but a person still does extra work. The lasting fix is permission to check records inside the app. The NAPAMS page names napamssupport@nafdac.gov.ng for NAPAMS enquiries. Send a short written request that says who you are, what TrueLabel does, that it reports evidence and never certifies, and what access you want (lookup by registration number, read-only, rate-limited). Keep the reply in your decision register. Until you have written permission, the hand-off stays.

## 9. Open items I could not settle

- NAPAMS result fields and whether cosmetics and toothpaste numbers are found there. Needs your manual lookup.
- The exact Recalls and Alerts path and the MAS page address. Needs a human check before they show to users.
- Whether the verify page accepts a number in the web address. I found no evidence it does, so the plan does not rely on it.
