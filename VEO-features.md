# VEO features and data collected

18 December 2026 ? Manila ? [Interactive inventory](VEO-inventory.html) ? [Database fields](VEO-fields.csv)

This is a system inventory for VEO Workspace, Jaucian and the budget calculators. The interactive version includes routes, storage sizes and counts. The CSV lists 1,868 field entries across 190 application tables and 13 views. Repeated row counts in the CSV belong to the whole table. Do not sum them across fields.

## What was actually stored

| Record | Count | How to read it |
| --- | ---: | --- |
| Page contacts | 66,978 | Page-specific records. A customer can appear on more than one Page. |
| Contacts with a stored name | 64,022 | Names can be supplied through the platform or edited. |
| Contacts with an estimated contact hour | 4,219 | Distinct from a stated preference. |
| Contacts with populated profile details | 917 | Out of 3,912 profile processing rows. Includes custom fields. |
| Calendar entries | 451,906 | Reporting entries overlap message history. |
| Telegram messages | 82,547 | Includes archived history, subject to bot and import coverage. |
| Poll answers | 2,160 | A worker can vote in multiple polls. |
| Orders and payments | 216 and 111 | Separate record types. No conclusion about unpaid orders follows from these counts. |
| Deal reviews | 230 | Includes review history. |
| Accounts and teams | 59 and 4 | Includes account records regardless of activity. |

## Data movement, access and deletion

### Data flow

- **Facebook and Meta Ads** ? Connected Pages provide message events, Page-specific IDs, profile data where available, referrals and ad statistics. Replies and campaigns send recipient IDs, message content and sometimes media back to Meta. Page access controls limit what the app can read.

- **Vercel and Supabase** ? Vercel hosts the apps and handles webhooks and API requests. Supabase holds operational databases and private files. Hosting requests, logs and backups can have separate provider retention. Billing and full log retention were outside this inventory.

- **OpenRouter and AI model providers** ? Depending on enabled features, requests can contain chat excerpts, Page instructions, sales details, knowledge passages, selected photos and customer statements. The demographic worker substitutes short message references but retains the excerpt text. Text can still identify a person. Provider storage and training terms were not verified.

- **Google Drive and knowledge search** ? When connected, selected folders and files feed the bot’s knowledge library. Document chunks and embeddings may persist separately from the source. Changing a source file does not establish removal of all copies.

- **Telegram and staff recipients** ? Jaucian records messages available to the bot and imported history. Group reports may contain staff names, customer names, assignments, warnings and holds. Poll answers are identifiable. Evidence sent to Telegram creates a separate copy. Access depends on mappings, group membership and routing.

- **Browser, downloads and local copies** ? The standalone budget tool calculates in the browser and optionally saves inputs on that device. Export downloads, Telegram desktop exports, local archives and encrypted maintenance recovery copies sit outside hosted cleanup.

- **Other integrations** ? The code includes a separate NVIDIA message utility, optional CRM and Suno integrations and configurable automation modes. Their presence does not prove current use. This inventory covers the four listed application databases.

### Retention

- **Messenger inbox and event archives** ? Completed events can qualify after seven days, subject to size and safety checks. Two archive copies must verify before eligible work completes. The event key and reporting evidence remain. At inspection, the two private archive buckets had 273 objects each. Archiving preserves history.

- **Deal evidence and photos** ? The default private photo expiry is seven days. New unsubmitted drafts are capped at 48 hours. A valid submission can restore the original evidence deadline. Confirmed Telegram delivery can trigger earlier cleanup. There were 25 objects in the private submissions bucket. Review metadata may persist.

- **Exports and local copies** ? The export job default is seven days. The download handler checks expiry, and a cleanup job handles eligible expired files. A file already downloaded by someone is outside this rule.

- **Telegram and scheduler records** ? The earlier audit found a seven-day cleanup rule for scheduler logs. It does not apply to the whole Telegram archive, poll history or action queue. Successful and cancelled actions can preserve duplicate protection.

- **Business and employee history** ? No universal expiry was verified for contact data, reporting calendars, payment records, salary, staff records, audit history, knowledge files or Telegram messages. Deleting a source may leave evidence, provider copies or backups.

### Access

- **Who can use the data** ? Workspace accounts use owner, manager, team leader and member roles with Page and team restrictions. The archive viewer requires owner access. Normal group performance reports exclude salaries and ad budgets. This inventory does not certify every permission path.

- **Sensitive material** ? Restrict access to customer conversations, photos, contact numbers, AI evidence, staff pay and warnings, access tokens, pairing records, password hashes and signed links. No credential values, customer records, quotes or photos are in this file.

