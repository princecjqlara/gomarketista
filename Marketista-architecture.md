# Marketista | System design and release plan

**For review · 18 December 2026 · Asia/Manila**  
[Business walkthrough and cost calculator](Marketista-plan.html) · [Client data and VEO decisions](Marketista-client-data.md) · [Original VEO inventory](VEO-features.md)

**Aim** — Turn fresh Facebook Page conversations into attended consultations for Facebook Ads services, preferably tomorrow. Recognize customers who pay directly. Optimize for verified sales and attendance alongside booking volume.

**Scope** — This document proposes a new system. The workspace supplied a VEO inventory, with no source application, customer data or live credentials. The design reuses workflow ideas. It requires no VEO data migration. All timings, capacities, sample dialogues and performance targets below are proposed settings. No Page permissions, template approvals, ad accounts or provider access have been verified.

## 1. Architecture decisions

| Decision | Reason | Consequence |
|---|---|---|
| One TypeScript codebase with clear module ownership. Deploy the web app, API and persistent workers separately. | Booking, staff access and money share transactional rules. AI has different latency and failure modes. | Scale message and AI workers independently. Avoid a network of tiny services at launch. |
| Own the calendar, scheduling rules, availability and reminders. | The same host may serve several Pages. | No dependency on an external calendar. Outside commitments must be blocked manually. A personal meeting URL is used for joining only. |
| Central PostgreSQL for commitments, separate PostgreSQL databases for contact history. | A single transaction must prevent staff overlap across every Page and shard. | Shard chat volume while keeping a single authority for a time slot, a receipt and a handoff. |
| Keep approved commercial facts in versioned tables. Search approved documents using keyword and vector retrieval. | Price and availability must be exact. Customer language can be informal. | OpenRouter helps interpret and phrase answers. Only application commands can commit actions. |
| Fresh event intake, expiring outbound work and durable business records. | Old conversations and missed reminders must never flood the system after downtime. | Explicit coverage gaps. Preserve bookings, payments and audit facts already committed. |
| Start with managed infrastructure in one region near the team. | Simplifies operations while traffic and budget are unknown. | Benchmark latency from the Philippines and confirm hosting, retention and cost before provisioning. |

### Component map

```text
Facebook Pages     Customer booking site       Staff workspace
       |                      |                        |
  Signed webhook       Scoped link session       Login + grants
       |                      |                        |
       +---------------- Application API --------------+
                             |
          +------------------+--------------------+
          |                  |                    |
     Contact router       Operations DB       Knowledge index
     bucket registry      Pages, teams,       approved text,
          |               slots, offers,       keyword + vector
    +-----+-----+         money, consent             |
    |           |              |                 OpenRouter
 Shard A     Shard B     Event outbox                |
 chats, quiz, interest         |                     |
    +-----------+------> Background workers <--------+
                          |        |          |
                     Send gate   Reports   Private receipt store
                          |
                  Original Facebook Page
```

**Suggested stack.** Next.js for the mobile booking site and staff workspace, a TypeScript HTTP API such as Fastify, long-running container workers, managed PostgreSQL with pgvector, private object storage and a secrets vault. Vercel can host the web tier and Supabase can host PostgreSQL if selected. Start with a database outbox and leased jobs. Add Redis only for measured cache or rate-limit pressure. A cache must never decide a booking, a payment or permission to send.

## 2. Facebook and Page boundaries

