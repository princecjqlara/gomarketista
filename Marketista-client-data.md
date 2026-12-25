# Marketista | Client data and VEO feature decisions

**Planning draft · 18 December 2026** · [Business plan and cost calculator](Marketista-plan.html#ai) · [Architecture](Marketista-architecture.md) · [VEO inventory](VEO-features.md)

## What the team should see before a call

**Illustrative record only** — A prospect messaged the Marketista Page about a dental clinic. No real customer data was used.

| On the appointment brief | Example | How we know |
|---|---|---|
| Business and offer | Dental clinic, Quezon City. Specific treatment unknown. | Customer message |
| Desired result | More appointment inquiries | Customer message |
| Ads experience | No active ads. Previous campaigns unknown. | Customer message |
| Ad budget | ₱500/day. ₱15,000 for a hypothetical 30 days. Agency fee undecided. | Stated daily amount and separately labeled calculation |
| Package interest | Asked twice about Growth and once about Starter. Leaning Growth, no selection. | Customer questions, with links to the relevant messages. Illustrative package names. |
| Main concern | Whether the fee includes advertising spend | Customer question, no assumption that price is a barrier |
| Availability | Requested Saturday afternoon. Reserved Dec 19 at 2 PM Manila, Lia accepted. | Request plus calendar confirmation |
| Next useful question | “Anong service ang priority ninyong i-promote, at ilang bagong appointments ang kaya ninyo bawat linggo?” | Suggested for the consultation |
| Attribution | Ad ID missing, source unknown | No confirmed referral |
| Payment | No verified payment | Order ledger |

**What the customer sees** — Confirm their time and offer a correction link. Skip questions about clinic type, location, goal, current ad status and daily budget. Leave detailed treatment economics for the call. A missing phone number, unselected package or unknown attribution must not prevent a booking.

## 1. What VEO actually gives us

The supplied [VEO inventory](VEO-features.md) describes **66,978 Page contacts**, **4,219 estimated contact hours** and **917 populated profile records out of 3,912 profile-processing rows**. Those are different populations. They cannot establish a sales conversion rate or how accurately the underlying AI worked. Start Marketista counters at zero.

The inventory names `veo_jev_reviews` for follow-up decisions. It does not identify the deployed model version, prompts, thresholds, pricing or credentials. The selections below are new recommendations. No source code, historical conversations, database dump, interactive inventory or 1,868-entry field CSV was supplied.

| VEO capability and evidence | What to carry forward or change | Priority |
|---|---|---|
| Page identity and grants · `pages`, `user_pages`, `contacts` | Isolate contacts, settings, templates and staff permissions per Page. One user can serve multiple Pages. | Pilot |
| Guided forms · `chatbot_contact_states` | Reuse answers across chat and quiz. Record skips and corrections. Replace video-specific questions with Facebook Ads qualification. | Pilot |
| Evidence-backed profiles · `veo_contact_demographics`, `veo_contact_details` | Show the exact answer and who corrected it. Focus on business context and stated preferences. | Pilot |
| Lead stages and tags · `messenger_lead_stage_events` | Show current owner, next action, stage age, lost reason and stale assignments. | Pilot |
| Human takeover · `veo_jev_reviews`, `chatbot_interruption_events` | Jev recommends wait, help, follow up or stop. Humans control takeover. A rules check has the final say. | Pilot |
| Knowledge and trials · `chatbot_knowledge_chunks`, `chatbot_reply_events` | Publish reviewed Page content, test Taglish answers privately, measure cost per outcome. | Pilot |
| Timing · `contact_interaction_hourly_stats` | Rank observed response periods only with enough fresh activity. Honor a stated time first. | After enough replies |
| Intake rotation · `veo_client_offers`, `veo_client_claims` | Atomic host offers, deadlines, declines, same-time replacement and reschedule requests. | Pilot |
| Staffing · `veo_attendance`, `daily_poll_answers`, `veo_member_suspensions` | Put tomorrow’s declaration inside Marketista. Recheck blocked hosts and alert leaders about uncovered times. | Pilot |
| Receipts · `veo_deal_reviews`, `veo_receipts`, `veo_payments` | Private evidence, independent verification, deposit and refund ledger, buyer path at first verified payment. | Pilot |
| Ad sources and spend · `ad_referral_events`, `ad_daily_spend` | Keep first evidenced source, later touches, spend completeness and cost per attended or paid lead. | Pilot |
| Daily targets · `veo_operating_quotas`, `veo_page_daily_capacity` | Show tomorrow’s staffed slots beside bookings, remaining quota and today’s spend. | Pilot |
| Audit and operations · `veo_audit`, `veo_event_inbox`, `veo_growth_samples` | Protect against duplicates. Alert on stale data, Page outages, queue delays and database growth. Skip backlog replay. | Pilot |
| Package experiments · `chatbot_pricing_assignments`, `chatbot_pricing_outcomes` | Keep one approved message variant per opportunity. Compare attendance and verified sales by variant. | Next |
| Summaries and projections · `contact_profile_snapshots`, `contact_conversion_cache` | Generate a pre-call brief first. Require enough labeled outcomes before predicting purchase probability. | Brief first |
| Shift reports and forecasts · `veo_shift_reports.py`, `member_capacity.py` | In-app digest of tomorrow’s gaps, missed handoffs and unresolved payments. Forecast only when data is complete. | Next |
| Drive knowledge and media · `chatbot_knowledge_documents`, `chatbot_media_assets` | Reviewed document sync and approved case-study cards. Exclude customer receipt media and revoke unpublished content. | Later |
| Order delivery · `veo_order_work` | After payment track campaign onboarding, responsible specialist, missing assets and agreed launch target. | Next |

**Leave out** — Manager permissions, backfills, legacy archive imports, employee payroll, automatic receipt approvals, mass follow-up campaigns and unrelated VEO programs. Telegram can wait. The inventory establishes that features existed, not that they can be copied into this workspace.

## 2. Client data dictionary

Keep the profile in four layers. **Observed** means supplied by a channel or recorded action. **Stated** means provided by the customer. **Derived** means a computation or estimate. **Verified** requires an authorized system or reviewer. The UI should display these labels alongside the data.

### A. Observed automatically

| Field group and proposed keys | Capture point | Permitted use and limits |
|---|---|---|
| Identity · `workspace_id`, `page_id`, `psid`, `contact_id` | Verified Messenger event | Resolve one Page contact. Never join Pages by name or mobile number. |
| Display · `platform_name`, `avatar_ref` | Only when available and permitted | Inbox display. A chosen name can override the display. Omit unavailable values. |
| Source · `referral_id`, `ad_id`, `first_touch_at`, `last_touch_at` | Verified referral or message context | Attribute only documented evidence. A click alone cannot prove customer identity. |
| Campaign · `ad_account_id`, `campaign_id`, `ad_set_id`, `creative_id`, `currency` | Authorized ad metadata when a reliable join exists | Evaluate acquisition. Keep advertiser spend separate from the client’s proposed budget. |
| Conversation · `message_id`, `direction`, `sent_at`, `actor_type`, `text_ref` | Accepted fresh events | Timeline, duplicate protection and evidence. Only inbound customer text supports stated answers. |
| Contact activity · `first_seen_at`, `last_inbound_at`, `last_staff_reply_at` | Valid local messages | Local first observation may be a returning Facebook user. Never infer historic activity. |
| Permissions · `basis`, `evidence_id`, `allowed_until`, `opt_out_at`, `takeover_at` | Customer actions, Page capability and staff actions | Send eligibility and suppression. A separate opt-in is necessary for each optional channel. |
| Booking progress · `link_id`, `redirect_at`, `visible_at`, `interaction_at`, `step`, `last_progress_at` | First-party link and booking page | Distinguish crawler activity, visible visit and real progress. Use opaque link references only. |
| Quiz · `form_version`, `field_revision`, `skipped_keys`, `submitted_at` | Autosave or final submission | Resume, deduplicate and calculate friction. A skip does not mean no. |
| Automation · `job_id`, `purpose`, `scheduled_at`, `result`, `reason`, `model_version`, `token_cost` | Scheduler, provider and delivery events | Explain what was sent, suppressed or failed. No full prompts or secret URLs in telemetry. |

### B. Ask progressively, only if missing

| Question or fact | Proposed values | Timing |
|---|---|---|
| Preferred name | Short display name | Ask if useful. Preserve a nickname. |
| Business or offer | Business type, name if volunteered, priority product or service | First useful question. Accept “still planning”. |
| Goal | Messages, appointments, online sales, walk-ins, awareness, other | Early chat or quiz. Allow multiple goals with one priority. |
| Ad activity | Never tried, paused, running, unsure | Early chat or quiz. “Wala ngayon” leaves previous experience unknown. |
| Planned media budget | Amount or range, PHP or other currency, daily or monthly period, unsure | Early chat or quiz. Accept a range or “need advice”. |
| Service fee comfort | Separate range, flexible or undecided | During pricing discussion only. No guessed affordability. |
| Market | Business location, target areas, delivery radius, online coverage | When geography matters. Avoid a private home address. |
| Offer economics | Typical order value, gross margin range, repeat purchase pattern | Optional in consultation. Never infer from industry. |
| Target outcomes | Target leads or sales per period, weekly fulfillment capacity | During consultation. Ask for realistic operating limits. |
| Past ads | Previous spend period, inquiries, sales, measured cost, reporting source | Only if they have run ads. Keep self-reports labeled. |
| Pain point | Low-quality inquiries, high costs, slow replies, tracking, no strategy or other | Ask after answering the original question. |
| Timeline | Launch target, seasonal deadline, urgency in customer’s own words | For planning. An urgent inquiry carries no promise of delivery. |
| Decision process | Role in the project, other attendees or approvers | Optional during scheduling. No guessing from profile. |
| Package preference | Explicit choice, shortlist, rejected options, objection and reason | During package discussion. Keep curiosity separate from selection. |
| Existing assets | Page or store URL, creative availability, website, lead form, tracking readiness | Optional for consultation. Never request credentials or access tokens. |
| Lead handling | Who replies, typical response time, booking process, CRM readiness | During consultation or onboarding. |
| Contact preferences | Language, stated contact hours, preferred channel and time zone | Adapt immediately. Do not make an alternative channel mandatory. |
| Contact route | Optional email or mobile, verification status, purpose, permission time and revocation | Only for an agreed purpose. Keep separate from marketing consent. |
| Meeting choice | Selected slot, date, time zone and explicit submit | Required for an appointment. A customer can buy without this. |

**Recommended quiz policy** — Offer business, goal, ads status and budget as the four useful prompts. Skip answered fields and allow “unsure” or “discuss on call”. Show at most two prompts at a time. Only a valid scoped booking session, necessary disclosures, the customer's chosen slot and explicit submission are essential to request a reservation. Never hold an appointment hostage to optional profiling.

**When chat and quiz disagree** — Store the exact source reference, timestamp, normalized value, unit, status, editor and revision per answer. A clear latest customer correction supersedes old evidence without erasing the audit trail. If the budget was “₱500” and the period is missing, ask only “Daily po ba o monthly ang ₱500?” Avoid repeating declined questions. A manual correction is visible to the host, while any dispute stays open for clarification.

### C. Calculate and label estimates

| Derived field | Calculation or decision | Guardrail |
|---|---|---|
| Missing questions | Applicable fields minus answered, declined and intentionally deferred fields | Keep a separate completeness measure. A deferred answer is still unknown. |
| Profile coverage | Confirmed applicable core answers ÷ applicable core fields | Show “2 of 4 known”. Report unknown and deferred separately. Never rank customer worth by completeness. |
| Monthly spend scenario | Daily ad amount × selected active days | Label the day count. Preserve the actual amount, range, units and currency. |
| Package interest | Count unique customer questions per offer and weight intent using [architecture §3](Marketista-architecture.md). | Exclude bot mentions, negations and repeat sends. Explicit choice wins. Keep the purchased package separate. |
| Actual objection | Link a customer statement to fee, timing, trust, budget, decision partner or unclear | A price question alone is not an objection. Show the quotation and let staff correct. |
| Contact time estimate | Count distinct active dates per local three-hour block over a recent 30-day period. Start after activity on at least three different dates. | Show sample size, ties and freshness gaps. Use stated preference first. Never reopen an expired window. |
| Booking readiness | Customer requested a time, started the form, is comparing options, needs help or is undecided | Show why. A readiness label is neither a probability nor an excuse to exclude someone. |
| Next action | Apply suppression, current booking and payment rules, then consider the latest question and missing information. | Show reason and deadline to the assignee. A staff override cannot bypass permission. |
| Form abandonment | Trusted interaction plus 30 minutes without progress or completion | Ignore previews, submitted sessions, takeover and recent replies. Count once per attempt. |
| Pre-call brief | Summarize confirmed facts, uncertain points, objections, important questions and next step | Regenerate only on meaningful changes. Link to supporting messages and mark outdated versions. |
| Prior campaign metrics | Reported spend ÷ reported leads, sales ÷ reported leads and reported sales value ÷ spend | Same period and currency only. Mark client-reported. Missing inputs or zero denominator mean unavailable. |
| Break-even cost per lead | Average order value × gross margin fraction × lead-to-sale fraction | Optional rough scenario for the call. Excludes other costs and repeat purchases. Use client inputs only, no guaranteed outcomes. |
| Buyer path | Compare the first verified positive transaction time to earlier confirmed and attended appointments | Direct or booked. Attended is a subset. Apply corrections after review. |
| Attribution quality | Confirmed source, ambiguous, no evidence or coverage gap | Incomplete data stays visible. Never assign a sale to an ad based on message content alone. |

### D. Staff and system verification

| Owner | Authoritative fields | What they unlock |
|---|---|---|
| Calendar | Reservation ID, slot range, assigned host, acceptance deadline, booking version, acceptance and cancellation times | Trusted availability and current confirmation |
| Host | Attendance status, notes, outcome, agreed next action, due date, lost reason | No-show recovery and pipeline movement |
| Team Leader | Reallocation, exception reason, coverage response, handoff acknowledgments | Missed handoff recovery and team accountability |
| Seller | Order, package, agreed fee, payment reference, transaction date, receipt evidence reference | A claim awaiting independent review |
| Different authorized reviewer | Decision, amount, currency, transaction time, reviewer, reversal and reason | Collected cash, payment milestone and buyer attribution |
| Onboarding specialist with Staff or Team Leader access | Approved scope, assets received, access invitation status, agreed launch target | Post-sale fulfillment without collecting passwords in chat |

**Access** — The client can view and correct their own answers through a protected session. Assigned Staff see relevant details on granted Pages. Team Leaders see their granted team scope. Head controls publishing, permissions, budgets and retention. Redact contact details in broad reports. Receipt evidence stays private. Grant access by purpose, never via a shared model index.

**Do not request by default** — Personal age, gender, family status, income, political or religious views, identification documents, passwords, card details or private patient data. The goal is to understand the advertiser’s business. For a clinic, ask about aggregate appointment capacity without patient records. Exclude unnecessary personal data from extracted fields and provider requests. Review retention rules before any live intake.

## 3. Additional features worth building

1. **Daily exception list.** Rank unaccepted meetings nearing cutoff, no-cover situations, unanswered customer questions, duplicate receipts and tomorrow’s Page staffing gaps. Each issue has one owner, a due time and a resolution.
2. **Why this package?** Show topic counts and supporting customer turns next to the suggested package. Record the actual sale and which recommendation was corrected. Avoid mistaking repeated confusion for purchase intent.
3. **Ad-to-conversation report.** For each ad, compare main goals, repeated questions, booking completion, attendance, verified payment and refund rate. Flag ads that generate many inquiries but little attendance. Show cohort sizes and gaps.
4. **Lost-lead review.** Separate no availability, timing, service mismatch, price explicitly declined, needs approval, unanswered message, no-show and unknown. Customer silence stays unknown. Compare loss reasons by step and Page.
5. **Question friction.** Track how often a question was already answered, repeated unnecessarily, skipped, corrected or followed by abandonment. Review the wording before adding more questions.
6. **Coverage forecast.** Compare tomorrow’s staffed appointment capacity with existing reservations and recent comparable days. Show observed sample sizes. With sparse history show actual capacity only.
7. **Knowledge gaps.** Group unresolved questions by Page without personal identifiers. Head approves new answers and a Taglish regression test before publication. No automatic learning from private chats.
8. **After-sale checklist.** Stop sales nudges on verified payment. Open a private onboarding checklist for the agreed package. Track missing creative assets, authorized business access, campaign goals and the first review date.

## 4. Pilot measures

| Measure | Definition |
|---|---|
| Useful profile coverage | Leads with stated business and goal ÷ fresh leads. Also report per-field known, unsure, declined and unasked counts. |
| Unnecessary repeat rate | Questions repeated despite a valid current answer ÷ all questions asked. Exclude requested corrections. |
| Link recovery | Unfinished attempts later submitted following a prompt ÷ eligible unfinished attempts actually prompted. Report an unprompted comparison group before claiming impact. |
| Model cost per attended meeting | Total billed AI cost for a mature lead cohort ÷ attended meetings from that cohort. Report model route, retries and budget overages separately. |
| Service quality | Staff-rated natural Taglish, answer correctness, correction rate, response latency, misses on stop requests and agent escalations. |
| Coverage and conversion | Same-time rescue rate, reschedule acceptance, attendance, direct and booked buyers, refunds, attributed spend and missing intervals. |

All denominators must be visible. Empty denominators display as unavailable. Monitor opt-outs and customer complaints beside bookings. A cheaper flow only wins if customer experience and outcomes hold up.