- **Coverage and limits** ? Based on VEO 0c845da, Jaucian 84b5aa7, the local budget source and read-only schema and aggregate checks on 18 December 2026. Includes application tables and views in public, app_private and veo-prefixed schemas. Excludes platform internal schemas, individual files, provider account records, uninspected services and every possible nested JSON key. Route paths can be restricted, local-only or inactive.

## Feature directory

These features are present in the reviewed source. Availability varies by role, settings and integration. A database field can be empty.

### Accounts & access

- **Sign-in and user accounts** ? Name, login email, Facebook ID, account image, password hash where applicable, role and active status. Login limits track attempts.
  `users veo_login_limits`

- **Businesses, workspace and teams** ? Tenant, business, owner, team, reporting line, membership, enrollment and departure status. Roles observed include owner, manager, team leader and member.
  `businesses business_users veo_tenants veo_accounts veo_teams`

- **Facebook connection and Page permissions** ? Page ID and name, Page access credentials, connected business, enabled state, assigned users, access grants and sync times. Tokens are sensitive.
  `pages user_pages veo_page_authorizations`

- **Telegram identity and group access** ? Telegram username and numeric ID, pairing records, verified memberships, routed Pages, group and topic IDs, sync cursor, grant and departure state.
  `veo_worker_mappings veo_telegram_pairing_codes veo_telegram_memberships veo_team_telegram_pages veo_telegram_groups`

- **Audit trail and recovery** ? Actor, action, affected record, before and after values, reason and time. Audit data can repeat information from business records.
  `veo_audit veo_archive_records`

### Contacts & sales

- **Contact directory and seven-day view** ? Page-specific Messenger ID, name, profile image reference, first and last interaction, last incoming message, stage and bot permission. One person can appear under several Pages.
  `contacts`

- **Conversation history and calendar** ? Incoming messages, outbound copies, sender and recipient IDs, message keys, text or attachment metadata, direction and timestamps. A calendar row records activity for reporting.
  `veo_event_inbox veo_calendar_messages_compact veo_calendar_message_coverage`

- **Best time to contact** ? Interaction counts, hours, confidence and ranked contact times estimated from activity. A customer’s stated preference is a separate profile field.
  `contacts contact_interaction_hourly_stats veo_contact_demographics`

- **Contact details and corrections** ? Manual names, custom answers, editor and change time. Extracted details can include buying purpose, problems, stated contact time and supporting quotes.
  `veo_contact_details veo_contact_demographics`

- **Customer profile and demographic extraction** ? Supports stated age, self-described gender, location, country, region, province, city, industry, business type, occupation, job role and preferred language. Extraction requires supporting customer words. Refresh and correction are supported.
  `veo_contact_demographics src/lib/veo-demographics-worker.ts`

- **Contact summaries and purchase projections** ? Conversation evidence, profile jobs, model output, purchase history, conversion signals, cutoffs and prediction issues. A prediction is an estimate. Verified payments have separate records.
  `contact_profile_snapshots contact_conversation_metrics contact_conversion_cache contact_verified_payments`

- **Tags and lead pipeline** ? Manual and system tags, sharing, bulk actions, lead stage, change time, Messenger stage label, message evidence and source.
  `tags contact_tags tag_shares messenger_lead_stage_events`

- **Inquiry and identity reconciliation** ? First inquiry, source message, profile sync, scan progress, retry times and error state. A queued history job does not prove the full conversation was collected.
  `veo_inquiry_history_jobs veo_contact_identity_sync ad_contact_sources`

- **Commercial video brief** ? Business name, social link, business location, phone number, video goal, length, style and orientation. Other sales forms can request industry, product, service or custom answers.
  `chatbot_contact_states src/lib/chatbot-intake.ts`

- **Sales form and guided follow-up** ? Form version, link token, submitted values, already known details, missing fields, request evidence, collection progress and follow-up state.
  `chatbot_contact_states src/app/api/sales-form/route.ts`

### Messaging & AI

- **Human replies and media** ? Recipient, Page, text or media, sender type, outbound message ID, dispatch time and status. Staff can take over a conversation.
  `outbound_message_events chatbot_interruption_events`

- **Welcome messages and templates** ? Welcome text, Page settings, template text, variables, buttons, media headers, language and Meta review status. Some content stays at Meta.
  `welcome_messages src/lib/facebook-templates.ts`

- **Campaigns and bulk messaging** ? Target Pages, audience, schedule, content, recipients, delivery results, failures and cancellations. External senders can generate Page events without a local campaign.
  `campaigns campaign_recipients campaign_delivery_failures`