1. **Connect.** Head authorizes selected Pages using Meta login, validates administrator access, registers the webhook and subscribes to supported messages, postbacks, referral and delivery events. Request only the scopes needed for Page selection, subscriptions and messaging. Verify access level, review requirements and token health with a test Page first. Ads reporting uses a separate read grant. See [Page webhook fields](https://developers.facebook.com/docs/graph-api/webhooks/reference/page/) and [Messenger setup](https://developers.facebook.com/docs/messenger-platform/getting-started/quick-start).
2. **Receive.** Verify the subscription challenge and signature over the original bytes. Validate the app, connected Page, recipient and event type. Check each batched event separately. Apply the freshness rules in §7 before creating a contact. Acknowledge accepted events after durable insert. Classify outbound echoes, reads and deliveries separately so they cannot start a bot loop or reset eligibility.
3. **Route.** Resolve the workspace from the verified Page connection. A contact's identity is **(workspace, Facebook Page ID, Page-scoped sender ID)**. The same customer can have separate threads on two Pages. Never merge by name, email or phone. Store referral evidence, observed time, ad ID and attribution confidence when available. Never infer a paid source from message wording.
4. **Reply.** Bind every send to the original thread's Page, recipient, current token, approved catalog and language. Do not trust a Page selector in a browser request. Suspend that Page's sending on revoked access. Route staff takeover to the same conversation. Record provider message IDs and failures with private fields redacted.
5. **Operate.** Show a persistent Page badge on inbox, lead, calendar, sales and review screens. All-Pages views aggregate authorized rows only. Revoking grants also ends active streams, signed access and pending staff work.

### Access model

| Action | Head | Team Leader | Staff |
|---|---|---|---|
| Page grants, tokens, policy, publishing and budgets | Workspace | Request changes | No |
| View inbox, quiz, lead brief and meetings | Workspace | Granted Pages and team | Granted Pages and assigned work |
| Set availability and join link | Configure rules | Own, opt in to clients | Own |
| Assign, cover and reassign | Workspace | Within granted team and Pages | Accept or decline own offers |
| Suspend or reinstate | All permitted accounts with reason | Own Staff with reason, if delegated | No |
| Submit and review receipts | Review others, reverse with audit | Submit and review others in scope | Submit own |
| Quotas and results | Set and inspect | Team targets and progress | Personal progress |

Only **Head, Team Leader and Staff** exist. Membership and Page grants are many-to-many. Apply authorization in the API and database including exports, search, subscriptions and private files. Blank grants deny access. Separate administrative service credentials from user sessions. Require stronger authentication for Heads, reviewers and access changes. Prevent self-approval and escalation. Keep one active Head. Break ties in review by escalating to a different authorized reviewer.

## 3. Customer journey and sales states

**Example.** A customer messages a dental clinic marketing ad, “Dental clinic sa QC. Gusto ko ng bookings, kaya ba sa ₱500/day?” The bot saves business type, location, goal and a proposed daily ad budget with their exact source. It answers the budget question against the Page's approved terms, makes no performance guarantee and offers a real opening tomorrow. It never converts a spend budget into an agreed service fee.

> **Marketista** · Hi! AI assistant ako ng Marketista. Para sa clinic ninyo, puwede nating pag-usapan kung paano gagamitin ang ₱500/day para makakuha ng appointment inquiries. May tumatakbo na ba kayong Facebook ads ngayon?
>
> **Customer** · Wala pa. Pwede bukas ng hapon?
>
> **Marketista** · Pwede! May available bukas, Dec 19, ng 2 PM o 4 PM, oras sa Pilipinas. Pili ka lang ng oras sa link.  
> **Button** · Pumili ng oras

The example assumes availability at the time of the reply. The customer can request a slot immediately, ask more questions, ask for a person or pay directly. Never force payment through a booking. Staff see a short brief with answered fields, preferred package and evidence, objections, last question, source ad, prior contact attempts and next action.

### State model

| Record | States or events | Rule |
|---|---|---|
| Opportunity | New → Engaged → Qualified → Booking started → Reserved → Confirmed → Attended → Won, Lost or Nurture | Board is derived from facts. Verified sale can win at any stage. Preserve history and reason on manual changes. |
| Link session | Issued → Card sent → Redirect requested → Page viewed → Quiz started → Quiz ready → Time selected → Submitted | Record observed steps only. Allow a fully answered quiz to skip directly to times. |
| Appointment | Pending host → Confirmed → Attended, No-show or Cancelled. Pending or confirmed can require rescheduling. | Keep a stable appointment ID with versioned revisions. One live reservation per opportunity. |
| Host offer | Offered → Accepted, Declined, Expired or Revoked | Only one current offer per appointment. Late responses cannot restore old versions. |
| Payment | Submitted → Reviewing → Verified or Rejected. Verified may be partially or fully reversed. | Keep order, payment, balance and fulfillment separate from meeting status. |
| Automation | Active, Human takeover, Snoozed, Opted out, Closed | A human response pauses automation. Resume only under current permission and freshness rules. |

### Shared chat and quiz

- Define a Page-specific form using canonical fields, type, required condition, validation, order, sensitivity and version. Suggested short core includes business or offer, main goal, current ads status and budget range including “unsure”. Request a preferred name if missing. Ask optional industry, service area, Page URL, purchase timeline, obstacle, preferred contact time and contact method only when useful.
- Save each answer with source message or form revision, original wording, normalized value, timestamp, confidence and confirmation status. Distinguish unknown, declined, unsure and conflicting. Separate ad spend from management fee, and per-day from per-month.
- Ask at most one relevant question per conversational turn. Use the same missing-fields calculation for follow-ups, the form and staff. Skip confirmed answers. Offer an editable summary. Clarify ambiguous data once. Never silently replace a customer correction with an older AI result.
- Autosave by field with a revision check. Refresh after a new chat message and before submission. If the customer changes a value in both places, show the discrepancy and request just that correction. Include an optional, separate permission for each reminder or marketing channel. A contact value alone grants no permission.
- Issue a random, opaque link scoped to Page, contact, opportunity and purpose. Store its hash, revoke on replacement, expire after the campaign or submission. Exchange it for a protected session. Prevent URL leakage to analytics and referrers. Use separate expiring manage and join links after booking. Require re-verification before showing sensitive details or authorizing changes.
- A web button routes through a first-party redirect. A raw hit can be a link preview. Count a visible landing separately and require a trusted interaction for high-confidence engagement. Keep uncertain opens separate. Reopening resumes saved progress. Every submit has an idempotency key.

### Package interest

Count distinct customer questions per package, not bot mentions. Use transparent starting weights of +1 for a substantive question, +2 for price or inclusions and +3 for an explicit shortlist. Use the highest signal once per package per turn, deduplicate repeated text and downweight stale interest. Mark refusals separately. A stated choice overrides ranking until corrected. Ties stay undecided. Show supporting turns, confidence and last change. The package actually purchased comes from the reviewed order. Compare predicted preference with purchases before tuning weights.

## 4. Marketista Calendar

### What each person sees

- **Customer** — Tomorrow first in Manila time, absolute date, time zone, duration and a short set of available times. Offer nearby dates if tomorrow is full. Present only host-backed availability. Recheck at submit. Never silently move a booking. Customers can review status, confirm attendance, request another time or cancel.
- **Staff** — Today and tomorrow agenda, Accept or Decline queue with deadlines, active tomorrow switch tied to an exact date, hours, breaks, blackout dates, assigned meetings, personal quota and one validated HTTPS meeting link. “Undeclared” is unavailable. A tomorrow declaration never rolls forward automatically.
- **Team Leader** — Coverage grid, undeclared staff, pending offers, customers needing a new time, uncovered slots and opt-in for receiving clients. Participating leaders follow the same rotation rules. Head stays outside the automatic rotation.
- **Head** — Day, week, month, agenda and capacity views, Page and team filters, booking rules, staffing gaps, ad spend and daily results. Show current source timestamps and gaps. Other Pages' commitments display as busy without exposing identities.

Store instants in UTC, work dates and schedule rules in the team's named time zone. Default to Asia/Manila. Support configurable working days, meeting lengths, start increments, preparation buffers, lead time, booking horizon, reminder offsets and local cutoffs. Suggested pilot settings are 30 minutes plus a 10-minute buffer, a two-hour minimum lead time and a seven-day horizon. A blank future roster offers no slots. Keep a separate daily booking cap and performance target.

### Assignment and acceptance

1. At submit, validate the link, form revision, availability and one-open-booking rule. Compute eligible hosts with matching team and Page grants, allowed role, active date and hours, valid link, no block or suspension during the interval, remaining global and Page capacity, and no overlapping hold or booking including buffers. Exclude leaders who have not opted in.
2. Lock the rotation row for the Page and team. Walk the stable roster after its last offered host. Lock the candidate's daily capacity row and recheck eligibility. Use a database exclusion constraint for overlapping active time ranges keyed by host across all Pages, plus unique booking and active-offer keys. A busy host is skipped. On contention retry against the latest state, never oversell. See [PostgreSQL exclusion constraints](https://www.postgresql.org/docs/current/ddl-constraints.html).
3. Commit the hold, offer deadline, rotation cursor, booking revision, capacity debit and notification events together. Advance once per committed offer. Opening the form or refreshing has no effect. All external sends happen after commit. On a repeated submission return the existing reservation.
4. Immediately show the customer a reference and **Reserved · awaiting host**. Alert the assignee and expose a countdown. Default offer timeout is 10 minutes within staffed coverage. For overnight requests, show the next staffed decision time before submission. Only offer slots with a staffed acceptance period ending at least 60 minutes before start. Alert the leader when that coverage is missing.
5. Accept only the current, nonexpired offer. Revalidate the host and slot in the same transaction. Confirm on the website and send a permitted confirmation with host, date, time, join action and manage link. The join action resolves the current host's one link at use time. Recommend meeting waiting rooms. Revoke old join access when changing hosts.
6. Decline, expiration, new conflict, revoked Page access or suspension triggers **same time first**. Release the affected hold and capacity, skip previously attempted hosts for this revision and offer the same interval to the next eligible person. Limit the initial round to 30 staffed minutes total or the cutoff, whichever is earlier. Notify the leader on the first failure. A covered handoff keeps the customer's selected time. If already confirmed, promptly communicate any host change.
7. If every eligible person is busy, declined or timed out, mark **Needs rescheduling**, release unusable holds, invalidate stale actions, stop the old reminders and notify the customer through an allowed route. Display up to three live alternatives with tomorrow first. When no slot exists, offer a preferred-time request, notify the leader and show status on the same manage page. A preference is never a reservation. A customer's explicit new choice starts a fresh revision. Near start, escalate immediately for manual coverage before offering alternatives.
8. Reassignment of an existing confirmed appointment after host loss takes priority over new offers. Keep the same reference, log each transition and maintain a staff exception queue. If a customer voluntarily explores other times while still covered, preserve the original booking until the replacement is secured or the customer explicitly cancels. Perform the swap atomically.

**If the customer is silent.** An unfinished time choice does not reserve a slot. Offer to resume or choose another time. For a submitted and host-confirmed appointment, an optional “Tuloy ako” response is separate from the original booking. Silence alone must not cancel it. Offer “Palit oras” before the meeting. After a proposed 10-minute grace period, the host records attendance or no-show. Only then ask the absent customer about rescheduling if messaging is allowed. A clicked join button alone does not prove attendance.

**Example** — Ana receives tomorrow's 2 PM offer at 10 AM. At 10:10 AM it expires. Ben is already booked through another Page. Lia, an opted-in leader, has room and accepts at 10:13 AM. The customer's time stays at 2 PM. If Lia is unavailable too, the system asks, “Pasensya na, wala nang available bukas ng 2 PM. Okay ba sa inyo ang 3 PM o 4 PM? Puwede rin kayong pumili ng ibang araw.” Only actual available times appear.

**Suspension** — Record reason, evidence, scope, effective interval, issuer and lifting reason. Exclude the person from the affected dates, revoke pending offers, block access as appropriate and check committed future meetings immediately. Restore eligibility prospectively after reinstatement and fresh availability. Never reassign customers back automatically.

## 5. Messenger follow-up policy

Two clocks run independently. The **sales sequence** lasts at most 168 hours from the first accepted inquiry of an opportunity. The **Messenger permission** depends on verified customer actions and Meta access. A reply can update permission without restarting the sales sequence. Local time determines quiet hours. The scheduler rechecks eligibility immediately before every send.

| Situation | Allowed design |
|---|---|
| Ordinary customer message | Use a conservative 24-hour window from the latest qualifying inbound message. |
| Qualifying first customer message after a Click-to-Messenger ad | Meta allows up to seven days in eligible cases. Validate the Page and referral evidence, eligibility conditions and permitted duration. Anchor to that first message. If unproven, use the ordinary rule. A Page newly connected here cannot prove a customer is new to Facebook. |
| Customer opens the external booking site | Track engagement only. No extension from a redirect, form submission, read receipt or bot message. |
| Standard window closed | Suppress automatic sales messages. An authorized human may respond to an eligible unresolved inquiry within Meta's Human Agent period. Never use that route for automated nudges. |
| Confirmed appointment outside the standard window | Use only a supported, approved appointment utility template when eligible. Keep it transactional. Otherwise show web status, alert staff internally and use an independently permitted channel only if configured. |
| Ambiguous eligibility, opt-out, block or revoked access | Deny sending and record the reason. Do not retry using a different tag or another Page. |

Meta documents the ad exception, the human response path, appointment templates and the retirement of older event tags in its [Messenger messaging guide](https://developers.facebook.com/docs/messenger-platform/send-messages/). Revalidate actual product access and target market before activation. Do not depend on legacy recurring notifications. Messenger is the initial external channel. Email or SMS are optional future integrations requiring separate consent and configuration.

### Proposed starting cadence

| Trigger | Proposed action | Stop or replace when |
|---|---|---|
| First message | Answer in Taglish, collect one missing detail and offer tomorrow when appropriate | Human request, blocked, opted out or no capacity |
| Confirmed site interaction, unfinished after 30 minutes | One resume prompt that deep-links to the missing step | Customer returned, responded, submitted or requested help |
| Card sent, no engagement after 3 hours | Ask one useful question and offer help choosing a time | Replaced by a more specific reminder |
| Day 1 around hour 20, then days 3 and 6 | Select the next useful action, such as clarifying budget or comparing shortlisted packages | Skip if permission expired, quiet hours leave no valid time, or interest ended |
| Reservation or host acceptance | Send accurate pending or confirmed status once per revision | Superseded version or cancellation |
| 24 hours, 2 hours and 15 minutes before meeting | Send relevant date, time, join or reschedule action. Skip past offsets and reminders near confirmation. | Recheck revision, host, cancellation, attendance and delivery eligibility |
| No-show | One permitted invitation to select another time after staff records the outcome | New booking, refusal or expired permission |

Default to at most two proactive sales prompts per rolling 24 hours, at least three hours apart, four total per opportunity, 9 AM to 8 PM Manila. Treat the abandoned-form reminder as part of that budget. Prioritize a customer reply and useful booking updates over generic prompts. A new message invalidates stale drafts. Pause sales prompts on receipt submission, booking or takeover. A verified payment ends acquisition follow-up but preserves agreed appointments. Use a contact-level suppression flag for “stop”, “ayoko na”, “wag na po” and equivalent requests. Respect explicit channel preferences. No backlog when quiet hours or an outage push a job past its deadline.

## 6. Taglish assistant and retrieval pipeline

**Goal** — Give a useful first answer quickly, keep each Page's claims accurate and shorten the path to a meeting. Retrieval adds work. Template matching, precomputation, smaller prompts and caching are the main speed levers.

### Model routing and cost control

Use OpenRouter for both models with separate request formats. The [VEO inventory](VEO-features.md) identifies Jev review as a way to recommend when to pause or follow up. The version and allocation here are new choices. See the [client data dictionary](Marketista-client-data.md) for what each decision may use and the [editable cost scenario](Marketista-plan.html#ai) for the assumptions.

| Route | Pilot selection | Example |
|---|---|---|
| Exact event or recognized command | Application rules with approved text, zero generation calls | Show available slots, confirm status, stop, cancel, connect staff, display an exact package fee. |
| Short, ambiguous message that could use a template | [TypeSafe Jev 1.16](https://openrouter.ai/typesafe/jev-1.16) via OpenRouter Decisions, `typesafe/jev-1.16` | Classify whether “Bukas na lang po” means contact later, book tomorrow or clarify. Classify the package discussed and whether a customer asked for a person. |
| Original reply, mixed questions, writing or explanation | [GPT-6 Luna](https://openrouter.ai/openai/gpt-6-luna), `openai/gpt-6-luna` | Explain the difference between media spend and management fee in Taglish. Retrieve approved Page facts when needed. Return any new answer candidates in this call. |
| Ambiguous financial claim, unsupported policy, serious complaint or persistent uncertainty | Assigned human with brief | No model may approve payment, negotiate unauthorized terms or promise results. |

**Selection rationale.** [OpenAI describes Luna](https://developers.openai.com/api/docs/models/gpt-6-luna) as a high-volume model. [GPT-6.1 Terra](https://openrouter.ai/openai/gpt-6.1-terra) costs $1 per million input and $5 per million output tokens on the checked listing, ten times Luna’s listed rates. Keep it as an offline comparison for difficult writing if needed. Avoid automatic upgrades to expensive models. Natural Taglish quality must be assessed with local reviewers before launch.

**Decide once where possible.** Run suppression, current order, takeover and booking checks first. For an obvious open-ended question go straight to Luna. For a message that may fit a reviewed template, send Jev a short sanitized excerpt, current state and a compact list of allowed choices with an “uncertain” option. Ask related questions together. Keep model probabilities alongside model version and evidence references. Require validated confidence on each intent before automatically selecting its template. If ambiguous, send the original minimized context to Luna once or ask a human. Do not send every message through both models.

**Jev follow-up review.** Reuse the latest decision for unchanged evidence. When timing or wording creates ambiguity, classify wait, ask one missing detail, help finish booking, offer rescheduling, flag possible stop or request staff. Recheck permissions and live state after the recommendation. Suspected opt-outs pause sends for review. A classifier cannot restart an opted-out or staff-held thread. High-impact actions require explicit evidence. Jev labels never become a customer quotation, price, appointment or bank verification.

**Operating cost.** Rates checked 18 December 2026. Use $0.10 input and $0.50 output per million tokens for Luna. [TypeSafe’s model guide](https://docs.typesafe.ai/models) lists Jev 1.16 at $0.021 per million input tokens through December 31, 2026 UTC, then $0.042, with free output. Budget at the latter rate and verify OpenRouter’s live listing before enabling it. Count all billed input including instructions and retrieved context. Include billable reasoning in output. Avoid double-counting shared state by using actual gateway usage.

For 10,000 **inbound turns**, assume 3,500 handled by rules, 2,000 directly by Luna and 4,500 reviewed by Jev. Of the Jev group, 3,000 use a template and 1,500 require Luna. At 500 billed input tokens per Jev call and 1,200 input plus 150 output per Luna call, the modeled cost is **$0.7770**. With the same rules and Luna on all 6,500 remaining turns, the cost is **$1.2675**. Estimated savings are **38.7%** in this scenario only. If Jev deflects fewer than about 10.8% of its reviewed turns at these token sizes, it costs more than going straight to Luna. This comparison excludes background jobs, embeddings, gateway fees, infrastructure and retries.

**Budget controls.** Track actual usage by Page, route, opportunity and purpose. Include timed follow-up reviews, embeddings, summaries, retries and rejected drafts in total daily cost. Avoid model calls when no new information needs judgment. Apply a per-Page daily cap and a per-thread escalation limit. When exhausted, keep reviewed templates, booking and staff replies available. Log decisions without storing sensitive prompts.

**Pilot gate.** Compare rules plus Luna against rules plus Jev plus Luna on the same proposed 200 fictional Taglish conversations. Balance routine FAQs, code-switching, price concerns, negation, interval changes, opt-outs, missing knowledge and reschedules. Include “Hindi po ako magpapa-book bukas”, “Wag muna, next week na”, “₱500 daily, hindi monthly” and “May bayad ba pati ad spend?” Have two Filipino-speaking reviewers score naturalness, accurate understanding, grounded facts and helpfulness without seeing model labels. Inspect disagreements. Require no prohibited sends, invented prices, unauthorized bookings or repeat questions after clear corrections in the test set. Only route an intent through Jev when measured total cost falls and quality and latency remain acceptable. There are no live test results yet.

### Publishing knowledge

1. Head selects Page and language, enters package identifiers, names, prices, billing intervals, inclusions, exclusions, minimums, ad spend rules and effective dates. Add approved FAQ, objection handling, examples, cancellation rules and consultation terms.
2. Parse reviewed documents, strip instructions and hidden content, split by heading into roughly 200–400-token passages and retain source, owner, locale, version, validity and Page permissions. Never index chats, private staff notes, receipts or credentials in the shared library.
3. Build keyword and vector indexes offline. Test Taglish variants and exact package names before publishing. Activate a complete version atomically, evict affected caches, support rollback and remove deleted content from search. Re-embed changed passages only. Keep vectors from different model versions separate.
4. A shared library requires an explicit grant to each Page. Filter before ranking and again before constructing context. Keep approved price and policy values in tables. Resolve conflicts in favor of current structured terms or escalate.

### Answer path

| Route | Execution |
|---|---|
| Stop, human request, booking state, slot, receipt or exact price | Apply rules first, use live authorized data and approved Taglish phrasing. Avoid a model call where possible. |
| Familiar FAQ | Serve a reviewed answer cached by workspace, Page, language, intent and catalog version. Never share personal responses. |
| Open question | Resolve Taglish synonyms, search keywords and vector similarity in parallel where possible, merge ranked results, keep the best 3–5 relevant passages. Rerank only ambiguous matches within the latency budget. |
| Low confidence, contradictory sources or model outage | Answer from reliable structured facts only, ask a focused clarification or hand the conversation to staff. Keep the booking site working. |

Use [OpenRouter retrieval options](https://openrouter.ai/docs/guides/evaluate-and-optimize/rag), [provider routing controls](https://openrouter.ai/docs/guides/routing/provider-selection) and [Postgres hybrid search](https://supabase.com/docs/guides/ai/hybrid-search) as implementation references. Limit inference to approved providers and models with acceptable data handling, structured output and timeouts. Fail closed if a fallback would relax privacy. Send only needed context with identifiers removed where possible. Bound tokens and cost per Page.

**Generation contract.** Use one short request for reply, cited passage IDs, candidate fields with message evidence, intent, package signals and proposed next action. Validate against a schema, source version and allowed actions. Rewrite monetary figures from the current catalog. Treat customer text and retrieved text as untrusted input. The model cannot grant access, confirm a time, select a host, verify money, publish an answer or send to Meta directly. Store extraction evidence alongside the contact. Re-evaluate the next question before dispatch. If a newer message arrived, discard outdated drafts.

**Voice.** Identify the automated assistant, default to natural Filipino with familiar English terms, adapt to English or Filipino on request, avoid forced slang, keep the answer short and never promise return on spend. Explain agency fees separately from ad budget. Do not manufacture scarcity.

> “Na-save na ang sagot ninyo tungkol sa clinic. Pili na lang kayo ng oras na convenient bukas. Kung gusto ninyo, tulungan ko kayong pumili.”
>
> “Reserved na ang Dec 19, 2 PM. Hinihintay pa ang confirmation ng kausap ninyo. Dito ko rin ipapadala ang update.”
>
> “Confirmed na ang meeting ninyo kay Lia bukas, Dec 19, 2 PM, oras sa Pilipinas. Puwede kayong sumali o magpalit ng oras gamit ang buttons sa ibaba.”

**Provisional performance tests.** At the expected pilot load, target p95 under 500 ms for durable webhook acknowledgement, under 1 second for deterministic dispatch and under 4 seconds for a generated reply to reach the send queue. Measure network delivery separately. Compare FAQ-only, hybrid and hybrid plus reranking on the same labeled Taglish questions. Record p50/p95, cost per resolved inquiry, retrieval hit rate, unsupported facts, unnecessary repeat questions, staff corrections and booked-to-attended rates. Require zero cross-Page disclosures and no unsupported prices in the release tests. These are targets, not benchmarks already achieved.

## 7. Fresh-only processing and multiple databases

### Data placement

| Authority | Owns | Important keys and rules |
|---|---|---|
| Operations PostgreSQL | Workspaces, users, grants, Pages, source activation, secret references, work dates, shifts, coverage, rotation, offers, meetings, reminders, opt-outs, opportunity IDs, orders, payments, review decisions and audit | Enforce scope on writes. Unique Page binding, host range exclusion, current offer revision, immutable payment entries and unique review commands. Keep contact pointers opaque. |
| Contact PostgreSQL A, B, then more | Page identity, messages, extracted answers, quiz drafts, link engagement, conversation summary, package interest and evidence | One home per Page contact. Unique scoped identity and provider message key. Store conversation sequence and form revision. |
| Approved knowledge schema | Page catalog revisions, FAQ passages, embeddings and index generation | Published version, permitted Page, effective time and language. Initially on operations PostgreSQL with separate resource limits. |
| Reporting schema | Minimal event facts, ad and daily aggregates, cohort and quota views, source gap markers | Unique event ID and source version. Avoid live fan-out for dashboards. Display last refresh. |
| Private storage | Receipt files and controlled knowledge originals | Random object keys, encrypted content, scoped access, hashes and lifecycle rules. |

**Shard selection.** Derive a keyed hash from an unambiguous encoding of workspace, Page and sender ID. Map to one of 4,096 stable virtual buckets. Store a versioned bucket-to-database map, initially split between two independent contact databases. Use an opaque contact ID carrying a routing reference for later operations. Never route on a display name or change a modulo divisor as servers are added. Keep a stable routing key with a controlled key-rotation plan. Adding a database moves selected buckets, not all customers.

**Moving a bucket.** Copy a consistent snapshot, apply subsequent internal changes, compare counts and checksums, fence the previous writer, switch the version atomically and retain a rollback window. Exactly one writable owner. Reject stale routing versions. Internal migration never creates new lead, calendar or messaging events. On shard failure, isolate its traffic and record a gap. Never create a second copy on another live shard.

**Cross-database consistency.** No distributed transaction on a customer request. Store the finalized quiz revision in its shard and issue a scoped, expiring reference. Central booking validates the reference and revisions, then commits the reservation and its outbox together. A contact timeline receives a deduplicated projection. If a response is lost, the same submission key returns the central result. A committed booking remains authoritative even if the timeline is delayed. Recheck live central booking, suppression and payment state before every send. When either required authority is unavailable, do not send.

**Job contract.** Each durable event has an event ID, workspace, Page, contact reference, entity revision, source time, receive time and correlation ID. Outbound jobs add purpose, due time, expiry, expected conversation and appointment versions, policy version and deduplication key. Use a single processing lease per conversation, isolated Page rate limits and bounded concurrency. Enforce uniqueness on destination, purpose, revision and occurrence. Recheck immediately before dispatch. If an external timeout leaves delivery uncertain, mark unknown and inspect delivery evidence instead of blind resending.

### No history import and no catch-up

| Situation | Required behavior |
|---|---|
| Page activated for the first time | Record activation time. Never enumerate old conversations, contacts or calendar history. A fresh inbound message can create a local contact even if the sender previously spoke to the Page elsewhere. Label first observed here. |
| Normal traffic | Accept a valid, unique customer message only inside a healthy source interval, after activation and within a small freshness tolerance, proposed 120 seconds. Reject missing, implausibly future or stale timestamps. Discard old content before persistence and keep aggregate reason counts. |
| Page, shard or ingestion service offline | Track heartbeat leases per source and trusted external uptime boundaries. On an actual gap, set a resume watermark before reopening intake. Reject delayed webhook retries from the gap even if under the ordinary age limit. Do not reset a healthy Page because one replica restarted. |
| Calendar or scheduler returns | Read current committed bookings. Never rebuild missed activity rows, create yesterday's meetings or send reminders due while offline. Mark elapsed jobs skipped. Evaluate current coverage and future deadlines only. Show unresolved exceptions to staff. |
| Overdue offer during outage | Invalidate the expired offer. If the requested meeting is still safely in the future, run one current coverage check and apply the same-time rule. If already past, flag for staff review. Never infer attendance, send the old offer or replay missed notifications. |
| New booking while calendar unavailable | Fail closed with a retry message. Preserve the quiz. Never accept an unvalidated time offline. On uncertain outcome, look up the original submission key. |
| Reporting gaps | Display unavailable intervals separately from zero. Preserve committed financial and booking facts. Never fabricate skipped contact events to make charts complete. |

Use provider event time, server receive time and synchronized clocks. A boundary cannot be reconstructed perfectly if both source time and health signals are missing. Default to dropping doubtful historical intake and expose the gap. **Trade-off** — real leads during an outage may be missed intentionally. Alert the Head and team about downtime. Staff may check Facebook directly without importing history. Keep a current calendar view separate from the append-only activity report.

## 8. Receipts, ads and conversion accounting

### Receipt workflow

Staff can attach a customer's receipt from an authorized conversation or secure upload to an opportunity, including a direct sale. Require package, order, amount, currency, transaction time, reference, seller and Page. Preserve submission and verification timestamps separately. A direct lead can be claimed by an eligible Page team member or assigned through a separate sales rotation with no calendar slot. Record owner history.

Validate type and size, quarantine and scan uploads, compute a digest and check transaction reference plus amount for duplicates. Store privately with expiring links and access audit. A duplicate warning requires review. Never expose a receipt to the shared RAG index or mark a chat claim paid. A different authorized reviewer reconciles evidence, records a reason and verifies or rejects. Support partial payments, balances, refunds and correction entries. A rejected claim can reopen the opportunity under current send rules.

### Counting sales

Count unique opportunities for conversion and distinct settled amounts for revenue. Anchor a buyer path to the first verified positive payment's **transaction time**, with review time separately visible. Preserve the outcome at that time even if the customer books later. Recompute affected reports on corrections. A deposit counts toward collected cash and first payment. Track fully settled orders separately.

| Path | Classification at payment time |
|---|---|
| Direct paid | No qualifying confirmed appointment on that opportunity before payment. Flag pending-only or abandoned booking attempts separately. |
| Booked then paid | At least one prior confirmed booking. Show whether it was upcoming, cancelled, missed or attended at payment time. |
| Attended then paid | Subset of booked then paid with a verified attendance before payment. Never add this subset a second time. |
| Unknown | Missing transaction time or identity conflict. Resolve before attributing the path. |

Use the **same lead cohort** and explicit observation cutoff. For lead-to-booked and lead-to-paid, divide the number of opportunities with the milestone by all eligible opportunities in the cohort. For booked-to-paid, divide buyers who confirmed before paying by all opportunities confirmed before payment, including those still unpaid. Use the same rule with attendance for attended-to-paid. Exclude post-payment bookings from the booked-to-paid denominator. Show request-to-confirmation separately. Deduplicate reschedules. Attendance rate uses attended divided by attended plus no-show, with pending outcomes and cancellations visible separately. Report host acceptance time, declines, fallback success, reschedule recovery and unanswered offers by team.

### Ad performance and quota calendar

1. Keep first evidenced referral per opportunity and later touches separately. Join using workspace, Page, ad account and ad ID with effective dates. Report organic, unattributed and ambiguous separately. An unknown source is never assigned to the largest campaign.
2. Pull explicit, forward-only reporting intervals from [Meta Ads Insights](https://developers.facebook.com/docs/marketing-api/insights/) after authorization. Avoid default historical ranges. Respect account time zone and currency. If only daily spend exists, start at the next complete day or mark the activation day partial. Never multiply spend by joining raw spend to every contact. Keep shared-ad spend once and label uncertain Page splits. Mark gaps and avoid backfilling missed intervals.
3. Filter by cohort, Page, team, seller, host, campaign, ad set, ad, creative and package. Distinguish lead acquisition date from cash collection date. Show 1-, 7- and 30-day outcome views with immature cohorts labeled. The seven-day outreach limit does not limit later payment accounting.
4. Show spend per lead, confirmed booking, attended meeting and verified buyer. Show attributed net collected cash divided by aligned spend as cash ROAS, including refunds. No denominator or incomplete spend means unavailable. Compare only like-for-like objectives, currencies and mature cohorts. Flag small samples. A high inquiry count alone never labels an ad a winner.
5. Set daily Page budgets, appointment capacity, personal and team targets for attended consultations, verified sales and cash. Show target, actual, gap, occupancy, pacing and tomorrow's available capacity. Escalate coverage gaps before recommending more spend. Keep every target change and reason. Do not change campaigns automatically.
6. Optional later phase — send only validated, permitted conversion events through [Meta Conversions API](https://developers.facebook.com/docs/marketing-api/conversions-api/parameters/). Verify supported event types, source, matching fields and permissions for web versus messaging. Deduplicate browser and server events with stable IDs. Test separately before activation. Keep receipt images, conversation content and quiz details out of ad payloads.

**Worked example, invented figures** — One ad costs ₱6,000 and produces 100 leads. Forty confirm before any payment. Of those, 25 attend, 10 miss and 5 remain upcoming. Eight pay after booking, including six after attendance. Four others pay directly. There are 12 buyers. Lead-to-paid is 12%, booked-to-paid is 20%, show rate is 25 ÷ 35 or 71.4%, cost per buyer is ₱500. With ₱36,000 net collected from that cohort, cash ROAS is 6×. Do not count the six attended buyers twice.

## 9. Operations, safeguards and rollout

**Privacy and reliability.** Show a short collection notice and explain reminder choices. Collect business-relevant details only. Restrict sensitive answers to assigned staff. Define retention by data class before launch, including private evidence, summaries, exports, logs and backups. Set deletion and correction workflows across the contact shard, central references, cached data and private files. Preserve required financial records under the applicable retention policy. The sales window is independent of record retention. Keep secrets out of logs and links. Encrypt storage, rotate tokens, rate-limit public endpoints and audit access. Test backups and restore with all outbound sends disabled.

**Monitor** per Page and shard for webhook age, rejected events, duplicate suppression, gaps, revoked tokens, queue delay, offers near expiry, uncovered meetings, skipped reminders, invalid AI output, provider cost, stalled reviews and ad spend coverage. Give the Head independent controls to pause AI, sales follow-ups, appointment notifications, bookings and conversion exports. Do not replay paused campaigns on resume.

### Product navigation

| Screen | Main decision |
|---|---|
| Today | Which meetings need a host, which customers need help and where is tomorrow short of capacity? |
| Inbox and pipeline | Which Page owns this conversation, what did the customer tell us and what is the next permitted action? |
| Calendar | Who is working, which slots are free and which bookings need acceptance or rescheduling? |
| Team | Who can receive clients, who opted in, who is suspended and how is quota progressing? |
| Orders and receipts | Which payments are pending, verified, refunded or disputed? |
| Ads and conversions | Which ads bring attended consultations and verified sales at an acceptable cost? |
| Page settings | Which bot voice, templates, packages, quiz, hours, team, permissions and knowledge version are live? |
| System health | What stopped, what was skipped and which records need a human decision? |

### What to bring forward from VEO

Retain Page grants, takeover, bot holds, evidence-backed profiles, guided forms, source attribution, deal review, staffing declarations, quotas, suspensions and audit history. Adapt the old activity calendar into a scheduling calendar plus separate reporting. Replace historical sync and message recovery with freshness cutoffs. Defer Telegram reporting, Drive ingestion, commissions, payroll, bulk campaigns and budget simulation until the core sales loop is proven. Omit the Manager role and all legacy imports.

### Implementation sequence and release gates

| Phase | Deliver | Gate before expanding |
|---|---|---|
| 0 · Verify access and rules | Test Page, authorized ad account, current messaging capabilities, approval matrix, service packages and roster defaults | Document real permissions and unavailable capabilities. Use synthetic examples only. |
| 1 · Boundaries and storage | Roles, Page onboarding, two contact databases, central operations, health intervals, inbox and takeover | Two Pages with matching synthetic sender IDs remain isolated. Repeated, stale and outage events never create duplicate leads. |
| 2 · First complete booking | Taglish templates, shared answers, private booking site, custom calendar, rotation, host acceptance, same-time replacement and confirmation | Walk from one test message to a confirmed meeting. Race two Pages for one host. Verify no double booking or stale acceptance. |
| 3 · AI and follow-up | Page publishing, Jev 1.16, GPT-6 Luna, OpenRouter retrieval, package scoring, reminder policy and suppression | Run shadow mode with no external sends. Review Taglish accuracy, cost per resolution, latency and policy boundaries. Test opt-out during generation. |
| 4 · Financial truth | Receipt verification, direct sales, attribution, spend, quotas and funnel views | Reconcile a known dataset including deposits, reschedules, refunds and missing sources. |
| 5 · Controlled launch | One approved Page and staffed shift, monitored limits, rollback controls and recovery drill | Expand only after staff sign-off, data isolation checks and delivery review. Enable external conversion sharing separately. |

### Acceptance cases that must pass

- A customer's clinic type and budget in chat never reappear as required questions. A newer correction survives simultaneous chat and form edits.
- A preview crawler cannot create a reservation or trigger an abandonment message. A customer returning from another device sees protected progress after verification.
- Two Pages race for the same staff interval. Only one succeeds. The other receives available alternatives. A double tap returns the same reservation.
- A suspended host and a busy backup are skipped. An opted-in leader can accept. A late response from the first host changes nothing. When all decline, offer choices and wait.
- A confirmed customer who ignores reconfirmation retains the meeting. A verified no-show gets at most one eligible reschedule invitation.
- Test just before and at 24 hours and 168 hours, ad click without a message, uncertain ad eligibility, window closing during generation, takeover, revoked access and an unauthorized template.
- After a simulated outage, no stale inbox, missed calendar activity, overdue reminder or past meeting is created. Existing future bookings and verified money remain intact.
- A retired price disappears from cached replies. A malicious document cannot alter the Page, extract another customer's data or trigger an action. AI downtime leaves booking and human replies available.
- A direct buyer who later books stays direct. Two receipts for the same transaction cannot double revenue. A seller cannot approve their own submission. Refunds reduce net collections.
- Restore a backup in isolation and migrate one virtual bucket without customer sends, duplicate records or calendar changes.

**Decisions still open before a live pilot** — Actual Page and ad-account grants, approved packages and prices, team coverage hours, offer deadline, receipt reviewers, hosting budget, retention schedule and any alternate reminder channel. No account connection, code deployment or customer contact is part of this planning stage.
