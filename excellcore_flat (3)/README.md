# ExcellCore

CRM and operations management for the Innovatiview Excellence team.

| Technology | Purpose | Where it lives |
|---|---|---|
| HTML | CRM structure | `index.html` (sign-in screen, app shell, modal) |
| CSS | Design and layout | `css/` (tokens, base, layout, components, login) |
| JavaScript | Buttons, forms, logic, calculations | `js/` |
| Supabase | Database, login, permissions | `supabase/` (SQL) + `js/supabase-sync.js` |
| Vercel | Hosting and deployment | `vercel.json` |

## Vendor allocation through the allocation tool (sql_044, server function alloc-portal, v=20261213e)
All allocation work stays in the allocation tool (vendor-allocation-portal.onrender.com): its vendors, blacklist, rules, default settings.
Bio / Frisking Center List -> "Vendor allocation (tool)" (Super Admin / Admin send and apply; the project's PM sees the runs):
- Send: Bio and / or Frisking list: Center Code, Client Code, State, City, Center Name, Max All Day (the tool's center list has no address;
  centers with Max All Day 0 are not sent). Both together = one run (mode BOTH), so the tool's same-vendor rule applies.
- alloc-portal follows the tool's own Run screen: POST /api/auth/login -> GET /api/settings/default -> POST /api/centers/manual per service
  (snapshot) -> POST /api/allocation/validate-sources (session with the tool's Vendor DB + blacklist) -> POST /api/allocation/run (mode BIO_ONLY /
  FRISKING_ONLY / BOTH, included_services, the run screen's default settings overridden by the tool's saved defaults) -> allocated_centers
  (center_code, service, Allocated Vendor, Remarks) kept in alloc_runs.
- Get latest from tool: GET /api/runs/{run_id} (changes made in the tool = new version). Download Excel.
- Apply: writes VC Code (only centers without one, or also replacing a different one). Vendor codes not in the CRM Vendor DB or inactive
  there are not applied. Status per row: New / Change / Same / Not allocated / Vendor not in CRM Vendor DB / Vendor inactive in CRM / Center not in CRM.
- Setup: run sql_044; deploy supabase/functions/alloc-portal (one file, index.ts), Verify JWT ON; secrets ALLOC_PORTAL_USER,
  ALLOC_PORTAL_PASSWORD (a tool user with "Run Allocation"; runs it creates can be read back by it), optional ALLOC_PORTAL_URL.

## Project status from dates, project order, Google Sheets copy (v=20261224b, no SQL; redeploy daily-alerts)
- Status follows the exam dates: Active from 7 days before the first exam date, Completed after the last one, Upcoming before.
  Postponed / Cancelled / Archived stay as set. Corrected at sign-in (saved by Super Admin / Admin, shown for others) and every day
  by daily-alerts (07:00 IST schedule, before the mails, also when mail is not set up).
- Order of projects (Projects page, exam picker, exam box): Active, Upcoming, then past; each by the latest exam start date first.
- Google Sheets copy (project page, Super Admin / Admin / the project's PM): "Create Google Sheets copy" makes one spreadsheet in the
  person's Google Drive: a tab per sheet and service (calling sheets, OP / Guard / CSO List; center list to read), the bulk-upload
  columns (orange header = can be changed) + ⓘ columns, drop-downs for option columns, filters, an "About this copy" tab and hidden
  copies of the values as made. "Bring changes back" writes only the cells changed in Google, through the same checks and rights as a
  bulk upload; newer portal values are never overwritten by older ones. Link kept on the project (Open copy).
  Set-up once: Google Cloud → the OAuth client (type Web application; the Gmail client can be used) → Authorized JavaScript origins:
  https://innovatiview-crm.vercel.app; Google Sheets API and Google Drive API enabled; put the client ID in js/config.js
  (GOOGLE_CLIENT_ID; it is public, like the Supabase publishable key). Scope: drive.file (only files the portal made).

## Wrong exam dates (v=20261224a, no SQL; redeploy harry-sync)
- A date box lets a 5-digit year through (20226-12-24) and every PARAM query of that shift then failed. Exam dates must now be a real date
  in 2020-2099: Device master → PARAM shifts (add, paste, edit) and the project's exam dates. harry-sync skips a shift with such a date
  with "Wrong exam date ...: correct it in Device master → PARAM shifts" instead of failing every report.
- supabase/dashboard-functions/harry-sync.ts brought up to date (it also lacked the deadlock fix of v=20261210).

## Call buttons on Device master (v=20261223d, no SQL)
- Device master: CSUP, ACH, Observer / DR, Bio OP, Frisking guard and CSO OP "Name & No" cells get the call button when they hold a mobile
  (as on the center lists and calling sheets).

## CSUP: center list upload only (v=20261223c, no SQL)
- CSUP Name / Number is not typed on any screen (center lists, calling sheets): shown with its call button. It is changed only by the
  Bio / Frisking center list uploads (Super Admin / Admin), one value for Bio and Frisking of the same exam. The CSUP column of the
  calling sheets' upload is ignored.

## CSUP from the center list, Name-Number, two bots on one column (v=20261223b, no SQL; redeploy ai-calling and ai-calling-webhook)
- CSUP Name / Number: a column of the Bio and Frisking center list (typed as name + mobile, Super Admin / Admin) and of both uploads
  (center list upload: "CSUP Name / Number" as Name-Mobile, or "CSUP Name" + "CSUP Number"; mapping upload: CSUP Name, CSUP Number).
  Kept with the center's allocation for every service of the project (CSO via the Bio list), so every sheet that shows CSUP reads it
  (Mock / Exam day / TV DD Calling, Device master ...). A CSUP typed on those sheets also saves for every service. Bad mobiles are
  refused (also "Name - 12345"); others than Super Admin / Admin: CSUP is not changed (counted in the upload message).
- "Name-Number" cells: the number is called and the name is the name of the person called ({{name}}); a Name-Number column also offers
  "→ name only" and "→ number only" for an agent's variables.
- Two types of call on one sheet / number column / result column (e.g. Hindi bot and English bot): allowed; the set-up shows "also on
  this column", the caller chooses at call time. New output "Type of call" writes which one called into a column.

## Ask at call time (v=20261223a, no SQL; redeploy ai-calling and ai-calling-webhook)
- Agents → 2 · Input: "Ask at call time" on any variable. Its set-up value (column, project detail, other value or fixed text) is the
  pre-filled value; when calling it can be changed for that call.
- One call from the sheet: a window with those variables filled from that row → Call. Bulk on the sheet and the AI Calling page:
  "Values for this call", filled with fixed texts and project details; a column-based value shows "empty = each row's own ...".
- Server: only variables marked so are replaced, plain text (no {{...}}), 300 characters; calls waiting their turn keep the typed values.

## AI call setup in 3 steps, all sheets (v=20261222e, no SQL; redeploy ai-calling and ai-calling-webhook)
- Agents: 1 · Sheet and service (All / Biometric / Frisking / CSO; the sheet list follows the service), Vocalis agent, caller number;
  2 · Input: number to call + each variable from a column of the sheet, Project details (project name / code / service code, exam, client,
  exam dates, first / last date, shifts, PM name / mobile, service), other values or a fixed text; 3 · Output: AI result and returned
  fields into the sheet's columns.
- Sheets: Operator / Exam day / Mock / TV DD Calling, Device master, OP List, Guard List, CSO List, Center List, Vendor DB, Vendors,
  PM / RM / AM DB, and the 14 Process Excellence sheets (PE: ...; rows as the PE screen builds them, results into its typed columns).
- A type of call for one service is offered only on that service's rows (sheet buttons, AI Calling page) and the server skips other rows.
- Vendors and PM / RM / AM DB: called, results only in Latest calls / Call log (their columns are never written). PE: who / when and
  snapshot columns are never written.
- AI Calling page: the service choice follows the sheet; "any number column" = the first column that holds mobile numbers.

## One sheet per type of AI call (v=20261222d, no SQL; redeploy ai-calling and ai-calling-webhook)
- Agents screen: each type of call first asks for its Sheet; then only that sheet's columns are offered: Number to call (or any number
  column), Variables (input: a column of the sheet {{col_...}}, another value such as exam date / reporting time, or a fixed text; matched
  by name automatically), Output → columns (AI result and every returned field into that sheet's columns).
- Agents saved earlier on several sheets are split into one per sheet when the screen opens (same Vocalis agent); Save agents keeps it.
- Calls from the sheet, bulk on the sheet and the AI Calling page send the row's values of the columns the agent's variables use.

## AI calls on every sheet (v=20261222c, no SQL; redeploy ai-calling and ai-calling-webhook)
- Agents can be mapped to 9 sheets: the 4 calling sheets + OP List (CSO List = OP List of CSO), Guard List, Center List, Vendor DB,
  Device master. Number column: any column (number columns listed first), from all live exams, not only the one open at the top.
- Output → columns: first row "AI result" = the column the calling status goes to, per sheet and agent (calling sheets default to their
  AI status column; "Not used" = only in Latest calls / Call log). Other fields to any column as before.
- Protected (server and screen): key columns; OP / Guard List State, City, Vendor Code; Center List only contact / City Head /
  Verification Stamp / Stand / Queue Manager / quick columns (never VC Code, ZM, center details); Vendor DB only quick columns;
  Device master only Reason, AM / RM Remark, PM Remark, Remarks.
- Who: AI calls by PM, Admin, Super Admin. OP / Guard List: Admin / SA any project, PM own projects; Center List / Device master: the
  centers the person may call (as before); Vendor DB: PM, Admin, SA.
- AI Calling page: choose any of the 9 sheets; rows of OP / Guard / Center List, Vendor DB and Device master are read from their tables
  (Refresh data reads again). Vendor DB has no projects. The call buttons on the calling sheets themselves are unchanged.

## Many types of AI call, AI Calling table (v=20261222b, no SQL)
- Agents (Calling providers → Vocalis AI → Agents): Copy on each agent (same sheets, columns, variables, outputs; then choose its Vocalis
  agent); "Add all my Vocalis agents" adds every Vocalis agent not set up yet with the settings of one you choose; cards fold up.
- AI Calling: the chosen projects' rows in one table with every column (plus Project), a ▾ filter on each column (values with counts,
  search, several filters together; for all chosen projects or one project), 100 rows a page. Preview / Send use the same filters;
  each number is called once.

## Vocalis: live server only (v=20261222a, no SQL in the package)
- Vocalis said: do not use staging. Add Vocalis (click to call) and Vocalis AI now always use https://vocalis-api.avyxon.ai/v1 (no staging
  choice). Existing providers: run the one-line update in the chat notes (replaces vocalis-api-staging.avyxon.ai with vocalis-api.avyxon.ai
  in call_providers.config), then paste the PROD key. Caller number +918064264234 is the account's number: "Caller ID number ID" stays empty.

