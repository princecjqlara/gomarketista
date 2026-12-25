# Marketista

An implementation for a small Facebook Ads consultation team, with a working local demonstration and server adapters for a hosted pilot. The earlier planning documents describe the larger target system. This file describes what runs today.

See [the feature audit](AUDIT.md) for verification evidence, outstanding gaps and the release checklist. Run `npm.cmd run check` for lint, the test suite and a production build. The SQL integration test runs PostgreSQL locally through PGlite and simulates the external providers. No account keys are needed to run the suite.

## Start locally

Use Node 22.14+ and npm on Windows. From this folder, run the following in PowerShell.

```powershell
npm.cmd ci
npm.cmd run dev
```

Open [Marketista](http://127.0.0.1:5173). Run `npm.cmd test` for isolated server and React interaction tests, and `npm.cmd run build` for a production web build. The dev server binds only to this computer. No signup or credentials are needed in demo mode. The demo starts with synthetic Pages, staff, leads, appointments, receipts and ad spend. Server changes require restarting the dev command. Frontend edits reload automatically. Stop the dev server before running a clean install.

### Try one booking

1. Select **New lead** and choose a Page. Enter a fictional name and try “May dental clinic ako. ₱500/day. Magkano ang Growth?”
2. Open its booking card from Inbox. The quiz skips business and budget. Answer the remaining questions and choose a slot. Leave that tab open.
3. On the dashboard open the bell or Calendar. Accept the pending offer, or decline to try a replacement. The customer tab checks for acceptance every 12 seconds. The sample meeting URLs are placeholders.
4. Open the account menu to try a Staff or Team Leader role. Team → Schedule controls date availability, working hours, daily or one-day breaks, leader participation and one meeting link. After several days, renew the dated availability to offer more appointments.
5. Submit a fictional receipt from an assigned Staff account. Switch to a different authorized reviewer to verify it. Check Ad performance for direct and booked sales. Use fabricated images only in the demo.
6. Try the other Page. Page assignments, knowledge, booking controls and conversation history are independent. A person working across both Pages still has one schedule.

The local app uses Node's built-in SQLite, which may print an experimental warning. The ignored `.marketista` directory holds the operations database and two distinct contact databases. Set `MARKETISTA_DATA` to a different empty folder before starting to try a separate demo. No one should host this unauthenticated demo publicly. Keep real customer details out of it. If you supply an OpenRouter key locally, test messages can be sent to that provider. Local Meta sending is always off.

## Later setup

Use [.env.example](.env.example) as a checklist. Keep secrets in an ignored local `.env` or Vercel's server environment. Never commit credentials. Do not copy the demo databases to production.

### Private booking links and receipt keys

For a hosted installation, set `BOOKING_SECRET` before starting the app. Set a separate `RECEIPT_KEY` to enable receipt uploads. Generate each independently by running the command below twice. Save each result securely outside the source folder and never put either key in a client variable.

```powershell
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

- Hosted booking links use a per-contact random value and a server secret. The routing index stores a hash. The first successful workspace request builds the index. Changing `BOOKING_SECRET` invalidates existing hosted links. After a planned rotation, sign in as Head to rebuild the index and redistribute new links as needed.
- Making or rescheduling a reservation replaces the booking URL. Save the new private URL. For ten minutes, the submitting browser can recover from a lost response with the original link and its private retry key. The original URL alone no longer grants access. A manual link rotation revokes recovery. Anyone with the current link can still manage the booking before start time. The site stops returning the meeting URL at the end of the appointment. This cannot revoke copies of an external meeting URL.
- `RECEIPT_KEY` must be 64 hexadecimal characters. Losing or replacing it makes earlier encrypted images unreadable. Back it up securely. Re-encrypt data before any key change. Existing unencrypted hosted proof requires a separate migration. The local demo accepts synthetic files without a key.
- Only a cleaned WebP review copy and an original-file digest are kept. New hosted images are encrypted in the operations database using AES-256-GCM. The app decodes single PNG, JPEG or WebP uploads up to 2 MiB and 16 megapixels and discards embedded metadata. It cannot verify the transaction with a bank.
- `RECEIPT_RETENTION_DAYS` defaults to 0, which keeps images until separately removed. A value from 1 through 3650 applies to new uploads only. The clock starts at the first review decision. Pending items have no expiry. At expiry the API stops serving the image. The scheduler removes up to 50 expired images per tick and preserves the financial record and digest. Configuration changes leave previously assigned time limits intact. Backups require their own retention rules.

### Supabase and access

1. Prepare an operations Postgres database and independent contact databases. Run [schema.sql](schema.sql) in each Supabase SQL editor. Keep the schema private. Use server-only TLS connection strings that can access that schema and limit the runtime role to the permissions it needs. Set `DATABASE_URL` for operations and pipe-separated `CONTACT_DATABASE_URLS` for contacts. Use transaction pooler addresses if appropriate for the deployment. The Postgres client disables prepared statements.
2. Set `SUPABASE_URL` and the **public** Supabase publishable or anon key as `SUPABASE_ANON_KEY`. Never put a service role key here. Create and verify the account matching `HEAD_EMAIL` before first initialization. The Head identity is stored at first initialization. Changing the environment later does not change ownership.
3. Create Staff and Team Leader records from Team and issue matching verified accounts separately in Supabase Auth. Restrict public signup. The backend validates the access token using the [Supabase user endpoint](https://supabase.com/docs/reference/javascript/auth-getuser) and reapplies workspace access to every action. Expired sessions require a fresh sign-in.
4. Use one deployment for one workspace. A deployed instance requires database configuration and authentication. It will not seed demo data. Add real Pages in Settings and grant Page access to the correct team. Configure availability, working times, meeting links, quotas and the catalog before enabling replies.

### Contact sharding

Use a dedicated operations database and an ordered list of independent contact databases. On each contact database the runtime also needs read and insert access to the private operations table for the storage identity row. The first run pins each physical database to one workspace and position. Configure the correct order before initialization. Changing credentials for the same database is fine. Do not swap, add, replace or remove databases without a migration. A physical clone contains its source identity, so never point concurrent installations at copies of the same storage.

The server hashes the Page ID and sender ID together for Messenger leads and generates random IDs for manual leads. It assigns each contact to one of 4,096 buckets. Version 1 maps each bucket to its remainder divided by the original database count. The server checks database identity and row placement before accepting writes, and checks the contact counts on full reads. The Head can view counts in Settings under System health.

A central transaction commits bookings, indexes and pending contact updates. Each affected shard receives its own batch. A failed batch is applied before that shard is read again. A customer who loses a reservation response should retry from the original tab. A first read builds any missing due-time and access indexes from existing app records. Normal scheduler ticks read contacts for active meetings, due follow-ups, expired retries and expired waiting list requests. Dispatch reads queued contacts. The Head’s All Pages view reads all contact shards and checks their counts. If the app rejects a storage change, stop writes, restore the original database set and reconcile it with the same operations backup. Never clear identity markers or pending writes to bypass a mismatch.

For upgrades, stop older application instances first. Back up all databases together, apply the schema to each database and start the updated server. Sign in as Head and verify the shard counts before switching on delivery. The first workspace read checks existing placement and builds the directory. This initializes metadata for existing app records without importing historical Facebook conversations. Do not run an older writer alongside the new version.

Staff reads use the assigned contact IDs on each authorized Page. Team Leaders get contacts on authorized Pages within their team. Choosing one Page narrows contact reads for any role. The server checks grants and ownership again when preparing the response. Dashboard contact reads use batches of up to 400 keys per database query. The access index contains ID lists grouped by Page, owner and first hexadecimal digit. Owner changes and deferred contact writes commit together in the operations database. No extra schema migration is required for this index.

Run `node --import tsx --test --test-concurrency=1 tests/access.test.js tests/sharding.test.js tests/hosted.test.js` for local routing, failure recovery, database order and competition for a single calendar slot.

### Vercel

Import this folder as a Vite project with Node 22.14+ or compatible Node 24. Build with `npm run build`, output folder `dist`, and deploy [api/desk.js](api/desk.js) as the Node API. Set `PUBLIC_URL` to the HTTPS origin without a path and set a strong random `CRON_SECRET`. Keep deployment preview and production credentials separate.

#### Schedule reminders and follow-ups

[Vercel Hobby limits cron jobs to once a day](https://vercel.com/docs/cron-jobs/usage-and-pricing), so [vercel.json](vercel.json) leaves scheduling to an external service. After hosted setup, configure **one** scheduler to send an HTTPS GET to `/api/desk?op=tick` every minute with the header `Authorization: Bearer <CRON_SECRET>`. The local SQLite demo already runs its own scheduler every 30 seconds.

For [Supabase Cron](https://supabase.com/docs/guides/cron/quickstart), enable `pg_cron` and `pg_net` on the operations database only. In [Vault](https://supabase.com/docs/guides/database/vault), save the production `PUBLIC_URL` as `marketista_origin` and the matching `CRON_SECRET` as `marketista_cron_secret`. Restrict database access to trusted users because [pg_net temporarily queues the authorization header](https://supabase.com/docs/guides/functions/schedule-functions). Run the following in the SQL editor once the production workspace is ready.

```sql
select cron.schedule('marketista-tick', '* * * * *', $job$
  select net.http_get(
    url := rtrim(origin.decrypted_secret, '/') || '/api/desk?op=tick',
    headers := jsonb_build_object('Authorization', 'Bearer ' || token.decrypted_secret),
    timeout_milliseconds := 55000
  )
  from vault.decrypted_secrets as origin
  cross join vault.decrypted_secrets as token
  where origin.name = 'marketista_origin'
    and origin.decrypted_secret like 'https://%'
    and token.name = 'marketista_cron_secret'
    and token.decrypted_secret <> '';
$job$);
```

Verify that **Settings → System health** shows the last scheduler check advancing every minute. A gap longer than 110 seconds skips outstanding reminder occurrences and old message arrivals. Confirmed future appointments stay visible. Pending offers that expire are evaluated for current coverage. Stale work is never sent as a catch-up batch. To disable the job, run `select cron.unschedule('marketista-tick');` in the same database.

### Facebook

1. Set `PUBLIC_URL` to the production HTTPS origin, and configure `META_APP_ID`, `META_APP_SECRET`, `META_VERIFY_TOKEN`, `GRAPH_VERSION` and a separate random 32-byte hex `META_TOKEN_KEY`. Back up that key securely. Page tokens are encrypted in private operations storage. Losing the key requires reconnecting Pages.
2. In Meta, add the production hostname to App Domains, the HTTPS site URL under Website, and `https://YOUR-DOMAIN/api/desk?op=facebookCallback` to [Facebook Login](https://developers.facebook.com/docs/facebook-login/guides/advanced/manual-flow/) valid OAuth redirect URIs. Configure access to `pages_show_list`, `pages_read_engagement`, `pages_manage_metadata` and `pages_messaging` for your app and users.
3. Sign in with Supabase as Head on the production domain. Choose **Settings → Connect Facebook**, complete Facebook consent, select a team and connect each authorized Page. Finish selection to clear the short-lived browser session. Reconnecting existing Pages keeps their team and booking rules. Manual setup using **Add Page** and a server-side `PAGE_TOKEN_<numeric Page ID>` remains available.
4. Set the [Page webhook](https://developers.facebook.com/docs/graph-api/webhooks/reference/page/) callback to `https://YOUR-DOMAIN/api/desk?op=webhook` with the matching verification token and the `messages` field. Changing the app-wide callback affects existing Page subscriptions. Choose **Subscribe to messages** on each connected Page after checking the destination. Use the [Messenger quick start](https://developers.facebook.com/docs/messenger-platform/getting-started/quick-start) for permissions and review.
5. Open **Settings** as Head to check the app callback and verify each Page subscription. Send a new Messenger message from an eligible test account to each Page. Check the last Messenger time in Settings and look under **Pipeline → Facebook** with the correct Page selected. This view lists new conversations first. A second message from the same sender on that Page should appear in the existing conversation. Check the Inbox or profile for ad attribution when Facebook includes a referral.

- Incoming Messenger conversations create a lead even when the bot and outbound sends are off. The Head and assigned Team Leaders can see unassigned leads. Staff see contacts assigned to them. Manual entries stay separate even if an ad ID is entered. Facebook Instant Forms are outside this Messenger integration.
- The webhook validates the challenge and SHA-256 signature. Incoming messages are deduplicated by message ID. Page recipient mismatches, echoes, stale timestamps and historical messages are ignored. At scheduler recovery, incoming messages have five seconds of transport allowance. The outbound cutoff stays unchanged. Attachments require a human to open them in Facebook. Customer names can be supplied in the local demo. Live sender labels use a short Page-scoped ID suffix. There is no history import.
- Start with `ENABLE_SENDS=false`. Test with a dedicated Page and inspect delivery states. The send switch controls real Messenger delivery. The Page bot toggle controls automated sales replies. Manual replies and calendar notifications have their own eligibility checks. Failed or uncertain sends remain visible for review. There is no automatic retry of ambiguous delivery.
- Per [Meta's messaging guide](https://developers.facebook.com/docs/messenger-platform/send-messages/), ordinary automation defaults to 24 hours. A verified ad referral alone never grants seven days. For a qualifying first message, Head can record independent eligibility evidence and the permitted duration in Client profile, capped at 168 hours from the first message. If eligibility is unknown leave the default. A website visit never extends it. Human Agent tagging is disabled.
- For appointment messages outside the window configure only approved [Page message templates](https://developers.facebook.com/docs/graph-api/reference/page/messages/) with the configured language and two positional body text parameters, meeting date/time in Manila and reference code. Use the exact names in the matching `UTILITY_*_<Page ID>` variables. A customer must opt in on the booking page. Otherwise the website is the source for current status. Do not include marketing in these templates.
- For optional spend reporting, set a read-only Ads Insights token and the explicit JSON mapping in the example. Use PHP accounts aligned to Manila time. [Meta Ads Insights](https://developers.facebook.com/docs/marketing-api/insights/) reads mapped ad IDs for today every 15 minutes from the first full day after Page activation. One ad belongs to one Page. Earlier days are never imported. Check incomplete spend before making decisions. Manual entries are available and Meta refreshes replace matching totals. Conversion metrics remain internal. No Meta Conversions API export is enabled.

### AI and knowledge

Add `OPENROUTER_API_KEY` only after reviewing provider terms. Set approved packages and one fact per line in AI & knowledge. The FAQ search ranks keywords locally. Enable `EMBEDDINGS=true` and publish again to add stored vectors and semantic matching. Approved instructions and retrieved content must never include secrets or private customer records.

[TypeSafe Jev 1.16](https://openrouter.ai/typesafe/jev-1.16) handles routing and ambiguous reminders. [GPT-6 Luna](https://openrouter.ai/openai/gpt-6-luna) drafts Taglish answers. Keyword rules and templates remain available without a key. Check provider access and benchmark real Taglish quality before using customer traffic. The daily threshold covers reported decision and chat costs per Page in UTC. Embeddings, in-flight requests and fees are outside this estimate. Set independent provider-side limits.

## Page delegation

Moving a Page to another team removes the previous team's grants. Reassign the Page explicitly if you move it back. Open member forms again if someone else changes Page access while you are editing.

1. As Head, use **Settings → Connect Facebook** or the manual setup above for each Facebook Page. Assign a team name and subscribe the Page to the webhook.
2. In **Team → Add member**, choose **Team Leader (Manager)** and select one or more Pages from the same team. Add staff under that team. You can leave the staff Page list empty until the Team Leader assigns it.
3. As Team Leader, use **Team → Assign Pages** to choose a staff member and grant or remove access to your Pages. Assignments outside your scope stay unchanged. Staff see their own assigned contacts on authorized Pages. A Page grant alone does not assign every contact to that staff member.
4. Use the Page filter to narrow **Team performance**. The report covers today and the preceding 29 Manila dates. It counts attendance by host and verified payments by seller. Each seller's client count includes a returning client once. Distinct paid sales and verified revenue include renewals.

## Client tracking and renewal

- **Pipeline** lists one contact per row, earliest deadlines first. Search by contact, business, Page or owner. The stage filter and search apply to both the list and heatmap. Choose a heatmap count to see matching contacts, or use the tabs to see all clients, renewals, unpaid sales or receipts in review. The list shows 10, 25 or 50 rows per page from the authorized dashboard snapshot.
- Open a row and set **Payment due** when a payment date has been agreed. The deadline applies to this sale and passes at midnight after the date in Manila. Clear it to remove the deadline. An unpaid sale has a due date or a rejected or reversed receipt and no pending or verified payment. Lost sales are excluded. A verified payment clears the payment alert. An unverified receipt appears under **In review** while the team checks it.
- The heatmap counts payment dates, renewal dates and pending booking offers separately. A contact can appear in more than one cell. Red means overdue. Orange means today. Offers expire at their exact acceptance time. The bell flags payments due today and overdue payments. Deadline alerts stay inside the workspace.

- A verified receipt moves the current sale to **Paid**. In **Pipeline → Clients**, open the row and choose **Activate 30 days** when work begins. Day 1 is the activation date in Manila. The first service period appears under **Active client**.
- **Pipeline → Renewals** shows service ending within seven days and overdue accounts. The bell flags clients waiting for activation or renewal. The dates are calculated when the workspace loads, independently of cron. These alerts are internal.
- Select **Start renewal** to open a new sale on the same contact and submit its receipt. This archives the current quiz and replaces the booking link. Resolve open meetings and receipt reviews first. If you close the receipt form, you can resume with **Submit receipt**. After independent verification, activate the next term. Early renewals preserve remaining days. An expired term restarts on activation.
- **Recurring client** requires an active term and verified payments in at least two different sales. Additional installments on one sale do not start another term. Reversing the last verified payment for a sale removes its term. Activation and renewal never charge a customer or send a Messenger message.

## Daily operating rules

- Check **Team** for tomorrow. Available means the person has at least one eligible time on a visible Page. No open slots means the person has declared availability but the current rules leave no bookable time. The cap applies across all Pages. A newly promoted Team Leader must opt in to receive clients.
- Open the notification bell for missed attendance, failed deliveries and preferred times that have become available. In the inbox, **Delivery issues** jumps to the oldest unresolved item. Check Messenger and record the outcome. Review does not send a second message.
- Use **Team → Schedule → Add break** to block a time every available day or on one Manila date. Meeting buffers count. Pending offers can move to another host. Move an overlapping confirmed meeting before saving a break.
- With a completed quiz and no active reservation, a customer can request one unavailable time. The waiting list pauses sales reminders. Staff can see the preference in the inbox and close it in the profile. An opening creates an internal alert. The customer still needs to reserve and the host still needs to accept. The request expires at the earliest of midnight starting the requested date, the minimum notice deadline and link expiry. The waiting list grants no messaging permission.
- A seller cannot approve their own evidence. A Head submitting a receipt needs an active Team Leader for that Page. To reverse that payment, the submitting Head requests a reversal and an authorized Team Leader approves or declines the specific request. Keep an independent reviewer assigned. Other sellers' verified receipts require a Head to reverse. Rejecting or reversing the current sale's receipt puts the contact on human review unless they opted out.
- Use **Profile → Start new sale** when a customer returns after a completed meeting, closed sale or loss. Resolve active bookings and pending receipts first. The transition archives quiz answers and interest, keeps business, location and preferred reply time, and rotates the booking link. Old messages and sales remain in the same Page contact. Review new information in the thread and add it to the new profile. The original messaging window and any human takeover stay in effect.
- **Ad performance → Quiz questions** counts each question returned once per sale for contacts acquired during the selected dates. Answers already known before the quiz are skipped. The 30-minute count measures unanswered questions and can fall if someone replies later.
- When rescheduling, a second confirmation for the same customer does not count as another first booking. The daily booking target uses the date of that customer's first confirmation on the Page.

## Pilot boundaries

For fresh inquiries with follow-ups scheduled, a visible first visit to the booking page can trigger a Taglish reminder after 30 minutes. Starting or editing the quiz replaces that reminder and resets the timer. Repeat page loads do not create extra reminders. Website activity never extends the Messenger window. Quiet hours, contact limits, opt-outs, open meetings and payment checks still apply. Webhook workers wait one second before generating a reply and consult the saved contact revision. Up to five consecutive messages within two seconds of the newest message can contribute to a single answer. A message arriving after dispatch may receive a separate reply.

- Public booking reads normally fetch a single contact and the central workspace record. Each indexed contact can complete up to 45 successful booking requests per minute, including polling. Webhook processing, AI responses and outbound messages now look up targeted contacts. Profile and receipt edits select the affected contact. Schedule and membership changes recheck all active meeting contacts. Dashboard refreshes return all visible conversation history in the chosen scope. One unavailable shard can block a scheduler batch with work on that shard. High-volume operation needs summary views, paged history, independent job leases, a migration procedure and load testing.
- Twelve invalid links or malformed JSON booking requests from one address in a fixed UTC minute trigger HTTP 429 on subsequent booking requests until the next minute. A shared network can affect several customers. Retry after 60 seconds. The operations database stores a keyed per-minute digest and count. Scheduler ticks clear older counters. The server uses the socket peer locally and [Vercel’s forwarded address](https://vercel.com/docs/headers/request-headers#x-forwarded-for) on Vercel. Confirm the deployed proxy chain, add edge limits and test shared-network behavior before going live.
- The booking URL is an expiring private bearer link. Rotate it in Client profile if shared incorrectly. When changing a confirmed meeting, the original time stays protected while hosts review the new time. The customer can keep the original time or cancel both. If the new offer fails, the original appointment returns if its host is still authorized and available. A change to an unconfirmed request replaces the pending offer. Confirmed meetings survive ordinary availability edits. Decline affected appointments explicitly. Suspensions trigger reassignment.
- The demo and production share application logic. Production credentials, provider approvals, Supabase migrations and a real Vercel deployment still require verification. Verify the Sharp native image library in preview. Before handling real sensitive records, complete file scanning, data retention policies, private object storage, audit export, identity re-verification for booking changes, broader request limits, backups and a restore drill.
- Amounts are in PHP. A reversal removes a verified payment from collected revenue. Full invoicing, partial-refund accounting, automated price experiments, external calendar sync, and advanced forecasts are outside the pilot. The system uses internal inbox and dashboard notifications. No SMS or email provider is connected.
