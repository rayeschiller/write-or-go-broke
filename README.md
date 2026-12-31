# Write or Go Broke

A mobile-friendly 30-day standup writing challenge signup site for Vercel.
Static assets live in public/; api/ contains serverless signup and removal functions.

## Storage

Signups are JSON documents in a private Vercel Blob store connected to this project.
BLOB_READ_WRITE_TOKEN is server-only and injected by Vercel. Hashed email paths,
non-overwriting uploads and conditional deletion preserve duplicates and removal
matching. Persistent private counters limit an IP to 20 requests per 10 minutes;
optimistic concurrency prevents simultaneous requests from bypassing the counter.
No contact details, credentials or storage URLs are exposed to the browser or GitHub.
Existing records in the previous Sites deployment are left intact.

## Deploy

Import the repository into Vercel and connect its private Blob store. The included
vercel.json builds public/ plus API functions. Builds fail if the storage binding is
missing. No external database integration or schema migration is needed.

## Validation

npm ci; npm test. npm run build requires the connected store environment variable.
API checks cover validation, duplicates, removal matching, rate limits and failures.

## January 2027

The new round runs January 1–30 with a midnight Pacific deadline. Registration
opens when the November 22–December 21 round ends and closes when January begins.

- From December 22 through December 31, November participants can use
  [the free leaderboard](https://write.rayeschiller.com/cohort?cohort=november-2026)
  with their existing login.
  Each 10-minute check-in adds one day to their November writing total. Missing
  a day costs nothing. **Nov results** keeps the original 30-day scores and
  Venmo amounts. Free check-ins close at midnight Pacific on January 1 and
  never create a January request. During the extension, November writers who
  haven’t checked in get reminders at 9 am and 7 pm Pacific. **Email reminders**
  on the leaderboard keeps their existing opt-out or evening-only setting.
- Share [the renewal link](https://write.rayeschiller.com/extend) with founding
  and November writers, including founders who skipped November. Writers sign
  in with their existing email or phone and password. Only **Request my January
  spot** saves a request. Their login, earlier writing and reminder choices stay
  connected. Use email for a shared phone number.
- Use **November Venmo payouts** in `/admin` to see who is still owed money.
  After sending the full return in Venmo, use **Record Venmo payout** and enter
  the date sent and an optional reference. The remaining balance becomes zero.
  The final return stays on the scoreboard. Undoing the mark restores the
  balance and leaves an entry in the admin history. To keep settled amounts
  consistent, enrollment and check-in corrections require undoing the affected
  cohort's payout marks first. Under **Founding cohort** open **Balances &
  payouts** to record any remainder after an earlier November rollover.
- [January renewals](https://write.rayeschiller.com/admin?cohort=january-2027&view=extensions) keeps each
  returning writer's request time in Pacific time, prior cohorts and status.
  Filter by **Awaiting payment**, **Ready to enroll** or **Enrolled**. Pending
  includes everyone still awaiting enrollment. The earlier rosters and November
  payout list show matching January renewal statuses.
- Confirm each fresh $150 Venmo payment before enrolling the writer. Enrollment
  triggers the production welcome email. A November payout can happen before or
  after the request. No November balance carries forward.
- The homepage accepts new writers for January. Both signup paths use the
  January roster. Scheduled email reminders run during the active round.

### January cohort emails

Open [Cohort emails](https://write.rayeschiller.com/admin?cohort=january-2027&view=emails)
to preview, edit or pause a message. Save changes for each day. The five
messages start enabled and use `hello@rayeschiller.com` for sending and
replies. Test messages use the current draft and go only to the owner's
Gmail account. Tests never count toward scheduled sends.

- Days 1, 7, 15 and 23 use the first eligible reminder slot, normally 9 am
  Pacific or 7 pm for evening-only writers. Day 30 uses 7 pm for everyone.
  The other slot still sends the usual reminder if the writer needs it.
- Every email goes individually to a paid, enrolled writer with email on.
  A check-in does not suppress a cohort message. On Day 30, writers who
  have checked in see the thank-you without the linked reminder line.
- Square brackets create the check-in or leaderboard link shown in Preview.
  The optional top three on Days 15 and 30 use the live leaderboard at send
  time. They are off by default. Payouts remain manual.
- The existing reminder cron uses one delivery record per writer and slot.
  The admin counts show provider acceptance, failed attempts and unconfirmed
  sends. Pausing a message leaves regular reminders running.

### Local review

Run `node --experimental-test-module-mocks scripts/preview-january.mjs` on Node 24.
Open [cohort emails](http://127.0.0.1:4317/preview/emails),
[the November writer](http://127.0.0.1:4317/preview/writer),
[the free leaderboard](http://127.0.0.1:4317/preview/free),
[the founder who skipped November](http://127.0.0.1:4317/preview/founder),
[January renewals](http://127.0.0.1:4317/preview/renewals) or
[the payout tracker](http://127.0.0.1:4317/preview/admin). These use sample
records held in memory and a simulated December 24. Restart to reset the demo.
The preview disables external email delivery and replaces Venmo links.

## Owner dashboard

/admin lists real signups and manually tracks full $150 Venmo payments. The owner
access link carries a random access key in its URL fragment, which is removed from
browser history before a same-origin sign-in request. The key is stored only as an
encrypted production environment variable. It is never embedded in public source.
A signed, Secure, HttpOnly, SameSite=Strict cookie lasts 7 days. Every admin API
authenticates the session; write requests also require a matching HTTPS origin.
Private responses are never cached. Cohort payments live in separate folders in the private store. Conditional writes prevent stale tabs from overwriting
changes. Payment marks are manual, reversible, and never initiate a money transfer.

Keep the owner link private. Rotating ADMIN_ACCESS_KEY invalidates existing sessions.

Paid participants can be explicitly enrolled in each challenge. Enrollment is
stored alongside payment state with a cohort ID and timestamp. Unpaid enrollment is
rejected server-side. Undoing payment clears enrollment; undoing enrollment preserves
payment. Existing paid records remain unenrolled until the owner chooses to enroll.

## Participant login and daily check-ins

/challenge supports a password with either signup email or US phone. No phone/email
knowledge alone can claim an existing record. After paid enrollment, the admin
creates a private 72-hour setup/reset link and sends it to that signup contact.
The one-use token is stored as a hash, consumed with an ETag-conditional write,
and removed from browser history before activation. Passwords use salted scrypt.
Sessions are Secure/HttpOnly/SameSite cookies, independently signed with the
PARTICIPANT_SESSION_SECRET environment variable. Resetting the password revokes
old sessions; account access is tied to the signup creation timestamp.

Returning participants can use **Forgot password?** on /challenge to request a
one-hour, single-use link at their signup email. Delivery uses the production
Resend configuration (`RESEND_API_KEY`, `REMINDER_FROM`, optional
`REMINDER_REPLY_TO`). First-time account setup still uses the enrollment link.

Login attempts are limited by IP and contact. Shared phone numbers must use email.
Participants can view their own writing and posts shared with their cohort. Check-ins require current paid
enrollment and a server-confirmed active challenge date. The server derives today's
date from the configured cohort timezone; clients cannot choose past/future dates.
One immutable check-in document per person/date makes repeat requests idempotent.
All Venmo transfers happen outside the app. SMS delivery is disabled.

The founding cohort used the owner-configured October 19 schedule.
Later cohorts use fixed dates in `lib/cohorts.js`. Check-ins stay closed until both values are confirmed. Settings
lock when the challenge starts. The cohort is exactly 30 calendar days, including
DST transitions. Each check-in confirms at least 10 minutes of standup writing.