- **Workflow automation** ? Triggers, message, follow-up timing, recipient state, stop codes and reset status. Enabled matching rules can change the workflow for a contact.
  `workflow_automations workflow_automation_states`

- **AI replies and trials** ? Page instructions, model settings, customer context, relevant chat history, answers, message IDs, success or error status. Selected content can go to OpenRouter and its model providers.
  `chatbot_configs chatbot_reply_events chatbot_contact_states`

- **Knowledge library and Google Drive** ? Linked folder and file IDs, documents, text chunks and numerical embeddings for retrieval. Selected knowledge text can be sent to OpenRouter for embeddings.
  `chatbot_drive_folders chatbot_drive_files chatbot_knowledge_documents chatbot_knowledge_chunks`

- **Photo understanding and media library** ? Customer photos can be submitted for AI interpretation. Reusable bot assets and media references are separate from customer uploads and receipt photos.
  `chatbot_media_assets src/lib/chatbot-media.ts`

- **Automatic follow-ups and recovery** ? Conversation state, last activity, reply window, next scheduled step, retry count, recovery cursor and stop reasons.
  `chatbot_follow_up_jobs chatbot_inbound_recovery_events chatbot_continuation_reviews`

- **Human takeover and permission controls** ? Manual holds, opt-outs, bot permissions, interruptions, restart time and policy. Optional AI review considers conversation history and collected details to recommend waiting, stopping, following up or resuming.
  `contact_bot_permission_events chatbot_interruption_events veo_jev_reviews`

- **Pricing packages and experiments** ? Package terms and prices, experiment variants, contact assignment, delivery state and outcomes. A package assignment does not establish a sale.
  `chatbot_pricing_packages chatbot_pricing_experiments chatbot_pricing_assignments chatbot_pricing_outcomes`

- **Reply analytics and activity history** ? Inbound and outbound message identifiers, successful or failed generation, interruptions, errors and Page activity records.
  `chatbot_reply_events page_activity_history`

### Advertising

- **Ad origin and first inquiry** ? Meta referral data, ad ID, Page, contact ID, first message, attribution evidence and unresolved source status.
  `ad_referral_events ad_contact_sources ad_source_catalog veo_source_reviews`

- **Meta Ads synchronization** ? Ad connection credentials, accounts, daily spend, synchronization progress, coverage gaps and last errors. Access credentials must remain restricted.
  `meta_ads_credentials meta_ads_sync_state ad_daily_spend veo_ad_spend_coverage`

- **Lead quality and creative comparison** ? Cohorts, ad sources, stage changes, spend, contacts, verified sales and performance by ad or creative. Missing attribution can affect comparisons.
  `ad_lead_cohorts ad_lead_stage_events ad_contact_sources`

- **Ad calendar and workspace budgets** ? Page and date plans, capacity, quotas, spend coverage, confirmation state, planning inputs and calculated targets.
  `veo_ad_budget_plans veo_ad_planning_state veo_page_daily_capacity`

- **Standalone budget calculators** ? Aggressive, conservative and Suno scenarios. Inputs include budget, cost per acquisition, profit, staff count, campaign day and growth limits. Save uses browser local storage. Reset clears saved settings for that planner.
  `veo ad budget/budget-planner.js`

### Orders & finance

- **Client intake and assignment** ? Readiness, Page, customer, offers, responses, claims, previous assignee, reassignments, release reasons and delivery attempts.
  `veo_intake_readiness veo_client_offers veo_client_claims veo_intake_dispatch_attempts`

- **Orders and deal tracking** ? Customer, Page, seller, team, description, order amount, currency, close and completion dates, deposits, balances and settlement status.
  `veo_orders veo_closed_deals veo_order_facts`

- **Production work and delivery** ? Editor or assignee, work state, due dates, completion, delivery time, overdue hours, payment holds and reasons.
  `veo_order_work veo_work_facts`

- **Payments and tips** ? Amounts received, transaction timestamps, order references, outstanding balance, tips and reconciliation evidence. Payment claims in chat require verification.
  `veo_payments veo_deal_tips veo_done_reconciliations`

- **Receipt and deal review** ? Seller, submitter, invoice reference, notes, amounts, stage or payment or order images, hashes, reviewer decisions, automatic approvals and Telegram delivery state.
  `veo_deal_reviews veo_deal_review_photos veo_photo_objects veo_receipts`

- **Receipt removal and corrections** ? Deletion actor, reason, timestamps and pending synchronization with Telegram. Removing an image and removing a deal record are separate actions.
  `veo_receipt_deletion_outbox veo_deal_reviews`

- **Incentives and commissions** ? Qualification rules, deal references, reasons, notices and payout calculations. Group reports exclude salary and ad budget amounts.
  `veo_deal_incentives veo_incentive_notices veo_salary_days`

