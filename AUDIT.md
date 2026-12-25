# Marketista feature audit

**25 December 2026 · Application and production review**

The review covers the dashboard, access controls, Facebook intake, booking, billing, automation, storage and deployment. Local tests use synthetic contacts and mocked providers. Production checks used the Head sign-in, provider settings and database metadata. No test contacts, appointments or receipts were added to production.

## Production findings

| Priority | Finding | Operational impact |
|---|---|---|
| High | Three Pages are connected. The Meta app routes Page events to Messengerbook and GoMarketista has no verified Page subscriptions. | Live Messenger leads cannot be confirmed here. Changing the callback would affect other users of the Meta app. Approve a cutover or connect a dedicated app before subscribing and testing each Page. |
| High | The last scheduler update was over an hour old. Neither pg_cron nor pg_net was installed on the operations database. | Background offer rotation, reminders and timed cleanup can stall. Settings now flags a delay over 110 seconds. See the [scheduler setup](README.md#schedule-reminders-and-follow-ups). |
| High | Only the Head has a workspace account. | No staff can take bookings and no independent Team Leader can review Head receipts. Add verified accounts, assign Pages, then set working dates and meeting links. |
| Medium | Receipt encryption is configured. Automatic image expiry is off. | Set a retention period before uploading receipts if automatic deletion is desired. Changing the setting only affects new submissions. |
| Checked | One operations database and one contact shard responded. Their private schemas and tables had no usage or read grants for anonymous or authenticated API roles. No pending shard writes were found. | The server enforces workspace access. The private tables rely on database privileges and have row-level security disabled. Restore and failover remain untested in production. |

## Corrections in this review

- **Moving a Page** to a different team removes previous grants. Moving it back requires fresh assignments. The Head's member editor detects changes to Page grants made while the form was open. A stale suspension dialog cannot reverse a newer decision.
- **Team Leaders with partial access** receive availability without personal meeting links, email, breaks or suspension reasons. Public booking responses stop returning a host's meeting link when that host loses Page access, including during a meeting.
- **The Inbox** opens a manual lead on its destination Page. A newer message arriving during refresh keeps the current thread and draft in place. Pending sends disable the composer. An expired sign-in during a write returns to login.
- **Expired offers** now trigger an immediate dispatch check when a customer opens their booking. Existing send permissions still apply to any resulting reschedule notice.
- **Input validation** rejects invalid request shapes, fractional slot intervals and malformed calendar dates. Manual spend edits replace the Meta attribution. Package prices and ad budgets accept centavos.
- **The test environment** now uses jsdom 29.1.1 and parse5 8.1.1, the patched release listed in the [GitHub advisory](https://github.com/advisories/GHSA-wp8c-jm64-5g84).

## Release decision

**Suitable for local demonstration and controlled testing with synthetic data. Hold the production rollout.** Before accepting actual client records, complete the provider checks and privacy work below. Before a large rollout, paginate the remaining dashboard history and reduce the work performed under the shared database lock and test the resulting architecture under load.

## Remaining work by priority

1. **Before real customer data** complete identity checks for changes to a meeting, edge rate limits and shared-network checks, malware scanning, key recovery, backup restoration and deletion procedures. The demo is for fabricated records only.
2. **Before real Messenger sends** verify the actual Page, ad referral, permissions, template consent and messaging window. Validate Supabase authentication, storage connectivity and Vercel scheduling in a restricted preview. Evaluate Taglish quality with the configured models and check the mobile booking journey inside Messenger.
3. **Before high traffic** paginate dashboards and split large scheduler batches, remove the single shared workspace writer as a bottleneck, test distributed concurrency and rehearse database migration and failover. A multi-shard webhook batch still depends on every shard touched by that batch.
4. **Remaining product features** include an automatic waiting list invitation with explicit messaging eligibility, separate analytics for repeat revenue by campaign and a dashboard for unresolved questions. Preferred-time requests currently notify staff when a time opens. Quiz reporting measures pauses after a question is returned.

## Verification and reproducibility

**Local results on Windows with Node 22.14.0**

ESLint passed with zero warnings. All 86 tests passed with none skipped. The production Vite build succeeded. Both the full npm audit and the production dependency audit reported zero known vulnerabilities.

The isolated demo returned HTTP 200 for the dashboard, booking page, configuration and workspace API with 60 synthetic contacts. Eight new regression cases cover Page changes, privacy, scheduling, invalid requests, spend and Inbox behavior.

Node reports experimental SQLite support on this version. The local database tests are separate from the production PostgreSQL checks.

- `npm.cmd ci` installs the pinned dependency tree. Stop any server using the same node_modules directory first.
- `npm.cmd run lint` runs ESLint across the client, API, server, tests and shared code. Errors and warnings both fail the check.
- `npm.cmd test` creates disposable local fixtures. It does not point at a configured production database.
- `npm.cmd run build` compiles the Vite frontend. `npm.cmd run check` runs lint, tests and build in sequence. A Vite build alone never proves serverless deployment.
- `npm.cmd audit` checks the installed dependency tree against the registry advisory database. A clean result does not certify the entire application.

| Evidence | What it establishes | What is outside this test |
|---|---|---|
| [Workspace tests](tests/workspace.test.js) | API requests over loopback, two SQLite contact files, local roles, data isolation, duplicate reservations, verified receipts, freshness, reminders, ad windows and server-side React rendering | Real Page accounts, actual receipt validity and live gateway billing |
| [React form tests](tests/forms.test.js) | Mounted React components in a simulated DOM submit to the actual local HTTP handler. Exercises lead creation, skipped answers, booking, host confirmation, RSVP, adding a Page and staff, saving spend, availability, breaks, timing, knowledge settings and joining and leaving a waiting list | Pixel layout, external navigation, Messenger in-app webview and device-specific behavior |
| [Hosted-path test](tests/hosted.test.js) | Three disposable PGlite databases, one operations store and two contact shards. Exercises schema creation twice, reconnect, database swaps and count changes, real PostgreSQL wire client, signed events, deduplication, Page-specific outbound messages and cron authorization | Remote TLS, Supabase pooler and Auth, Vercel execution limits, Meta approval and delivery. External services are simulated. |
| [Sharding tests](tests/sharding.test.js) | Reads physical SQLite rows, checks stable placement after restart, competes for one calendar slot over HTTP, interrupts a contact write and restores it, tests missing records, misplacement, an event during recovery and a timed job with an unrelated shard unavailable | Live database outages, multiple serverless instances, replicated PostgreSQL failover, realistic sustained load and online redistribution |
| [Access tests](tests/access.test.js) | Page and owner reads with an unrelated shard unavailable, profile edits, grant revocation, restart, index migration and missing rows, invalid link limits and cleanup | Production identity provider, proxy behavior, distributed load and cross-region failure |
| [Lifecycle tests](tests/lifecycle.test.js) | Protected replacements, host suspension, breaks, waiting list expiry, quiz pauses, repeat sales, reversals, delivery review and separate webhook requests | Actual Messenger delivery, multi-instance delays and provider admission controls |
| [Regression tests](tests/regression.test.js) | Cross-team revocation, edits racing chat, overnight deadlines, buffers, no-shows, suppression, buyer chronology, model routing, evidence and stale drafts | Actual model quality, high concurrency, billing and failover |
| [Privacy tests](tests/privacy.test.js) | Targeted contact lookup and throttling, image decoding and metadata stripping, receipt authentication, expiry, deletion and revenue retention | Production key management, full malware detection, real receipts, device security and backup deletion |

## Business rules checked across features

| Situation | Expected behavior in this build |
|---|---|
| Several messages arrive together | Sort the accepted batch by time. Wait one second and check the latest stored revision across webhook calls. Combine up to five consecutive inbound messages in a two-second span. Check again after generation. Handoff or opt-out cancels a pending answer. |
| A late opt-out arrives after an inquiry | For a known sender on the same Page, stop messages and clear jobs. A stale event does not import the text, create a new customer or extend the send window. |
| A staff member loses access after queuing a reply | Check the sender's account, Page, team and ownership again before dispatch. Drop a stale draft when catalog content changes. |
| A customer misses a meeting | Check quiet hours, pending or verified payments, conversation status, cooldown, uncertain sends and seven-day limits. Suppress a blocked invitation and log the decision. Keep approved appointment updates separate from sales prompts. |
| A host is working tomorrow but has no open time | The team view checks actual slots, notice, daily limits and bookings across Pages. A promotion to Team Leader clears automatic rotation until the leader opts in. |
| A host offer expires | Try another eligible host at that time. If no one can accept a change, restore the original confirmed time if still covered. Otherwise remove the owner and ask for another time. The original host sees a time-only hold if ownership changed. |
| Meeting length changes while someone is booking | The current client includes the displayed duration at checkout. A changed duration requires a refresh. Existing reservations retain their original interval and buffer. Marking attendance early does not free the remaining interval. |
| Staff and the assistant edit a profile | An AI update to missing fields increments the profile revision. A staff member may clear a wrong answer. The quiz can ask for the missing field on a subsequent visit. |
| A receipt is disputed | A pending or verified current-sale receipt prevents marking a lead lost. Rejecting or reversing a current-sale receipt pauses automation for human review. Reversal preserves the original approval record. An opt-out stays in force. |
| A customer changes dates after confirmation | Count one first confirmation per lead across the overview and daily Page target. The bell flags completed meetings without attendance, failed delivery and uncertain sends for review. |

### Operational limits and decisions

- A returning contact stays on the same Page and shard. Staff deliberately start a new sale after closing a loss, meeting or payment. The current pipeline, AI context and receipt checks use that sale. The acquisition report counts each person once per Page and includes all verified cash. Messages arriving before a manual transition remain in the previous conversation context.
- A submitting Head needs an authorized Team Leader to review a receipt and any later reversal request. Reassign a reviewer if that person loses access. Ordinary reversals remain Head decisions. Reviewers cannot approve their own submissions.
- A person always has the same meeting URL. Even after the booking page stops showing it, external copies can still work. Use the meeting provider's admission controls.
- A delivery issue stays in the inbox until reviewed. Unknown sends require a manual Messenger check. Recording a review never resends. A successful provider response does not establish that the customer read the message.
- A brief delay combines quick messages across requests. Messages arriving after a reply has already been dispatched may trigger a second answer. The system deliberately avoids replaying old chat after a restart.
- Changing Page hours can make a pending offer ineligible. Confirmed meetings survive normal schedule changes. The customer must still rely on staff to resolve an unattended meeting if no outcome is recorded.

## Sharding and recovery results

| Local scenario | Observed result |
|---|---|
| 512 sender IDs on each of two Pages followed by the same batch again | 1,024 distinct contacts, split 534 and 490. All rows matched the expected database and each contained one incoming message. Counts persisted after reconnect. |
| 20 simultaneous requests to one HTTP server for the same host and time across two Pages | One pending reservation and 19 HTTP 409 conflicts. A pending reservation still requires host acceptance. |
| Inactive shard has an unexpected storage identity | A due retry expired on the healthy shard. A future job on the affected shard remained scheduled. Staff and Team Leader dashboards and a Head’s filtered Page view worked for customers on the healthy shard. The Head’s full dashboard rejected the identity mismatch. |
| Contact database refuses a write after the central booking commits | The time stayed held. A targeted lookup and an inquiry on the other shard succeeded. A full read failed as intended. After reconnect, the original retry returned the same reservation with one notification record. |
| Reordered, duplicate, reduced or reused database configuration | The SQL integration test rejected each invalid configuration. Restoring the original order restored the booking lookup. |
| Missing contact, wrong shard or changed storage identity | The affected operation failed. A subsequent inbound message could not recreate a known missing contact as a new one. |
| Existing demo before and after the change | All 60 sample contact keys retained the same placement. The per-shard counts of 33 and 27 matched the counts from the operations record. |

These checks exercise correctness on one machine. They do not establish a production throughput figure. Version 1 fixes the original mapping across 4,096 buckets. Adding shards still needs an explicit migration. Protect the operations database and its backups because the pending write batches temporarily contain full contact data.

## Corrections made during the audit

- Added hosted booking secrets, hashed link lookup and a replacement management URL after booking or rescheduling. The submitting browser has a ten-minute recovery window for a lost response. An old URL alone fails. Server-side rotation revokes the recovery key.
- A new slot can replace a customer's own slot on a day when the host is at capacity. Another customer cannot use the same capacity. The server rejects outdated changes, blocks cancellation at start time and stops returning the host link at the scheduled end.
- Added image decoding, metadata removal, hosted encryption, access logging and optional expiry for new receipts. A corrupt PNG with a valid header and trailer is now a regression fixture. The retained evidence is a re-encoded copy. Original bytes are discarded.

- Removed unused imports and variables, combined duplicated imports and corrected React polling and receipt retrieval dependencies. Delayed responses no longer replace newer booking page responses.
- Restricted client reads and writes to the current Page team and grants. A team change removes the previous team's access. A partially authorized leader cannot change a cross-Page staff member's schedule or suspension.
- Added profile revision checks. An old editor cannot silently replace a newer chat correction. Explicit package choice changes now supersede old preferences. Tied interest remains undecided.
- Kept the first confirmation time when reassigning an accepted appointment. The most recent acceptance controls reminder spacing. Preserved transaction time precision to reduce same-minute misclassification.
- Changed the overview to count first confirmations instead of counting every reservation attempt. Removed already-ended meetings from upcoming appointments. Spend coverage now appears per ad. Missing days suppress cost per buyer and ROAS.
- Tightened receipt size, format, file signature and currency checks. Added validation for meeting links, reminder counts, duplicate packages, malformed JSON and invalid webhook envelopes.
- Added final checks for expired sales nudges, pending receipts, superseded automated replies and meeting reminders after start time. Excluded unsent drafts from chat context and discard generated replies when the catalog or meeting version changes.
- Added a Taglish follow-up for people who open the booking page and leave before starting the quiz. A second visit does not queue another prompt. Starting the quiz replaces this prompt with a reminder based on the last interaction.
- The scheduler indexes the next due follow-up, retry expiry or waiting list expiry for each contact alongside the contact update. Each tick loads those due contacts and all active meeting contacts. Rebuilding the index requires one full read. The index does not import old Facebook messages.
- A local HTTP check exercised all six demo profiles. Each Staff account received only its assigned contacts. Booking and payment rows referred to visible customers, raw sender IDs and retry keys were absent, and an unknown profile received HTTP 403. The two Page filters were checked against the corresponding visible contact, meeting, receipt and spend IDs for each of the six profiles.

## Feature-by-feature review

**Tested** indicates a direct automated check of the named path. **Partial** indicates working behavior with specific gaps. **Reviewed** indicates code or render inspection without a full interaction test. **External** requires a provider or approved configuration. **Missing** means the planned capability has no working implementation.

| Area | Result | Coverage and remaining gap |
|---|---|---|
| Local launch and demo isolation | Tested | Local sample data, profile switching and two contact databases. Never publish the unauthenticated dev server. Demo intentionally has no real credentials. |
| Multi-Page identity | Tested | Sender plus Page creates a distinct contact. Original Page handles the reply. Access follows team and Page. Each deployment supports one workspace. |
| Page onboarding | Partial | Head can authorize Facebook, select Pages, verify callback routing and subscribe to messages. App permissions, token renewal, real delivery and sender-name lookup require separate checks. |
| Roles and account lifecycle | Partial | Head, Team Leader and Staff only. Verified email matching, grants and suspensions work. Supabase account creation, password recovery, refresh tokens and MFA are outside this app. |
| Inbox and human takeover | Partial | Incoming text, staff sends, bot pause/resume, stop handling and demo customer messages. Incoming attachments go to human review in Facebook. No in-app media inbox or Human Agent sends. |
| Pipeline | Partial | Page and source filtering, pagination in the browser, a deadline heatmap, payment dates, 30-day service and renewals. The server still returns all visible contacts. No bulk tags or configurable stages. |
| Client profile and handoff | Partial | Stated answers, basic evidence references, estimated spend, inferred contact hours and appointment brief. No complete evidence inspector, per-field correction ledger, inline conflict merging or full planned qualification survey. |
| Taglish response routing | Tested locally, external | Rules, Jev decisions and Luna replies with mocked provider outputs. Local fallback supports selected phrases. No live Taglish benchmark, native speaker sign-off or proven cost savings. |
| Knowledge retrieval | Partial | Per-Page package catalog, keyword matching, optional embedding search and publication timestamp checks. No Drive ingestion, indexed vector database, approved revision history, reranker, citations or rollback UI. |
| Package preference | Tested | Repeated text deduplication, interest points, explicit change and tied scores. No time decay, learned sales probabilities or randomized experiments. |
| Booking card and unique link | Partial | Hosted links derive from a secret and a per-contact nonce. A new link replaces the old one on reservation. Repeated submissions recover the same booking. The current link remains a bearer credential. Independent customer identity verification is missing. |
| Quiz and resumption | Tested | Four core fields, optional defer, correction, autosave and revision guard. The form skips known answers. Reporting tracks returned questions, answers, deferrals and 30-minute pauses by sale. The API cannot verify that the customer saw a question. Custom field logic and automatic merge of concurrent edits remain open. |
| Link abandonment | Tested locally | A visible first visit can replace the generic prompt with a booking reminder after 30 minutes. Quiz activity is tracked separately. Visits never extend Messenger eligibility. A tap that fails to load the site cannot be observed. The visibility signal alone cannot prove human interaction. |
| Native calendar | Partial | Week, month and agenda views, Manila time, bookings, tomorrow-first slots, roster, timing rules and one link per person. Daily and date-specific breaks block new meetings and buffers. No drag and drop or external conflict detection. |
| Rotation and acceptance | Tested | Staff and opted-in leaders, date and Page checks, cap, buffers, cross-Page overlap prevention, expiration and version guards. Head and scoped leaders can currently decide on behalf of a host. |
| Reassignment | Tested | Decline, timeout or suspension tries another available host. Exhausted options restore a protected appointment when possible or ask for a new time. An old offer cannot confirm a new one. |
| Rescheduling and no capacity | Partial | The original confirmed appointment stays protected until acceptance, loss of coverage or cancellation. A preferred-time request alerts staff when a slot opens. No automatic assignment or guaranteed delivery for waiting list requests. |
| Confirmation, RSVP and attendance | Tested | Customer link hides the host link until confirmation. Silence leaves the reservation intact. The host records attendance or a no-show with a grace period. Link clicks do not prove attendance. |
| Reminders | Partial | Configurable offsets, suppression, deduplication and approved-template payload checks. Live template sends need customer consent and approved Page templates. No fallback SMS or email. |
| Seven-day follow-up | Partial | Limits, quiet hours, opt-out, takeover, payment and booking checks. The normal window is 24 hours. Head can document a qualifying ad exception for up to seven days. Eligibility is not independently confirmed by the software. |
| Fresh-only intake | Partial | Page activation, two-minute freshness checks and duplicate protection apply. After a scheduler gap over 110 seconds, incoming events have five seconds of transit allowance at the recovery boundary. Slower deliveries at recovery may still be dropped. |
| Receipt submission and review | Partial | Scoped submission, independent review, duplicate checks, image normalization, authenticated encryption in hosted mode, optional post-review expiry and full reversal. Files remain in the operations database. No malware scanner, independent bank reconciliation, key migration utility or partial-refund ledger. |
| Buyer path and money | Tested | Direct paid, booked before paid, preserved first confirmation, verified-only cash and full reversal. The client-level path uses the first verified payment and confirmation in that sale. The receipt table uses each sale's own path. No full order balances, invoices or deposit reconciliation. |
| Ad metrics | Partial | Spend, first-inquiry cohorts, cost per lead, booked client and buyer, cash ROAS, first verified payment after recorded attendance, direct and booked conversions, open quiz stages and grouped lost reasons. Missing spend days suppress cost ratios. No time-to-conversion adjustment, creative-level experiments, profit after costs or automatic campaign changes. |
| Meta Ads Insights | External | Mocked IDs, date and PHP checks. Requires explicit ad mapping and read access. Current implementation reads today only, with no historical backfill. No Conversions API export. |
| Quotas and suspension | Partial | Staff availability, caps, attendance quota, daily Page booking and spend targets, suspension and reinstatement. No dated suspension interval, warnings, team-wide quota approvals or staffing forecast. |
| Notifications and audit | Partial | In-app alerts for pending offers, rescheduling, unread inquiries and payments. Audit history is bounded to 500 recent entries. No tamper-resistant log, multi-channel escalation or full send-decision ledger. |
| Sharding and consistency | Partial | Fixed, versioned bucket routing with physical database checks, per-shard pending updates, contact counts in Settings and targeted reads for booking, inbound messages, AI replies and dispatch. A due-time index lets the scheduler skip idle contacts. Staff and Team Leader dashboards select visible contact IDs. The Head’s All Pages view still reads every shard. Profile edits target one customer. Schedule changes need all active meeting contacts. One unavailable shard can block a batch that needs it. The central workspace record and writer remain shared. No online migration or production failover test. |
| Privacy and resilience | Partial | Per-contact booking request limits, shared invalid-link counters and configurable receipt expiry are present. Missing protections include edge traffic controls, complete deletion, booking identity verification, a backup restore drill and verified provider retention policies. |
| VEO extras | Deferred | Basic booking progress and lost-reason reporting are included. Payroll, Telegram, archive import, commissions, video briefs, mass campaigns, forecasts, approved A/B tests, knowledge gap reports and post-payment onboarding remain outside this pilot. |

## Before enabling live traffic

1. Run the schema on isolated Supabase projects. Verify TLS, least privilege, matching identities, restore and access revocation across two Pages. Confirm the database ordering before loading any real records.
2. Deploy a restricted Vercel preview with sending disabled. Verify HTTPS, raw signed webhook bytes, deep links, cron authorization and minute-level scheduling. Exercise one recovery gap and verify no expired jobs are delivered.
3. Test a dedicated Facebook Page and authorized test recipient. Verify the exact ad referral fields, Page permissions, external booking link, delivery failure handling and approved template language and variable order. Confirm current messaging policy for the account before granting any extended window.
4. Run a redacted Taglish evaluation with the configured OpenRouter provider, including refusals, uncertain budgets, price accuracy, privacy and cost per successful booking. Confirm behavior when a model, the database or the ad account is unavailable.
5. Test narrow phone layouts, keyboard navigation and Messenger's webview on real devices. Verify the meeting link, time zone and rescheduling screens. A simulated DOM cannot establish visual quality.
6. Before real receipts and personal data, configure separate secrets as described in the [setup guide](README.md), verify Sharp decoding on the hosting platform and rehearse key recovery. Complete retention, access, rate limiting, upload safety and incident controls. Before high traffic, test concurrent booking and webhook throughput, replace remaining full-shard reads and rehearse migration and recovery.