## Latest calls shows failures (v=20261220d, no SQL; also Vocalis outcome_message / status_label)
- Calling providers → Latest calls: a finished call the provider reports as failed / not answered / refused shows "finished: Failed" in
  red (was a green "completed"), and the provider's reason from its saved reply (failure reason, error, hang-up cause ...) is added
  to Result / error. "unknown" outcomes are not shown.

## Changes 20 Dec 2026, evening (v=20261220b, no SQL)
- AI Calling moved to Others. Which numbers to call: filter any column of the sheet (tick values, with counts); filters for all chosen
  projects or for one project (a project's filter on a column replaces the all-projects one). Each mobile number is called once across
  all chosen projects (preview shows duplicates removed); the result goes to its first row.
- After choosing the exam: opens Operator Calling of its first service (not the project screen).
- Sign-in page: the email / password form is hidden when password login is off (its display style had overridden "hidden").
- Menu order: Main, Operations, Vendor & Guard OP, Process Excellence, Others.
- Dark mode (follows the computer's setting): sheet cells, AI colours, notes and Vendor mail tables use the colour tokens (--cell-ro /
  --cell-rw added), so data stays readable.
- Vendor allocation (tool): a vendor the tool gives a center that already has that vendor in the other service (Bio vs Frisking,
  from the other center list or the other service's row in the same run) shows "Same vendor as Bio / Frisking" and is never applied.

## OP count goes down (v=20261220a, no SQL)
- Operator Calling: when a center's OP count for a date goes down (new center list, candidate counts, OP ratio, shifts), filled operator rows
  are not hidden. A filled row beyond the new count moves into an empty row (never OP 1 = supervisor); if none is empty, it swaps with the
  least-filled row when that holds less. Order kept: confirmed (Going, Going to Different Center, No. Not available but confirmed) >
  number > name only > empty. Only rows that would be hidden move. What still does not fit stays saved and comes back when the count goes
  up. Runs when Operator Calling opens (PM / RM / AM: own centers) and after a center list upload (the upload message says how many moved).

## Changes 16 Dec 2026 (v=20261216a, run sql_048_hide_cols_state_match.sql, redeploy ai-calling and ai-calling-webhook)
- Sign-in: choose the exam first (PM / RM / AM: "My exams" = allocated now or before, "Other exams" = view only; Super Admin / Admin: all);
  the menu shows after the choice. Exam box at the top: My projects first, Other projects (view) below. Last exam remembered.
- Auto sign-out is silent (no message on the sign-in page). Emp ID column in Attendance (all three tables + export) and Login history.
- Sheets: compact head (title + counts as small pills, "?" for the sheet notes), all buttons in the Tools panel on the right (arrow tab,
  opens on hover / click), table uses the rest of the screen. Calling sheets, OP List, Guard List, CSO List. Menu: arrow instead of
  the hamburger. Exam name in the top box larger. Headers wrap; number inputs narrower. Cells grey = cannot edit, white = can edit.
- Admin / Super Admin: column chooser has "hide for all" (portal_settings.hidden_cols); others see "(hidden by Admin)".
- ZM / VC by state matches close spellings: Jammu & Kashmir = Jammu and Kashmir = Jammu, Kashmir (ec_state_key in SQL, stateKey on
  screen: ZM fill, VC lookup, vendor mail ZM).
- OP List: Total Supervisor Received / Total OP Received typed by PM / RM (empty = calculated); Pending follows the typed value.
- AM Name shows the slot (AM1, AM2 ...) until a name is set. RM / AM allocation > slots: Template (one row per RM / AM slot with
  vendors, cities, states, centers) and Upload names (name or Emp ID; slot names left as they are are skipped).
- AI calling: only PM, Admin, Super Admin start AI calls (screen and server); RM / AM keep click-to-call. The outcome stays in AI Calling
  Status in red / amber / green; it no longer fills Biometric Calling Status; the AM copies it with the copy button next to it.
  New Operations > AI Calling: sheet, service, type of call (agent), exam date, several projects (PM: own), skip rows already Going or
  called, preview per project, send.

## Access & attendance (v=20261215a, run sql_047_access_attendance.sql, deploy password-logins)
- Password login when Google sign-in fails: Others > Access & attendance (Super Admin / Admin) switches it on, makes passwords for chosen
  people (user name = email; same account, role and rights as Google) and exports them once to Excel. Switched off = form hidden and the
  database refuses password sessions (ec_gate_ok reads the session's amr). Server function password-logins (one file, Verify JWT ON).
  Supabase > Authentication > Providers > Email must be ON with "Confirm email" ON (so nobody can self-register an address they don't own).
- View access: @innovatiview IDs read every project / sheet (sql_047 adds "or ec_internal()" to the read rules of the project tables;
  re-run 047 after any script that re-creates those rules). Editing unchanged: on screen, cells of centers / projects that are not the
  person's own are read-only (opMine: calling sheets, Device master notes / CSR Count, Guard / OP List for PMs); Process Excellence shows
  all rows to Innovatiview RM / AM. PM / RM / AM preload only their own projects (ec_my_projects); others load when opened.
- Office only: non-Innovatiview logins (not Super Admin / Admin) only from the office internet addresses / ranges in settings, when on;
  ec_role() / app_role() return nothing outside, so the database refuses every request.
- Auto sign-out after N minutes (default 10, settings) without mouse / keyboard / touch in any open tab; no warning; the sign-in page says why.
- Activity: one call a minute while active (log_activity, project open) -> activity_daily (person, day IST, project, minutes, first, last);
  several tabs count once. Others > Attendance: day-wise (present, first / last active, working hours = first to last, active hours,
  active %, projects), employee summary, project-wise; filters date range (max 3 months), projects, role, name; Excel export.

## Sorting on report tables (v=20261214a, js/table-sort.js, no SQL)
- Device master (all sub-tabs), Stats and Project Dashboard: click a heading to sort (A-Z, again Z-A, again off); Shift + click adds the
  next sort level (headings show 1, 2, 3); "Sort" button above each table = multi-level dialog (column + direction, add / remove / move up).
  Numbers, % and dates sort as values; blanks last; total rows stay last; each table's sort is remembered in the browser.
- Device master > Centers is sorted before paging (across all pages) and Export to Excel follows the same order.

## Changes 13 Dec 2026, afternoon (v=20261213g, run sql_046_pe_ach.sql)
- Loading progress on every screen (helpers.js wraps fetch): a bar along the top and "Loading..." under the header while data loads or
  saves for more than 0.25 s.
- Device master, Centers: columns grouped under coloured headings (Center, People, Profiles & devices, Enrollment (PARAM), CSR,
  Shift check, Remarks); Center Code + Center Name frozen; Exam Date / Shift only in Excel (chosen above the table); numbers right-aligned
  on one line; Match / Not Match on one line. Unique Profile % = Unique Profile / OP (was Pending Unique Profile %).
  Count Pending = CSR Count - # Enrollment; % Pending = Count Pending / CSR Count (unchanged). "Enrolled Here, Not In Next / Previous
  Shift" = PARAM roll numbers compared between exam shifts of the same date (harry_shift_mismatch).
- Process Excellence: ACH Name & No comes from pe_ach (sql_046), copied from the center list by "Refresh ACH from CRM" (ACH Audit editors;
  first copy when an editor first opens the project). Typed values of ACH Audit / RM & AM Audit / Project Stats (VM) rows move to the new
  ACH when it changed.

## PARAM sync deadlock fix (sql_045 + harry-sync, v=20261213f)
- "deadlock detected" (sync partial) came from two PARAM syncs of one project at the same time (schedule + Sync now). Every PARAM write of a
  project now takes one lock (pg_advisory_xact_lock on 'harry:<project>'): harry-sync per report and for the shift comparison, harry_apply_tv
  too (rows in center-code order). A report that still hits a deadlock is retried once. Errors now name the report.

## Changes 13 Dec 2026 (v=20261213a, run sql_043_tv_device_counts.sql)
- v=20261213b: uploads keep codes as written (center code 0101 stays 0101): Center / Client / Exam Center / VC / Vendor Code columns are read
  as text in the Center List, Vendor DB, sheet upload, bulk data, bulk RM allotment, vendor upload, SeQRview and Device master uploads and the
  Vendor status Google Sheet (helpers.js xlRead). A 0101 typed in an Excel cell formatted General is already 101 inside Excel: format as Text.
- v=20261213d: TV Data Download Calling and Device master (Biometric only) always show in the menu; opening one switches the service to Biometric.
- Menu: every group starts closed; a click on its heading opens / closes it.
- Bio Center List: new upload column Temp1 (with Tab, FPS, OTG, Hologram, Id Card, Jacket, IRIS).
- Mock Calling: Tab / FPS / IRIS / OTG / Hologram / ID / Jacket / Temp1, each "Sent" (from the Bio Center List) and "Received" (typed by RM / AM,
  stored in the former Received 1-8 columns). The 12 unnamed Sent / Received pairs are gone.
- TV Data Download Calling: # Device = Tab of the Bio Center List; # Devices Data Download, # Devices Transaction Done (Aadhaar transactions in
  the training shift), # Unique Bio Device and # Unique Aadhar Transaction come from PARAM and are read-only; pending = # Device - PARAM count.
  Dashboards (Ops cards, Stats, Project Dashboard, OP List summary) count devices from Tab too.
- Device master: all columns wrap; Device shortfall center table has filters (center, shortfall band, RM, AM, vendor, state, city), also used by
  Export; CSR status shows the project's exam dates and shifts when PARAM setup has no exam shift, and says why counts are 0.

## Process Excellence tab (sql_041 + sql_042, v=20261210l)
Menu: left side, group "Process Excellence" (between Operations and Vendor & Guard OP).
Menu "Process Excellence": its own project dropdown, then the services of that project (BIO / FRI / CSO (JCO)), then the sheets:
ACH Audit, RM & AM Audit, Reporting Time, Project Stats (RM-wise), Rating by PM, Final Dashboard (RM), Escalations.
- Rows and fixed columns come from the CRM: ACH Audit per state + city + vendor + city head; RM & AM Audit per RM + AM + city + vendor + ACH;
  Reporting Time per RM and AM; Project Stats / Rating / Final Dashboard per RM. The team fills the audit columns (Yes / No / N/A, times, remarks).
- Calculated as in the audit sheet: ACH % = 100% if "Not connected", else (Yes + N/A answers / questions) x 50 + 50 if the RM gave the brief;
  RM & AM Final % = Yes + N/A / checks (BIO 10, FRI 8, CSO 7); Reporting % = on time 100, +15 min 75, +30 50, +45 25, later 0;
  Project Stats from Operator Calling (Going / No. Not available but confirmed, Aadhaar Valid, Selfie, Age), Final Mock, CSR (Proper / Sign & Number
  Available) and Reporting Time; counts the CRM does not hold (device data, chatbot, uniform, enclosure ...) typed per RM; RM Marks = average of the %
  (blank typed counts left out); Final Dashboard = ACH 25 + RM & AM 25 + Project Stats 40 + Rating by PM 10, ranked.
- Typed values are saved in table pe_data. Download Excel per sheet. Escalations: + Escalation, center code fills center, city, RM, AM, vendor.
- Who: Super Admin / Admin edit all. Process Excellence team = a Special login with "edit" on the sheet "Process Excellence" (Special logins screen).
  Project Manager: edits Rating by PM and Escalations of his projects. RM / AM: view their own rows.
- Storage (v=20261210l, run sql_042_pe_sheet_tables.sql): one table per sheet, one column per sheet column, ready to export:
  pe_ach_audit, pe_rm_am_audit, pe_selfie_audit, pe_reporting_time, pe_project_stats_rm, pe_project_stats_vm, pe_project_stats_am,
  pe_rating_by_pm, pe_final_dashboard_rm, pe_vendor_score, pe_vm_score, pe_am_score, pe_pm_score, pe_escalations.
  Each row = project_code + service + row_key and the whole sheet row: CRM values, typed values, calculated %, marks, ranks (% as 0-100).
  Typed values are written cell by cell; CRM and calculated values are refreshed while an editor has the tab open (changed rows only,
  never the typed columns, so two auditors cannot overwrite each other) and with "Save to tables". snapshot_at / snapshot_by_name = last refresh.
  Row keys: center code + exam date (YYYY-MM-DD), employee ID of RM / AM / VM when the name matches one person in People DB, vendor code.
  Column catalogue per sheet and service in pe_columns (kind input / set = typed, fix = from CRM, calc = calculated).
  Edit history: typed changes go to change_log (trigger pe_log); right-click a cell > History of the cell / of the row (pe_cell_history).
  pe_data (041) is read once per project and service, the first time an editor opens it, and moved into these tables; it can be dropped later.
  Adding a column to a sheet later also needs it in sql_042 (pe_columns row + add column), else the value is not stored.
- Round 2 (v=20261210k): Selfie Biometric / Frisking / CSO Audit (row per center and exam date with manpower; required and reached from the CRM,
  auditor fills geo-tag time and selfie, reached / improper counts, exit selfie; proper = reached - improper; exit selfie count = required when Completed
  (CSO also Early Exit)); Reporting Time also lists VMs; Project Stats (VM) per VM + city + vendor + ACH (PRE EXAM %, POST EXAM %, ACH %, total, rank);
  Project Stats (AM) per RM + AM; Vendor Score (PRE 25 + POST 40 + ACH 25 + RM rating 10); VM Score (PRE 25 + POST 25 + Project Closure 40 + PM marks 10);
  AM Score (RM & AM Audit 30 + Project Stats 70, AM assessment, L&D); PM Score (Pre exam 45: 10 checks x 3 + Tech Audit 10 + Vendor Coordination 5;
  RM Performance 25: RM Project Stats average x 20 + client escalations closed x 5; Post exam 30: 6 checks x 5; Yes / Not Required = full marks).
Deploy: run supabase/sql_041_process_excellence.sql.

## Changes 10 Dec 2026 (v=20261210h)
- **Vendor status from the Google Sheet:** at every sign-in (and on "Check status from Google Sheet") only the Status column of the Vendor Google Sheet
  is read: Active / Inactive per VC Code (InActive, blacklist, block = Inactive). Every other field comes from Vendor DB uploads. Vendors not in the sheet
  keep their status; vendors only in the sheet are not added. Saved when a Super Admin / Admin signs in.
- **Vendor DB saving:** the Vendor Google Sheet is no longer reloaded at every sign-in (it replaced the whole Vendor DB and undid uploads).
  Upload and "Refresh from Google Sheet" now MERGE: each row updates its vendor (blank cells change nothing) or adds a new one; vendors not
  in the file stay. Uploads do not change the status of saved vendors (it comes from the Google Sheet); a new vendor takes the file's status, else Active.
- **AM Name:** a center with no AM named shows a blank AM (the RM handles it), not the AM slot label ("RM3 AM1"); the AM dropdown's empty choice reads "No AM (RM handles)".
- **Operator upload (opb), RM / AM names:** matched by employee ID, or name ignoring case, spaces, dots and doubled letters (GAURAV GUSSAIN = Gaurav Gusain),
  or a first name that fits one person only (DIVYANSH = Divyansh Choubey). NEED AM / NA / - / TBD leave the RM or AM as it is. After the upload a box lists
  names not matched (not applied) and names matched by first name or spelling (to check).
- Frisking center list and its template: **Max Baggage** column (highest Baggage/Crowd guards of any exam date), after Max Female.
- Frisking: the **Male:Female split** columns are no longer shown, in the template or read from uploads (older saved splits still count; default 50:50).
- **ZM Name from ZM DB:** any Bio or Frisking center without a ZM gets the ZM of its state from Master Data → ZM List (on upload and when the
  list is opened by someone who can edit it); a ZM Name in the uploaded file is kept.
- **OP Calling – Total Shift:** S1, S2... from the shifts in which the center has OP count on that exam date (falls back to candidates).
- **VC Name (Vendor Coordinator):** no call button next to it on the center lists.
- **Total Shift per operator (Operator Calling):** OP n shows the shifts whose OP count is at least n (S1 9, S2 5: OP 1-5 "S1,S2", OP 6-9 "S1";
  equal counts: every OP "S1,S2"). Center-wise screens keep the shifts with any OP.
- **Staff Enrollment (Biometric):** project field (tick), no project code, dimension or window. When ticked, OP 2 of every center and exam date
  is the "Staff Enrollment Operator" (OP 1 Supervisor, then Operator 1, 2 ...), counted within Max OP (no extra row).
- **OP Calling / Exam day Calling:** a center with no OP on an exam date (no OP count in any shift, or 0) gets no rows for that date.

## Planned for the next release (noted 07 Dec 2026)
- **Past projects (decided 15 Dec 2026; same database, no separate DB):**
  1. Fix: saving status "Archived" falls back to "Upcoming" (supabase-sync.js maps projects.status to 5 values only; PSTATUS has 6).
  2. Completed / Archived projects are not preloaded after sign-in; they load only when opened.
  3. Project dropdown shows live projects; a "Show past projects" toggle (or Past projects page) lists Completed / Archived ones.
  4. Past projects read-only for RM / AM / PM (view + export); only Admin / Super Admin can reopen.
  5. Access unchanged: MIS / Admin all, PM own, RM / AM those they worked on; reports, PE scores, vendor history keep working.
  6. Later, only if the database nears the plan's size limit: export heavy detail tables (PARAM devices, call logs, change_log)
     of projects older than 6-12 months to Supabase Storage files and remove them; summaries stay.
- **Vendor allocation (Bio + Frisking cross-check):** if the same vendor (VC Code) is used in both Biometric and Frisking of a project
  on the **same center** or in the **same city**, highlight it as an **error** (red) on the Bio and Frisking center lists and in the allocation
  preview, with a count / filter of such rows. Allocation itself must also avoid it.
  Shown as **error cards** at the top of the **Bio Center List** and the **Frisking Center List** (e.g. "Same vendor in Bio and Frisking - same center: N", "... same city: N"), in red; clicking a card filters the list to those rows.
- **Vendor allocation in the CRM (agreed 07 Dec 2026; data sheets and formats to be shared):** one simple screen on the Bio and Frisking center lists.
  Per state + city, per service. Settings on screen: Target load (default 50), Max vendors per city (default 10), score strength
  (about 21% per doubling of score, i.e. 0.3 x ln), cap +/-40%, minimum score / Max OP 25 to be picked.
  1. City OP = sum of Max All Day of the city's centers. Vendors N = City OP / Target load, rounded up, at most Max vendors. Mean = City OP / N.
  2. Eligible: vendors of that state + city from the vendor sheets (Bio Data / Frisking Data: Total OP, Max OP; Score = (Total OP + Max OP) / 2),
     Active in the CRM Vendor DB (status from our DB; vendors not in Vendor DB are not allocated but listed on screen, Super Admin / Admin can
     "Add to Vendor DB" and run again), no Bio/Frisking clash on the same center or city.
  3. Material first: vendors holding material (kits) for that service in that city are picked first; target = at least their kits, never above Max OP
     (kits above Max OP shown as "N kits unused"; suggestion A). If material kits exceed the city need, the city is shared among them by kits.
  4. Others by highest score. Targets by smoothed score: mean x (1 + 0.3 x ln(score / median score of the chosen)), capped +/-40%,
     scaled to add up to City OP, never under 25. A vendor whose Max OP is below its target is skipped for the next (except at the vendor limit,
     where vendors are filled to their own Max OP and the rest is shared).
  5. Whole centers only, as close to the targets as possible; Max OP not crossed. Not enough vendors: old vendors (past projects in that city),
     then above Max OP shared in the same ratio as the targets.
  6. Interleave centers by center code (no continuous runs of one vendor).
  7. Preview: green on target, amber off target, red above Max OP / unplaced / same vendor in Bio and Frisking; Apply writes the VC Codes.
  Vendor data (agreed 08 Dec 2026): read only the "Bio Data" and "Frisking Data" tabs of Google Sheet 1PtVTX1-AH1AlJjZrveJtR51Pcnjw3Z_quXCctcprxP0
  (shared view-only; read in the browser as CSV, ~7 MB, kept for the session). Columns: Project Code, State, City, Vendor Code, Vendor Name,
  VM Name, No of Center, Max Opr, (Biometric), Date. The CRM builds its own vendor table from it, per service + vendor + state + city:
  LAST 12 MONTHS: projects, centers (sum No of Center), Total OP (sum Max Opr), Max OP (max Max Opr), last date; Score = (Total OP + Max OP) / 2.
  Only when a city has fewer vendors than needed: vendors from OLDER data (before 12 months) are added, by their old score, tagged "Old vendor".
  Cleaning: state / city aliases (Telengana, Maharashta...; "Delhi/New Delhi/..." counts for each city), rows whose Project Code is not
  Biometric / Frisking (VIDEOGRAPHY, SCANNING) skipped, names trimmed, rows without a date treated as old. The table is viewable and downloadable.
  Material (kits) sheet: still to be shared.
  Extra rules (all included; agreed 07 Dec 2026): force assign, exclude vendor (all / city), conditional exclusion (fewer than X centers),
  base city priority + boost %, preferred vendor boost %, max vendors per city override, lock centers on re-run, replace vendor X -> Y,
  state / city name aliases, duplicate center codes merged (OP added), adjust tools (increase / decrease / add / remove vendor, shuffle
  keeping loads). Every manual rule needs a text remark (no images). Rules can pick several vendors / centers at once and several
  rules apply together. Each rule asks "Save for future runs?" when it is added: saved rules (with remark, who, when) load again on the next
  run of that city + service in every project (not only the same exam) and can be switched off or deleted; unsaved rules apply to this run only (still logged with the result).
  Order: force assign + locked centers -> excludes (inactive, not in Vendor DB, excluded, conditional, Bio/Frisking same center or city)
  -> material -> base city -> preferred boost -> others by smoothed score -> whole-center placing, old vendors, interleave -> replace -> preview.
  No cross-service mode setting: the rule stays "never the same vendor in Bio and Frisking on the same center or in the same city".
  Base cities and aliases imported from the old tool (supabase/alloc_seed/: base_city_vendors.csv 177 rows, state_aliases.csv 40,
  State_Alias.csv 111, City_Alias.csv 1,330, Unique_Standard_State_City.csv 1,303); editable / re-uploadable in the CRM afterwards.
- **Manual vendor columns on the Bio and Frisking center lists (agreed 07 Dec 2026):** the existing VC Code / Vendor Name stay final and
  only Super Admin / Admin can edit them. Two new columns, Manual VC Code (VM / ZM / Admin / Super Admin can edit) and Manual Vendor Name
  (filled automatically from Vendor DB by the Manual VC Code). Admin / Super Admin decide whether to copy a manual entry into the final
  columns. A manual entry that differs from the final vendor is highlighted: that row's Manual VC Code cell is coloured amber (no new card).
- **Allocation via the team's portal (decided 08 Dec 2026; built 13 Dec 2026 in its simple form, see above):** vendor-allocation-portal.onrender.com.
  Bio / Frisking center list -> "Run allocation" (Super Admin / Admin): every setting asked, prefilled from the portal defaults
  (GET /api/settings/default): services, target / min / max load, max vendors per city (+ per city), cross-service scope, distribution,
  base city priority, specific exclusion, manual rules (force, city force, include, exclude, priority, boost, replace, lock; with remarks).
  Supabase function "alloc-portal" (secrets ALLOC_PORTAL_USER / ALLOC_PORTAL_PASSWORD, a separate CRM user in the portal): login ->
  POST /api/allocation/upload-validate (CRM center list as bio_file / fri_file; CRM Vendor DB inactive vendors as blacklist_file) ->
  POST /api/allocation/preview (settings + manual_rules) -> result as data (allocated_centers, city / vendor summaries, exceptions, rule_checks).
  Not confirmed in the portal: only runs started by the CRM are kept, in the CRM (new table, version per project + service, who / when,
  settings, rows, summaries). Runs list, open, compare, Mark final; Apply (Super Admin / Admin) writes the final run's VC Codes.
  "Open allocation portal" link kept. The in-CRM engine plan above stays only as the spec shared with the portal developer.
- **Release plan:** everything above goes out together in one release, after the team shares the sheets (Bio Data, Frisking Data, Material).

## Vendor mail from your own Gmail (040, v=20261207i)
Attachment: the center list columns as shown, without candidate counts (Bio and Frisking) or the Male:Female split (Frisking); day-wise columns carry their date.
ZM in the escalation: from ZM DB (Master Data → ZM List) by the state of the vendor's centers: ZM Name, ZM Mobile, ZM Email (the ZM Name on a center picks the row when a state has several ZMs).
Vendor DB has rate columns (Single / Double, Training, Mock, Enclosure Rate; typed on the screen or in the upload file, kept in vc_master.extra, no SQL). Vendor mail fills each vendor's email and rates from Vendor DB (else its last mail); they can always be changed in the mail screen.
Emails and rates in bulk: **Download sheet** (VC Code, Vendor Name, Email, the service's rates), fill in Excel, **Upload sheet** (matched by VC Code, else Vendor Name; empty cells change nothing). Super Admin / Admin can tick "also save the emails in Vendor DB".
Subject: {project_code} || {exam_name} {exam_date} || {vendor_name} || {service} ({service_opted}); the project code (of the service) and the service opted (Modality for Bio, Frisking Service for Frisking, from the project) are filled in and can be changed. The escalation ZM comes from the ZM Name on the vendor's centers (else Vendor DB), with mobile and email from Master Data → ZM List.
OP List (Biometric) / Guard List (Frisking) → **✉ Vendor mail** (no mail for CSO) (Super Admin, Admin, PM, RM, Vendor Manager). It replaces the Mail sheet + Apps Script mail merge:
every vendor of the list (filters kept) gets the deployment mail with its own values and its own center list as Excel, sent from the user's own Gmail
(it also shows in their Gmail Sent folder). The exam details, CC and BCC are asked once; the rates (Single / Double, Mock, Enclosure) per vendor, with "Apply" for all.
The vendor email comes from Vendor DB (Email ID). Each mail is logged in `vendor_mails` (Sent / Error), so already-mailed vendors are unticked next time.
Biometric and Frisking each have their own mail format, both built in (Biometric asks Single / Double, Training, Mock; Frisking Single / Double, Mock, Enclosure). Biometric: upload the SeQRview data (past onboarded operators, **Download template** for the format; Vendor Name or VC Code needed) and each vendor gets its rows as the 2nd Excel sheet; vendors without rows are asked about (send without the sheet, or skip). No fixed BCC: every mail is in the log. Super Admin / Admin can edit a template (**Edit template**), using {variables} such as {vendor_name}, {exam_date}, {reporting_time}, {single_double}.

**One-time setup (Google Workspace admin, about 10 minutes):**
1. console.cloud.google.com, signed in with an innovatiview.com admin account → create a project "ExcellCore mail" → APIs & Services → Library → enable **Gmail API**.
2. OAuth consent screen → User type **Internal** (only innovatiview.com accounts) → app name ExcellCore → scopes: `gmail.send`, `openid`, `email`.
3. Credentials → Create credentials → OAuth client ID → **Web application** → Authorized redirect URI:
   `https://<your-project>.supabase.co/functions/v1/vendor-mail`
4. Supabase → Edge Functions → Secrets: add `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` from that client (never put them in code or chat).
5. SQL editor: run `supabase/sql_040_vendor_mail.sql`.
6. Edge Functions → new function **vendor-mail** → paste `supabase/dashboard-functions/vendor-mail.ts` → **turn Verify JWT OFF** (Google returns to it) → Deploy.
Each user then presses **Connect Gmail** once. The Google token stays on the server (table `mail_accounts`, not readable by any login); Disconnect removes it.

## Folder map

```
index.html
css/   tokens.css  base.css  layout.css  components.css  login.css
js/    config.js           Supabase URL + publishable key
       roles.js            the six roles and what each may do
       helpers.js          shared state and utilities
       supabase-sync.js    load/save to Supabase, role permissions
       router.js           navigation and render()
       shell.js            sidebar, icons, search, Google sign-in
       main.js             start-up
       views/              one file per area of the CRM
supabase/  supabase/sql_001-010_base.sql (part 001) ... supabase/sql_011-020_people_access.sql (part 014)  supabase/sql_011-020_people_access.sql (part 015)  supabase/sql_011-020_people_access.sql (part 016) (one-time)
vercel.json
```

Scripts are plain `<script>` tags that share one global scope, so **the order in `index.html` matters**. Add a new file by placing its tag before `main.js`.

## Restyling
Colours, radii and sizes are variables in `css/tokens.css`. Change the brand colour there and the whole app follows. Dark mode follows the user's system setting.

## Supabase setup
1. SQL Editor, run in this order: `supabase/sql_001-010_base.sql (part 001)` (new projects only), your `excellcore_patch.sql` (if you have it), `supabase/sql_001-010_base.sql (part 002)`, `supabase/sql_001-010_base.sql (part 003)`, **`supabase/sql_001-010_base.sql (part 004)`**, then **`supabase/sql_001-010_base.sql (part 005)`**, then optionally `supabase/sql_001-010_base.sql (part 006)`, then `supabase/sql_001-010_base.sql (part 007)` `supabase/sql_001-010_base.sql (part 008)`, `supabase/sql_001-010_base.sql (part 010)`, `supabase/sql_011-020_people_access.sql (part 011)`, `supabase/sql_011-020_people_access.sql (part 012)`, `supabase/sql_011-020_people_access.sql (part 013)`, `supabase/sql_011-020_people_access.sql (part 014)` and **`supabase/sql_011-020_people_access.sql (part 015)`**. SeQRView lookups use the Edge Function in `supabase/functions/seqrview-lookup` (secrets SEQRVIEW_API_KEY: the key from seQRview for the Operator Lookup API). If you already have a live database, you only need 004 and 005 (plus 002 if unsure). 002 to 005 are safe to run again.
2. Authentication > Providers: enable Google. Only `innovatiview.in` / `innovatiview.com` accounts can sign up (database trigger).
3. Authentication > URL Configuration: add your Vercel URL to Site URL and Redirect URLs.
4. Run `supabase/sql_001-010_base.sql (part 004)` and deploy the new site straight after each other; the old site does not know the new role names.

## Roles
| Role | Access |
|---|---|
| Super Admin | Complete CRM, users, logs |
| Admin | MIS tasks: create and edit projects, upload Bio / Frisking / CSO center lists, master data, employees |
| Project Manager | Assigned projects only (projects where they are a PM) |
| RM | Assigned projects and assigned centers only |
| AM (AM / Sr AM) | Assigned projects and assigned centers only |
| Vendor Manager | Vendor and manpower allocation: vendors, vendor / ZM / ACH columns, Guard List, OP List |
| Special | Special logins (Sr Project Manager, Vendor Team Head, Operation Manager, Process Excellence, SCM Team ...): every project, only the sheets / columns given, View or Edit (015) |

Existing users are converted once by `supabase/sql_001-010_base.sql (part 004)`: Admin -> Super Admin, MIS -> Admin, Operations -> Project Manager, Vendor -> Vendor Manager.

Set a role (and link the person to their employee row, used to find their projects and centers):
```sql
update profiles set role = 'RM', employee_id = 'E-003' where email = 'name@innovatiview.in';
```
If `employee_id` is empty, the login email is matched to `employees.email`. New sign-ins start as AM and see nothing until they are assigned centers.

The rules are enforced by Row Level Security in the database (`supabase/sql_001-010_base.sql (part 004)`); `js/roles.js` mirrors them to decide what to show. Change both together.

The key in `js/config.js` is the *publishable* key and is safe in the browser. Never put the `service_role` key in this folder.

## Deploy on Vercel
Push this folder to a Git repository and import it in Vercel. No build step or framework is needed (`vercel.json` already says so). Or with the CLI: `vercel --prod`.

## Run locally
`python3 -m http.server 8000` in this folder, then open http://localhost:8000. Google sign-in needs `http://localhost:8000` added to Supabase's Redirect URLs.


## One table per calling sheet (010)

| Sheet | Table | Primary key |
|---|---|---|
| Operator Calling | `operator_calling` | project_code, service, center_code, exam_date, op_no |
| Mock Calling | `mock_calling` | project_code, service, center_code |
| TV Data Download Calling | `tv_data_download_calling` | project_code, service, center_code |
| Exam day Calling | `exam_day_calling` | project_code, service, center_code, exam_date |
| Guard List | `guard_list` | project_code, service, group_key (state\|city\|vendor code) |
| OP List | `op_list` | project_code, service, group_key |

* `project_code` is the service's official Project Code; Biometric, Frisking and CSO share each table. `project_id` links to the project.
* Every cell change is written to `change_log` (who, when, previous and new value); read it through `activity_log`.
* The old `sheet_entries` table is kept as a backup and is no longer used by the app.
* If `003` is ever run again it replaces the logging functions; run `010` again afterwards (it is safe to repeat).
* `js/sheet-tables.js` lists the columns of each table. It is generated from the sheet definitions; when a column is added to a sheet, add it to the table and to that file (anything not listed is kept in the table's `extra` column, so nothing is lost meanwhile).

## Every column is saved (010) and the compile step
* Typed-in columns and the values fetched from SeQRView are saved by the normal sync.
* Columns that are fetched or calculated from other sheets (Center Name, RM, Vendor, Total Opr, counts ...) are written by `js/sheet-compile.js`
  for every row of the open sheet a couple of seconds after any change, and for the whole project with the **Save all columns to DB** button.
* Run `010` again whenever you deploy a version that adds columns: it adds the missing columns to existing tables and never removes data.

## People and access (011, 012)
* `011`: a login whose email is in the PM / RM / AM lists gets that role automatically (also if the person is added after first sign-in).
* `012`: an employee marked Inactive is removed from every Active and Upcoming project (as PM and as RM / AM of centers); Completed, Postponed and Cancelled projects keep them. Projects can now be Postponed or Cancelled.
* PM / RM / AM edit the operations sheets (Operator, Mock, Data Download, Exam day) and can only view Guard List and OP List.

## Access rules (013) and the Admin-only data
* **Sign-in**: an @innovatiview.in / .com email, or any email listed in the people list (PM / RM / AM DB, Active). Role follows the people list (011).
* **CSUP Name / Number**: Super Admin and Admin only (screen and database). ACH name / number follows the centre list: Admin and Vendor Manager.
* **Opsview, AI and Training video data** (AI Calling Status, AI ETA ..., Opsview status, Training Video Watched / Received ...): nobody types them in.
  An Admin fills them with **Bulk data upload (Admin)** on the operations sheets; the database refuses changes from anyone else.
* **Exam day Calling**: JCO (CSO), Frisking and Biometric RM, operator name and number and the Frisking vendor come from those services' own sheets.
  Centres are matched across services by code (0101 = 101).
* **Filters**: every table has a filter on each column; tables that already had their own keep them.

## Login for outside addresses, one person per email / mobile (014)
* A login that is not @innovatiview.in / .com (the people-list whitelist) works only while the person is assigned to an Active or Upcoming project (PM) or center (RM / AM). Super Admin, Admin and Vendor Manager are not affected.
* An email address and a mobile number can belong to one person only, across all roles. The screens and uploads refuse a clash, and the database enforces it.
  If duplicates already exist, `014` stops and shows how to list them; fix them and run it again.
* Every role opens the same project page (project details / scope of work, PMs, centers). Only Admin and Super Admin can create or edit projects.
* AI Calling Status and Recording URL are filled by an Admin's bulk upload only; Age is fetched from SeQRView.


## Voice of AI answers from the webhook (v=20261205r)
GET /calls/{id} does not carry the agent's extractions; the call.completed webhook does (data.collectedData, data.call.classification).
They are added to what is read back with our key (nothing else is taken from the message), so Duty Confirmation etc. fill AI Calling Status
(Automatic, or Output → AI Calling Status from: collectedData › Duty Confirmation) and can be mapped to columns. Edit → Save the Voice of AI
settings once; redeploy ai-calling-webhook (and ai-calling).

## Answers under any name (v=20261205q)
Automatic AI Calling Status now looks at every answer a call carries (Voice of AI keeps its extractions, e.g. "Duty Confirmation", under their
own names), and Output → "AI Calling Status from" offers each field of the last call by name. Redeploy ai-calling and ai-calling-webhook.

## Voice of AI recording + every field (v=20261205p)
Voice of AI gives the recording as a path (/recordings/x.mp3) read with the key: Recording URL now gets the ▶ Play link (played inside
ExcellCore). Agents → Output → columns lists every field the last call sent ("Also sent: ..."), so an answer under any name can be mapped;
Output → AI Calling Status from lists the last call's answers too. Edit → Save the Voice of AI settings once; redeploy ai-calling and
ai-calling-webhook.

## Which provider (v=20261205o)
When agents of more than one provider serve a column, the call popup and bulk AI calling show the provider with each agent
("Duty confirmation – Vocalis AI", "Duty confirmation – Voice of AI"); the result message names it too. Website only.

## Voice of AI calling (v=20261205n)
Calling providers → **+ Add Voice of AI**: API key (agl_sk_..., Settings → Developer), server https://voice.voiceofai.co.in/api/v1, calls per
minute (default 5). API (their OpenAPI spec): POST /calls {agentId, toNumber, fromNumber, engine: voiceofai, metadata}; GET /calls/{id}
(data: status, duration, transcript, aiSummary, recordingUrl, sentiment); GET /agents; GET /phone-numbers. Every ExcellCore value is sent as
metadata (all as text: Voice of AI refuses numbers there). Agents screen as for Vocalis (Load my agents / caller numbers, sheets / columns, Output, Output → columns). AI Calling Status: an
extraction call_outcome if the agent gives one, else the call status; AI Calling: the AI summary; Recording URL: recordingUrl. Results: add a
webhook in Voice of AI (events call.completed, call.failed) to the address in the Agents screen, or they are checked every minute; the call
is always read back with our key. Redeploy ai-calling and ai-calling-webhook (new: "a || b" paths and unwrap). No SQL.

## Recording stops when its window closes (v=20261205j)
Closing the recording window (×, Close, Esc, click outside) now stops the audio. Website only.

## Recording URL "true" fixed (039, v=20261205i)
Typing a number looks up earlier calls (025); for a Vocalis call it copied "true" into Recording URL. Now it gives that call's ▶ Play link (or
nothing for calls placed before v=20261205e). 039 also clears the "true" already in the sheets. Run supabase/sql_039_recording_link.sql.

## Table keeps its place (v=20261205h)
After typing a number (or any save, SeQRView / earlier-call look-up, live update) the sheet was drawn again and jumped back to the first
column. Now a redraw of the same screen keeps the table's scroll position (left / top) and the page position. Website only.

## Quick columns (038, v=20261205g)
Super Admin / Admin: **+ Column** on Operator, Exam day, Mock, TV Data Download Calling and OP / Guard / CSO List. Name, type (Text,
Dropdown with choices, Number, Date), all projects or only the current one, place after a column; on OP / Guard / CSO List typed by the
Vendor Manager or by PM / RM only (enforced by the database). Change or Remove from the same window (removing hides it; values stay).
Values live in the row's extra. AI calling Output → columns can fill them. Run supabase/sql_038_custom_columns.sql once; redeploy
ai-calling and ai-calling-webhook. Others see a new column after their next sign-in or Ctrl+F5.

## Vocalis recording in Recording URL (v=20261205f)
A Vocalis recording needs the API key, so Recording URL (and AI ETA URL) gets an ExcellCore link instead (<ExcellCore address>#rec=<call>),
shown in the sheet as a ▶ Play button. Opened from anywhere, the link plays the recording inside ExcellCore once signed in; it never plays for
someone outside. Written when Vocalis reports recording_available. Agents screen → Output → columns has a Recording row: choose the column (pre-set to Recording URL / AI ETA URL; once an agent's columns are saved, only where chosen). Redeploy ai-calling and ai-calling-webhook. No SQL.

## AI calling output -> columns (v=20261205d)
Agents screen → **Output → columns**: every field Vocalis sends back after a call - the agent's answers (extracted_data, e.g. operator_response,
reason) and the call's own fields (status, result bucket, wrap-up label, summary, duration, start time, numbers, transcript) - each with the
value of the agent's last call (Show the last call's output) or Vocalis' sample; choose the sheet column each fills, per sheet the agent calls.
Key and bookkeeping columns cannot be chosen. Redeploy ai-calling and ai-calling-webhook. No SQL.

## AI calling agent output (v=20261205c)
Agents screen → **Output** per agent: AI Calling Status from Automatic (the first answer the agent gathered that is, or maps to, a calling
status - works for any agent / provider without setup), a chosen answer of the agent (its outcome keys, as Vocalis lists them, with samples),
the wrap-up label (disposition) or the call status; and "When the answer is → calling status" rows (e.g. Haan aa raha hu → Going). The
calling status also fills Biometric Calling Status. Everything the agent gathers still goes to AI Calling. Each call remembers its agent.
Redeploy ai-calling and ai-calling-webhook. No SQL.

## AI calling agent variables (v=20261205a)
Agents screen → each agent shows its **Variables** as Vocalis lists them (GET /v1/agents: a map of name → sample value). For each, choose what
ExcellCore fills in: operator name, exam name, exam date, reporting time, exam time, shift, center name / address / code, city, state, designation,
service, project, the number called, or fixed text. A likely choice is pre-filled from the name. Only the agent's own variables are sent. An agent
with none declared in Vocalis is flagged. AI Calling Status takes the agent's call_outcome or operator_response (Going, Not going ...), then its disposition. Vocalis refuses a call that misses a variable the agent requires (missing_variables). Website only.

## AI calling agents: type of call, caller number, sheets / columns (v=20261204k)
Calling providers → Vocalis AI calling → **Agents**: one agent per type of call (e.g. Duty confirmation, Exam day ETA, Mock reminder). For each:
the Vocalis agent (Load my agents from Vocalis), the number it calls from (Load my caller numbers; empty = the account's default number),
and the sheets and number columns it calls (All number columns, or chosen columns). One agent can serve many sheets / columns, and a column can
have several agents: with one agent the call button and bulk AI calling use it; with several, the caller chooses one of the agents aligned to that
column (agents ticked for that very column first, then those with All number columns). Only the variables each agent defines are sent; missing
ones are listed when saving. Each agent has a Test call. The earlier single agent becomes "Duty confirmation" on every sheet when the Vocalis
settings are saved again. The server only accepts an agent aligned to that sheet / column. Redeploy ai-calling (and ai-calling-webhook)
from supabase/dashboard-functions. No SQL.

## Guard List and CSO List rights (037, v=20261204g)
The OP List rules now also apply to Guard List and CSO List. Guard List, PM / RM only: List Status, Candidate Login, Staff Login, Remarks,
AM Mapping, Experience/Fresher, Group Created, Mock Time / Remarks, Distribution Status, Other Remarks - Distribution, Training Time / Remarks,
CSR Consignee Name / Contact No., ADDRESS / WITH PIN CODE, PIN CODE, Ready for Dispatch, Docate Number, CSR Status, Handover Audit Date,
Max Guard List; H G Pending and All G Pending typed by VM (empty = calculated). CSO List, PM / RM only: CSO List Status, Candidate Login,
Staff Login, Remarks, RM Mapping, AM Mapping, Experience/Fresher, Group Created, Training Time / Remarks, CSR Status, Handover Audit Date,
Max CSO List Received; CSO Pending As per VM typed by VM; Age < 18 from Operator Calling. Fixed: CSO List Status, Max CSO List Received and
the RM's CSO rating were not saved for PM / RM. Run `supabase/sql_037_guard_cso_rights.sql` once (no function redeploy).

## Vocalis AI calling, OP List rights (036, v=20261204f)
Calling providers → "+ Add Vocalis AI (real AI calls)": API key, server, Agent ID. Calls POST /v1/calls (variables the agent defines);
results by the Vocalis webhook (call.completed, data.extracted) - ExcellCore then reads the call from Vocalis with the key - and by asking
every minute; 30 new calls a minute, the rest wait their turn (drain). Recording plays from Latest calls / Call log.
OP List: 21 columns PM / RM only (not VM); SUP / OP Pending As per VM typed by VM (empty = calculated); Age < 18 counted from Operator
Calling (SeQRView date of birth); Guard List Age Less Than 18 likewise. Center lists: call button on Vendor Name-Contact Number, not on VC Name.
Run `supabase/sql_036_oplist_vocalis.sql` once; redeploy ai-calling and ai-calling-webhook (dashboard-functions).

## Speed (035, v=20261204e)
Tested with 4 parallel exams (18,000 centers, Biometric + Frisking + CSO, 100k Operator Calling rows) and 100 users on a 2-core database:
ZM / VC OP List and Guard List no longer time out; the call status is read as the latest per center (view calling_log_latest);
tables are read first page alone, then 2, 4, 6 pages at a time. Run `supabase/sql_035_speed.sql` once (safe to run again).

## Database files (merged, v=20261204d)
The numbered SQL files are merged into four, in run order: `supabase/sql_001-010_base.sql`, `sql_011-020_people_access.sql`,
`sql_021-028_speed_calling.sql`, `sql_029-034_param_loginas_zmvc.sql`. Inside, each old file is a section marked `===== [NNN] =====`.
A database that already ran a part does not need it again. The whole of `sql_029-034_param_loginas_zmvc.sql` is safe to run again.

## ZM and VC logins (032, v=20261204a)
ZM (Zonal Manager) = the Vendor Manager login; VC (Vendor Coordinator) has the same screens and rights. Add them in PM/RM/AM DB
(tabs Zonal Managers / Vendor Coordinators) with their email; their first sign-in makes the login "ZM / VM / VC" automatically.
A ZM sees only centers in their states (ZM/VC DB → ZM–State, matched on the name); a VC only their cities (ZM/VC DB → VC Coordinators,
matched on name or mobile). OP List / Guard List rows follow the row's state / city. Other Vendor Manager logins keep full access.
Run `supabase/sql_029-034_param_loginas_zmvc.sql (part 032)` once (after 031).
033 (v=20261204b): ZM/VC DB has ZM Mobile + ZM Email and VC Email; whoever signs in with that email gets the ZM / VC login directly (no PM/RM/AM DB entry needed), even with a non-Innovatiview email. Run `supabase/sql_029-034_param_loginas_zmvc.sql (part 033)` once.

## Login as (031, v=20261203d)
Super Admin → Settings → Login as another user: click a name to open ExcellCore exactly as that person (menu, projects, centers,
columns, edits), for demos and testing. The database answers as that person (header x-view-as, honoured only for a Super Admin);
changes are saved as "<person> (via <Super Admin>)" and each Login as is in Login history. "Back to my login" in the orange bar ends it.
Run `supabase/sql_029-034_param_loginas_zmvc.sql (part 031)` once (after 030; run it again if an older file that redefines app_role / my_employee_id / who is re-run).

## Device master from PARAM (029 + 030, v=20261203c)
Replaces the Device Master Google Sheet and its Apps Scripts. Ops → Device master (Biometric) has tabs Centers (Center-CSR-Matching),
RM summary, Device shortfall, CSR status, Modality, Training & DD and MDM; filters, export to Excel, typed remark columns.
1. Run `supabase/sql_029-034_param_loginas_zmvc.sql (part 029)`, then `supabase/sql_029-034_param_loginas_zmvc.sql (part 030)`, in the SQL editor.
2. Edge Functions → new function `harry-sync`, paste `supabase/dashboard-functions/harry-sync.ts`, Verify JWT OFF. It uses the existing SYNC_TOKEN secret (only for the schedule) and SUPABASE_DB_URL (provided by Supabase): each PARAM report is streamed into the database with COPY and counted in SQL, so exam-size reports fit the function's limits.
3. Optional: PART 2 at the end of 029 (pg_cron + pg_net) wakes the function every 5 minutes; each project's own interval is set in Harry setup.
4. Device master → PARAM setup (Super Admin, Admin, the project's PM): add ES / TS rows with the Harry shift id and the token of that shift
   (or paste the Param tab rows), tick Current, Test, then Sync. Tokens stay on the server and are never shown again.
PARAM device counts also fill TV Data Download Calling (# Devices Data Download, # Devices Transaction Done, # Unique Bio Device, # Unique Aadhar Transaction).

## Code map: numbering - module - purpose
Every file starts with `[NN] MODULE - purpose`; its sections are numbered `[NN.n]`. Search for `[14.6]` to jump to a section.

| No. | File | Module - purpose |
|---|---|---|
| 01 | js/config.js | CONFIG - Supabase URL and publishable key |
| 02 | js/helpers.js | HELPERS - shared utilities, 10 digit mobile rule (02.2), safe file names (02.3), call popup (02.4) |
| 03 | js/sheet-tables.js | SHEET TABLES - which app field goes to which database column |
| 04 | js/roles.js | ROLES - what each role may see and change on screen |
| 05 | js/supabase-sync.js | SUPABASE SYNC - load and save |
| 06 | js/router.js | ROUTER - navigation and render() |
| 07 | js/views/dashboard.js | DASHBOARD - home page of each role |
| 08 | js/views/projects.js | PROJECTS - CRM Project ID (08.1), project form incl. day-wise shift timings, project page |
| 09 | js/views/vendor-upload.js | VENDOR UPLOAD - ZM / VM upload (Vendor Manager) |
| 10 | js/views/people.js | PEOPLE - Employees and Vendors screens |
| 11 | js/views/bulk-assign.js | BULK ASSIGN - employee upload, RM / AM popup |
| 12 | js/views/operations-team.js | OPERATIONS TEAM - Reports / Settings, PM view |
| 13 | js/views/center-list.js | CENTER LIST - Bio / Frisking / CSO center lists, Vendor DB (with Email ID), ZM / VC DB |
| 14 | js/views/operations.js | OPERATIONS - Operator, Mock, TV Data Download, Exam day calling |
| 15 | js/views/stats.js | STATS - Quick links |
| 16 | js/shell.js | SHELL - sidebar, search, Google sign-in |
| 17 | js/views/people-db.js | PEOPLE DB - services, PM / RM / AM DB, project bulk upload |
| 18 | js/views/guard-op-list.js | GUARD / OP LIST - dropdowns and edit rights (18.2), screen (18.3) |
| 19 | js/sheet-compile.js | SHEET COMPILE - calculated columns to the database |
| 20 | js/bulk-data.js | BULK DATA - Opsview / AI / Training video upload (Admin) |
| 21 | js/table-filters.js | TABLE FILTERS - a filter on every other table |
| 22 | js/col-view.js | COLUMN VIEW - Columns button on every sheet, special-login sheet / column access |
| 23 | js/special-logins.js | SPECIAL LOGINS - list and add / edit screen |
| 24 | js/recycle-bin.js | RECYCLE BIN - deleted data and restore |
| 26 | js/ai-calling.js | AI CALLING - providers screen, call buttons, bulk calls, results |
| 27 | js/sheet-upload.js | SHEET BULK UPLOAD - template + upload on every calling sheet, Guard List, OP List |
| 28 | js/data-safety.js | DATA SAFETY - not saved list, cell history, row files, duplicates, data health, backups screen |
| 29 | js/live.js | LIVE UPDATES - changes by others, conflicts, offline status |
| 30 | js/users.js | FOR USERS - My day, alerts bell, saved views, field view, login history, help |
| 31 | js/call-log.js | CALL LOG - every call with search, filters, export |
| 33 | js/login-as.js | LOGIN AS - Super Admin works as another person (Settings) |
| 32 | js/views/device-master.js | DEVICE MASTER - Harry (Trustview) figures per date / shift / center, Harry setup, MDM |
| 25 | js/main.js | MAIN - start-up |
| C1-C5 | css/tokens, base, layout, components, login | design |
| 001-036 | supabase/sql_*.sql | database: 6 files (parts 001-010, 011-020, 021-028, 029-034, 035, 036), run in that order; each part is marked ===== [NNN] ===== |

## Project ID, timings, mobile numbers (app)
* **CRM Project ID** = the Service Project Code up to and including its date segment (DDMMYY): `UPESSC/ASST-PROF-STAFF/191126/BIOMETRIC/IIL` -> `UPESSC/ASST-PROF-STAFF/191126`.
  Every service of the exam must give the same ID; a second project with that ID is refused (add the service to the existing project instead).
  The ID of an existing project never changes; older projects keep their earlier ID.
* **Shift timings**: tick *Different shift timings on different days* to enter shifts x exam dates; untick to enter one set per shift.
* **Mobile numbers** (operator / SeqView / mock person numbers, CSR consignee contact, people lists, operator upload): 10 digits starting 6-9; +91 / 0 in front is dropped.
* **Call popup**: a cell with several "Name-Number" entries (Exam day: Opr Name & No, Bio / FRI / JCO Name & No, Supervisor ...) has a phone button listing every number with a Call button.

## Guard List / OP List columns and who edits them (015)
| Column | Values | Edited by (besides Super Admin / Admin) |
|---|---|---|
| Operator List Status / List Status | Sharing, Not Sure, Received, Partial received, Only Supervisor Received, Not Connected, Payment Issue, Mail not received, Wrong Number, Denied to work | PM, RM |
| Candidate Login, Staff Login | Shared / Not Shared | PM, RM |
| Remarks, Mock Time / Remarks, Device distribution Remarks, Training Time / Remarks, CSR Consignee Name, Address, Docket Number | free text | PM, RM |
| Experience/Fresher | Experience / Fresher | PM, RM |
| Group Created | Created by vendor, Not Created by vendor, AM Created (Team not added by Vendor), AM created (Team added), Other | PM, RM |
| Mock Date, Training date | calendar | PM, RM |
| Device Distribution / Distribution Status | Distribution done to supervisor, Partial done, Distribution done (Op & SUP), Distribution Pending, On Going, Other, Material Not Delivered | PM, RM |
| CSR Consignee Contact No. / PIN CODE | 10 digit mobile / 6 digit PIN | PM, RM |
| Ready for Dispatch | Yes / No | PM, RM |
| Manpower details received on time, Replacement provided, Mock Rating, Manpower training done, Unique OP profiles / Center | 1-5 | RM (his own rows) |
| Device Damages / Losses / delays | 1-5 | SCM Team (a special login) |
| Over all Rating | 1-5 | PM |
| PM Name | the service's PMs (when it has more than one) | an allotted PM of that service |
| Vendor Email | looked up from the Vendor DB (Email ID) | - |

Vendor Manager keeps editing the other typed columns; an RM edits only rows that hold his centers. The database enforces the same (col_guard).
Every sheet has a **Columns** button: each person ticks the columns they need (saved in that browser); Export to Excel follows it.

## Special logins (015)
Super Admin / Admin: **Others > Special logins**. Name, Google email (any domain), title, then rows of Sheets (one, several, All) + Columns (one, several, All) + View / Edit.
A special login sees every project. Center lists are view only. Choosing the title *SCM Team* fills in: view Guard List and OP List, edit Device Damages / Losses / delays.

## Where deleted data goes (015)
* Before 015: projects, centers, assignments, people, vendors and master data were kept whole in `audit_log` (Super Admin); calling-sheet rows left only a "deleted" line in `change_log`, without their values.
* From 015: every deleted row of every table (sheets included) is copied whole into `deleted_rows`. Older deletions found in `audit_log` are copied there too.
* Super Admin: **Others > Recycle bin** lists each delete (a project with its centers and sheet rows is one entry) and **Restore** puts it back.
* A value that was only cleared (not deleted) is in the change log (`activity_log`: previous -> new value).

## 016 (one-time): Operator Calling values lost at sign-in
Before v=20261128f the app moved every typed Operator Calling row to a wrong key at sign-in and deleted it (the calculated-columns save
then re-created it empty). Fixed in js/views/operations.js (migrateOpc). `supabase/sql_011-020_people_access.sql (part 016)` fills the empty values back
from the Recycle bin (step 1 previews, step 2 applies; values typed since are never overwritten; safe to run twice).


## Operator number = look-up of earlier calls (025, v=20261201l)
- When a row gets a number (typed, uploaded, changed), its Biometric Calling Status, AI Calling Status, AI Calling and Recording URL come
  from earlier calls to that number at the same project, service and center (other rows' statuses, AI / click to call results).
  Several found: the most positive wins (Going, Going to Different Center, No. Not available but confirmed, Doesn't Know Where to Go,
  Language Barrier, Denied to work, Wrong Number, Switch off, Not Connected); same rank: the latest. None found: empty.
- SQL Editor: run `supabase/sql_021-028_speed_calling.sql (part 025)` (after 024; it replaces 024's trigger).

## Number changed = results cleared (024, v=20261201k)
- Changing or removing a row's Biometric Operator Number (on screen, either upload, or anywhere else) clears that row's Biometric
  Calling Status, AI Calling Status, AI Calling, Recording URL and SeQRView values; the new number is looked up again.
- An AI call result that arrives after the number was changed is not written (Latest calls notes why).
- SQL Editor: run `supabase/sql_021-028_speed_calling.sql (part 024)`. Redeploy `ai-calling` and `ai-calling-webhook` (supabase/dashboard-functions).
- Bolna: the result is the agent's extracted `call_outcome` (Going / Not Going / ...) in Biometric Calling Status words.

## Real click to call through Exotel (v=20261201g, no SQL)
- Calling providers → "+ Add Exotel (real click to call)": account SID, API key, API token, ExoPhone, region. Your phone rings first,
  then the number is connected; status and recording come back into the sheet. Your own mobile must be in the PM / RM / AM DB.
- Templates can now URL-encode a value: `{{callback_url|url}}` (needed for form-field providers). **Redeploy `ai-calling`** for this.

## Real AI calls through Bolna (v=20261201f, no SQL)
- Calling providers → "+ Add Bolna (real calls)": enter the Bolna API key and Agent ID (bolna.ai). The key is stored on the server only.
- Paste the webhook address it shows into the Bolna agent ("Push all execution data to webhook"). Status while calling (Calling... /
  Ringing... / On call...) and the result (Call completed / Not Connected / Busy ..., recording link, extracted answers) land in the sheet.
- Needs `ai-calling` and `ai-calling-webhook` deployed. Calls use the Bolna wallet; TRAI / DND rules apply.

## Demo calling provider (v=20261201e, no SQL)
- Deploy once: `supabase functions deploy demo-call-provider --no-verify-jwt` (also deploy `ai-calling` and `ai-calling-webhook` if not done).
- Calling providers → "+ Add demo provider (free, for testing)" adds "Demo AI caller (test)" and "Demo click to call (test)".
  They place NO real calls; 5-15 s after a call the result is posted to the webhook like a real provider and lands in the sheet.
- Result by the last digit of the number: 0-4 Going (+ ETA answer, test recording), 5 Not Connected, 6 Switch off, 7 Denied to work,
  8 Wrong Number, 9 random. Results are only posted to this project's own webhook. Switch the demos off before going live.

## Fast access rules (023, v=20261201d)
- **SQL Editor:** run `supabase/sql_021-028_speed_calling.sql (part 023)` after 022. The per-row access checks of 022 made one project's sheets take
  ~30 s to read for an RM / AM (the database gave up, "could not load"). 023 works out each person's centers once per request:
  the same project now reads in ~0.03 s, with exactly the same rows visible to each role.
- When a project's sheets cannot be read, the screen says why and offers "Try again" (instead of loading for ever).

## RM / AM per service (022, v=20261201c)
- **SQL Editor:** run `supabase/sql_021-028_speed_calling.sql (part 022)` (after 021).
- A center's Biometric, Frisking and CSO RM / AM are chosen separately (Operator Calling of each service, its RM Name / AM Name).
  The Project Manager stays per project. Existing assignments were copied to every service of their project, so nothing changes until
  someone picks a different RM / AM for a service.
- An RM / AM sees and edits only the services they are RM / AM of (the Frisking RM of a center does not see its Biometric sheets).
  The CSO RM / AM also sees the Bio Center List, as CSO centers come from it. Exam day shows Bio RM, FRI RM and JCO RM separately;
  reports by RM, the Guard List (Frisking RM) and the OP List (Biometric RM) use the RM of their own service.

## December 1 round (021, v=20261201a)
**Setup**
1. SQL Editor: run `supabase/sql_021-028_speed_calling.sql (part 021)`.
2. Deploy two functions and set their secrets:
   ```
   supabase functions deploy daily-backup --no-verify-jwt
   supabase functions deploy daily-alerts --no-verify-jwt
   supabase functions deploy seqrview-lookup
   supabase secrets set BACKUP_TOKEN=<long random text> RESEND_API_KEY=<resend.com key> ALERT_FROM="ExcellCore <alerts@your-domain>"
   ```
3. Database → Extensions: switch on `pg_cron` and `pg_net`, then in the SQL Editor (put your project ref and the same token):
   ```sql
   select cron.schedule('excellcore-backup', '0 20 * * *', $$ select net.http_post(url := 'https://<ref>.supabase.co/functions/v1/daily-backup', headers := '{"x-backup-token":"<TOKEN>","Content-Type":"application/json"}'::jsonb, body := '{}'::jsonb) $$);   -- 01:30 IST
   select cron.schedule('excellcore-alerts', '30 1 * * *', $$ select net.http_post(url := 'https://<ref>.supabase.co/functions/v1/daily-alerts', headers := '{"x-backup-token":"<TOKEN>","Content-Type":"application/json"}'::jsonb, body := '{}'::jsonb) $$);   -- 07:00 IST
   ```
   The clean-up job (`cleanup_old_data`, 03:00 IST) is scheduled by 021 itself once pg_cron is on.

**Saving (the lost 5,300 operators)** - a batch the database refused used to fail as a whole (400 rows), the rest of the upload was
skipped, and a refresh lost it. Now: batches of 200; a refused batch is split until the refused rows are found and everything else is
saved; refused rows are listed (red status at the top → reason, Download, Retry, Discard); every unsaved row is kept in the browser
(IndexedDB) and put back after a refresh or a crash; the browser asks before closing while anything is unsaved. Upload messages now say
"being saved" - the status at the top says when it is really saved. The usual reason for refusal: an RM / AM uploading centers that are
not assigned to them, or a Project Manager not on that project.

**Fixes** - RM Name lists Sr AMs (any spelling: Sr AM, Sr. AM, Senior Area Manager), marked "(Sr AM)"; also in AM Name. Designation is
automatic: OP 1 Supervisor, then Operator 1, 2 ...; on Frisking: Head Guard, Male Guard 1 ..., Female Guard 1 ..., Baggage/ Crowd Guard.
Reports count SeQRView **onboarded** only when the stage is PROFILE_COMPLETED (it counted every number found before); a number no longer
found loses its old SeQRView values; "Check all in SeQRView" on Operator Calling checks every operator, not only the page on screen.

**Data safety** - right-click a cell: its history (who, when, from, to) or the row's files (photos, dockets, recordings; Storage bucket
"files"). Same number on two rows of one date is marked red with a "Same number twice" list. Data health (Others): what is missing per
center. Backups (Super Admin): daily copy of every table for 30 days, download, put one project's sheet back.

**Speed and storage** - at sign-in only the project last opened is read; the others follow in the background (archived ones only when
opened). Sign-in in the test with 5 projects × 500 centers: 9.0 s → 4.1 s. Changes by others appear within ~2 s ("● live"); when both
changed the same row, different fields are merged and the same field is asked about ("edited by someone else"). Offline: keep working,
changes are sent when back online. Status "Archived" hides a project from the list and makes it read only. Old Recycle bin entries
(90 days), call logs (180), change history (1 year) and login history (180) are removed nightly.

**For users** - My day (exams in the next 2 days, what is open), alerts bell + daily e-mail, saved views (sheet + filters + columns),
field view of Operator Calling on phones (big call buttons, only the field columns), Login history with "sign out everywhere"
(Super Admin), and "?" on each sheet explaining every column, who may change it and what it accepts.

## Before publishing the code (020)
- `js/config.js` holds only the Supabase URL and the **publishable** key; both are public by design. Row Level Security protects the data.
- Secrets live only in Supabase (Edge Function secrets: `SEQRVIEW_API_KEY`, `SYNC_TOKEN`, `BACKUP_TOKEN`, provider keys in `call_provider_secrets`). Never commit a `.env`.
- `seqrview-lookup` now answers only a signed-in user with an active role (it returned operators' names and ages to anyone holding the
  public key before). **Redeploy it:** `supabase functions deploy seqrview-lookup`.
- **SQL Editor:** run `supabase/sql_011-020_people_access.sql (part 020)` (an internal function can no longer be called from outside).

## Guard center list format, CSO from the Bio list (v=20261130h, no SQL)
- **Frisking (Guard) Center List** follows the guard sheet: group titles DECCAN / For Vendor / Material Count, then each exam date over
  Male, Female, Baggage/ Crowd, Total (dates as 01-Dec-26), after Project Code, Max Male, Max Female, Max All Day. Total Candidate = candidates of
  the busiest exam date. The Male:Female split per date is at the end. The export has the same two heading rows.
  The **template** has exactly these columns and headings. On upload, Male / Female / Baggage/ Crowd / Total typed under a date are used as given;
  blank ones are calculated from the ratio and the split. Max Male / Max Female / Max All Day always follow the date columns.
- **CSO has no center list of its own** when the project also has Biometric. The Bio Center List gets JCO ZM, JCO Vendor Code, Check,
  JCO Vendor Name, JCO Vendor Name-Contact Number (on screen, upload, allocation upload/template). CSO calling sheets and Exam day use
  the Bio centers with the JCO vendor and ZM. A project with CSO but no Biometric keeps its own CSO list.

## Vendor Coordinator, call buttons, transport, reaching time, SeQRView (019, v=20261130e)
- **SQL Editor:** run `supabase/sql_011-020_people_access.sql (part 019)` (new table `vc_coordinators`; everyone reads, Super Admin / Admin write).
- **VC = Vendor Coordinator, by location** ([12.7]): ZM/VC DB has a "Vendor Coordinator (VC) - location wise" list (State, City, VC Name, VC Mobile;
  City empty = rest of the state). The VC Name on the center lists, Mock / Exam day Calling and the OP List comes from it, not from the Vendor DB.
  Super Admin, Admin and Vendor Manager can give a center another coordinator on the center list. The old "VC List" is now "VC Code list".
- **Call buttons** on City Head (center list) and on the Vendor Coordinator.
- **Mode of Transport** (Operator Calling): dropdown Self / Public / Arranged by Vendor. Older typed values still show until changed.
- **Reaching Time on Exam / on Mock**: must be a time; 8:30, 0830, 8:30 pm, 20:30 are saved as HH:MM (24 hour). Same check in the bulk upload.
- **SeQRView** ([14.6]): looked up with the Biometric Operator Number first; only if that is not found, with the SeQRView Number of the same row.
  "Not in SeQRView" shows only after both were checked.

## December round (018, v=20261130d)
- **SQL Editor:** run `supabase/sql_011-020_people_access.sql (part 018)` (adds `set_city_head`, used when an RM edits a City Head).
- **Allotment Ratio:** asked only for the services ticked (Biometric, Frisking, Baggage) and required for each of them; project details show
  only the ratios of the project's own services. The project bulk upload skips a row whose ticked service has no ratio.
- **District Count** in project details and in the project bulk upload.
- **Employees, Vendors, Vendor DB, ZM/VC DB, PM/RM/AM DB:** open to every role, with a search box (name, employee ID / code, mobile, email).
  Only Super Admin and Admin add, edit, delete or upload there (the Vendor Manager's project vendor upload is unchanged).
- **Material Calculation** removed from Settings.
- **Bulk upload on every sheet** ([27]): Operator / Mock / TV Data Download / Exam day Calling, Guard List, OP List. The template holds the rows in the
  current filter and only the columns the login may edit; rows are matched by Center Code (+ Exam Date, OP #) or State + City + VC Code;
  empty cells are left alone; dropdowns, mobile, PIN and dates are checked; Admin-only data keeps its own upload.
- **City Head** is kept as `Name-Mobile` (two boxes on screen, 10 digit mobile rule). Super Admin, Admin and Vendor Manager edit it on every center;
  an RM on the centers where he is the RM (saved through `set_city_head`, which changes nothing else). The allocation upload takes
  `City Head` and `City Head Number`.

## AI calling and click-to-call (017)

### Set up once
1. **SQL Editor:** run `supabase/sql_011-020_people_access.sql (part 017)`.
2. **Server functions** (Supabase CLI, from the project folder):
   ```
   supabase functions deploy ai-calling
   supabase functions deploy ai-calling-webhook --no-verify-jwt
   ```
   `--no-verify-jwt` is needed for the webhook only: the provider has no portal login, so the webhook checks its own token instead.
   No extra secrets are needed: the functions use the project's built-in SUPABASE_URL / keys. Provider keys are saved from the portal.
3. **Portal (Super Admin):** Others > **Calling providers** > Add provider:
   * Name, kind (AI calling / Click to call), sheets it may be used on, the provider's key (stored on the server only, never shown again).
   * **1. Send a call:** the provider's address, headers and body, with `{{...}}` values filled per call
     (`{{number}}`, `{{number_e164}}`, `{{name}}`, `{{center_code}}`, `{{center_name}}`, `{{exam_date}}`, `{{shift}}`, `{{call_ref}}`, `{{callback_url}}`, `{{secret}}` ...).
     Batch providers: put `"{{calls}}"` in the body and fill "One call in a batch".
     "Call id in the reply": where the provider returns its call id (`data.call_id`; batch `data.calls[].id`).
   * **2. Format:** if the provider can list the fields it needs, enter that address, press **Fetch format**, then **Fill the body from the format** and check each value.
   * **3. Results (webhook):** copy the webhook address into the provider's settings. Tell the portal where each value is in the provider's message:
     status -> AI Calling Status / AI ETA Status, recording -> Recording URL / AI ETA URL, answer -> AI Calling / AI ETA S1 or S2,
     confirmation -> AI Principal Confirmation. "Status words" translates the provider's words (`completed = Connected`).
   * **4. Try it:** send a test call to your own number before saving.

### Example (a typical AI voice-bot API; use your provider's real names)
| Setting | Value |
|---|---|
| Address | `https://api.provider.com/v1/call` |
| Headers | `{"Authorization": "Bearer {{secret}}"}` |
| Body | `{"agent_id": "abc123", "recipient_phone_number": "{{number_e164}}", "user_data": {"name": "{{name}}", "center": "{{center_name}}", "exam_date": "{{exam_date}}", "call_ref": "{{call_ref}}"}, "webhook_url": "{{callback_url}}"}` |
| Call id in the reply | `call_id` |
| Our call reference at | `user_data.call_ref` |
| Status / Recording / Answer at | `status` / `recording_url` / `extracted_data.eta` |
| Call has ended when status is | `completed, failed, no-answer` |

### Using it
* **One number:** the phone button next to a number (Operator Calling, Exam day, Mock, TV Data Download) shows Call / **AI call** / **Click to call**.
  Click to call rings the signed-in person's mobile (from the PM / RM / AM DB) first.
* **Bulk:** **AI calling** on the sheet's toolbar calls every row that matches the current filters (all pages), up to 2,000 at a time,
  with a preview first. Choose the number column; on Exam day choose the shift whose ETA is asked.
* **Who:** single calls: Super Admin, Admin, PM, RM, AM. Bulk: Super Admin, Admin, PM, RM. Everyone only for centers they can see.
* **Results** are written into the AI columns by the webhook, and appear on the sheet while calls run (checked every 20 seconds).
  Super Admin: Calling providers > Latest calls shows every call, its result or its error.
* The portal never sends an older AI value back over a newer webhook result; the Admin bulk upload of AI data still works.