### Staff & reporting

- **Attendance and staffing** ? Staff ID, work date, availability or attendance status, data source, updating user and staff verification.
  `veo_attendance veo_telegram_staff_state`

- **Team capacity and daily quotas** ? Page weighting, team capacity, staff targets, workload estimates, daily quota and percentage changes, reason and approvals.
  `veo_page_capacity_weights veo_team_daily_capacity veo_operating_quotas veo_daily_setting_requests`

- **Employee profiles and pay** ? Eligible work dates, active days, targets, closed and completed sales, gross amounts, rates, commissions, adjustments, held items and finalization status.
  `veo_salary_days veo_salary_adjustments veo_salary_reconciliation src/lib/veo-employee-profile.ts`

- **Warnings and discipline** ? Warning evidence, source, issue and removal dates, supervisor, policy, suspension start and end, and lifting reason. Available subject to permissions.
  `veo_staff_warning_records veo_discipline_policies veo_member_suspensions`

- **Operations and shift reports** ? Team and Page totals, staff, assigned customers, unresolved work and warnings. Scheduled snapshots at 08:00, 16:00 and 00:10 Manila time. Group routing and send permissions are checked separately.
  `veo_teams veo_team_telegram_groups veo_shift_reports.py`

### Telegram & Jaucian

- **Group archive and search** ? Chat ID, title and type, author ID and name, message text and type, sent and edited times, reply and topic IDs, source and import file name. Archived history can include desktop exports.
  `chats messages`

- **Availability polls and surveys** ? Poll ID, chat and thread, work date, Telegram message ID, voter ID and name, Active answer and update time. The tomorrow availability poll is identifiable.
  `daily_polls daily_poll_answers team_surveys.py`

- **Announcements and delivery queue** ? Message or poll payload, destination, schedule, repeats, deduplication key, attempts, last error, acknowledgement ID and delivery time.
  `scheduled_actions telegram_sender.py`

- **Membership and staff sync** ? Mapped Telegram users, group membership, declarations, readiness, Page requests and verification time. A failed lookup is treated as unknown.
  `veo_telegram_memberships veo_workforce.py page_access.py`

- **Client requests and handovers** ? Requests, eligible workers, volunteer responses, assignment rotations, handoffs, editor changes, acknowledgements and deadlines. Availability depends on workspace mode.
  `veo_telegram_intake_requests veo_intake.py client_handoffs.py new_client_automation.py`

- **Activity and manager reports** ? Archived posts, workload, member activity, concerns, warnings, daily summaries and named topics. Coverage depends on what the bot received or imported.
  `messages worker_activity.py organized_reports.py concern_reports.py`

- **Workload forecasts** ? Historical activity, capacity, schedules, attendance, team and Page inputs, predicted demand and forecast evaluation. Forecasts can be cached as scheduled action payloads.
  `scheduled_actions veo_forecast.py member_capacity.py`

- **Optional programs and legacy services** ? Freebie assignments, referrals, deal parsing, Suno and Makata capacity, Trabawho receipts and song follow-ups. Code exists for these programs. Live enrollment and external database availability were not established.
  `freebie_automation.py referral_incentives.py suno_store.py makata_automation.py trabawho_songs.py`

### Storage & operations

- **Conversation exports** ? Page, requester, export dates, progress, file location, expiry, retry attempts and errors. Downloaded files can outlive server expiry.
  `conversation_export_jobs src/lib/conversation-export-jobs.ts`

- **Webhook queue and replay prevention** ? Full event JSON, unique key, Page, timestamps, processing attempts and errors. Eligible outbound echoes skip repeat processing. Each distinct event is still retained.
  `veo_event_inbox veo_event_archive_keys`

- **Archiving and history** ? Archive manifests, compressed batches, hashes, object versions, replay keys, history blocks and routing references. Two verified copies protect eligible inbox archives.
  `veo_event_archives history_blocks veo_calendar_archived_keys`

- **Routing and standby** ? Conversation ownership, destination, routing queue and installation metadata. A provisioned standby schema does not establish live traffic.
  `lanes tickets destinations installation`

- **Capacity and uptime monitoring** ? Database size samples, growth, resource pressure, background job leases, maintenance phases, recent failures and scheduler status. Platform billing lives separately.
  `veo_growth_samples veo_storage_state veo_background_job_leases database_scheduler.py`

- **Owner archive viewer** ? Read-only access to selected historical contacts, campaigns, purchases, payment records, bot state, contact snapshots and Page history, scoped to the workspace.
  `veo_archive_records src/app/api/workspace/archive/route.ts`
