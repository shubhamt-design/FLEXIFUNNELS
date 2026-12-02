# Approved ALL template library

Generated 2026-12-02 07:44 UTC from `file`. 14 of 15 templates matched ALL/APPROVED.

| Category | Templates |
|---|---|
| Registration / Confirmation | 1 |
| Reminder (before the session) | 2 |
| Live now / Joining link | 1 |
| Closing / Offer deadline | 1 |
| Connect with mentor / expert call | 1 |
| Replay / Recording | 1 |
| Payment / Checkout follow-up | 1 |
| Onboarding / Access delivery | 1 |
| Feedback / Survey | 1 |
| Renewal / Plan expiry | 1 |
| Document / Resource delivery | 1 |
| Service / Support update | 1 |
| Uncategorized | 1 |

**1 need a human look** (weak match or a close call between two categories).


## Registration / Confirmation

_Confirms a seat after signup. Sent immediately on registration._

### `workshop_reg_confirm_v3` (en)

- **CTA:** Add to Calendar → https://calendar.google.com/x
- **Score:** 20.4 (next: reminder 4.0)
- **Matched:** name:'confirm'; body:'registration is confirmed'; body:'save this message'; cta:'add to calendar'; url:'calendar.google'
- **Body:**

  Hi {{1}}, your registration is confirmed for the Flexi Genie workshop on {{2}} at 7 PM IST. Save this message, we will send the joining link here.


## Reminder (before the session)

_Nudges a registrant ahead of a session that has not started yet. Day-before, same-day, T-minus-hours._

### `workshop_reminder_1hr` (en)

- **Score:** 25.6 (next: payment_followup 6.4)
- **Matched:** name:'remind'; name:'1hr'; body:'in 1 hour'; body:'gentle reminder'; body:'reminder'; body:'be on time'
- **Body:**

  Gentle reminder {{1}} - the workshop starts in 1 hour. Please be on time, we begin sharp at 7 PM.

### `workshop_reminder_tomorrow` (en)

- **Score:** 18.6 (next: payment_followup 6.4)
- **Matched:** name:'remind'; name:'tomorrow'; body:'starts tomorrow'; body:'don't forget'
- **Body:**

  {{1}}, your workshop starts tomorrow at 7 PM IST. Don't forget to keep a notebook ready.


## Live now / Joining link

_The session has started or is about to. Carries the actual join link._

### `we_are_live_join_now` (en)

- **CTA:** Join Now → https://flexifunnels.com/zoom-join
- **Score:** 51.6 (next: reminder 5.0)
- **Matched:** name:'live'; name:'join'; name:'we_are_live'; body:'we are live'; body:'click to join'; body:'join the session'; body:'entry closing'; cta:'join now'
- **Body:**

  {{1}}, we are live now! Click to join the session before the entry closing in 10 minutes.


## Closing / Offer deadline

_Scarcity and deadline pressure on an offer: price rising, bonus expiring, last chance to enrol._

### `offer_closing_midnight` (en)

- **CTA:** Enrol Now → https://flexifunnels.com/checkout
- **Score:** 51.4 (next: payment_followup 4.2)
- **Matched:** name:'clos'; name:'offer'; name:'midnight'; body:'offer closes'; body:'closes tonight'; body:'last chance'; body:'price goes up'; cta:'enrol now'
- **Body:**

  Last chance {{1}} - the offer closes tonight at midnight and the price goes up tomorrow.


## Connect with mentor / expert call

_Invites a 1:1 conversation with a human: mentor, coach, expert, counsellor, sales or support call._

### `connect_mentor_call` (en)

- **CTA:** Book a Call | Talk to Expert → https://calendly.com/flexifunnels/mentor | +919999999999
- **Score:** 52.2 (next: registration 0.0)
- **Matched:** name:'mentor'; name:'call'; body:'book a call'; body:'clear your doubts'; cta:'talk to expert'; cta:'book a call'; url:'calendly.com'
- **Body:**

  Hi {{1}}, our mentor can help you pick the right plan. Book a call at a time that suits you and clear your doubts.


## Replay / Recording

_Shares a recording or replay after the session, usually with an expiry._

### `replay_24hr` (en)

- **CTA:** Watch Recording → https://flexifunnels.com/replay
- **Score:** 41.0 (next: reminder 4.8)
- **Matched:** name:'replay'; body:'here is the recording'; body:'you missed'; body:'available for 24 hours'; cta:'watch recording'; url:'/replay'
- **Body:**

  {{1}}, you missed the session. Here is the recording, available for 24 hours only.


## Payment / Checkout follow-up

_Payment pending, failed, abandoned checkout, EMI or instalment chase._

### `payment_pending_retry` (en)

- **CTA:** Pay Now → https://flexifunnels.com/checkout/resume
- **Score:** 45.8 (next: closing 13.6)
- **Matched:** name:'payment'; name:'pay'; name:'pending'; body:'payment is pending'; body:'complete your payment'; cta:'pay now'; url:'/checkout'
- **Body:**

  {{1}}, your payment is pending. Complete your payment to confirm your seat.


## Onboarding / Access delivery

_Post-purchase welcome: login details, dashboard access, course or community access._

### `course_access_login` (en)

- **CTA:** Login Now → https://app.flexifunnels.com/login
- **Score:** 52.6 (next: registration 0.0)
- **Matched:** name:'access'; name:'login'; body:'login credentials'; body:'here is your access'; body:'thank you for your purchase'; cta:'login now'; url:'/login'; url:'app.'
- **Body:**

  Thank you for your purchase {{1}}. Here is your access - login credentials are below.


## Feedback / Survey

_Asks for a rating, review, testimonial or survey response._

### `feedback_nps` (en)

- **CTA:** Give Feedback → https://forms.gle/x
- **Score:** 45.6 (next: registration 0.0)
- **Matched:** name:'feedback'; name:'nps'; body:'share your feedback'; body:'how was your experience'; cta:'give feedback'; url:'forms.gle'
- **Body:**

  {{1}}, how was your experience? Share your feedback in 2 minutes.


## Renewal / Plan expiry

_Subscription or plan is about to lapse, or has lapsed. Asks to renew._

### `plan_expiry_7day` (en)

- **CTA:** Renew Now → https://app.flexifunnels.com/billing
- **Score:** 39.2 (next: closing 4.8)
- **Matched:** name:'expiry'; name:'plan'; body:'your plan expires'; body:'renew your plan'; cta:'renew now'; url:'/billing'
- **Body:**

  {{1}}, your plan expires in 7 days. Renew your plan to keep your funnels live.


## Document / Resource delivery

_Delivers a file or asset: invoice, receipt, certificate, PDF, ebook, slides, bonus resource._

### `invoice_delivery` (en)

- **CTA:** View Invoice → https://app.flexifunnels.com/invoice/{{1}}
- **Score:** 38.0 (next: live_joining 4.8)
- **Matched:** name:'invoice'; body:'your invoice'; body:'download your'; cta:'view invoice'; url:'/invoice'
- **Body:**

  Hi {{1}}, your invoice for order {{2}} is ready. Download your receipt below.


## Service / Support update

_Operational, non-promotional notice: ticket update, schedule change, cancellation, technical issue, OTP-style alerts._

### `session_rescheduled` (en)

- **Score:** 24.0 (next: registration 0.0)
- **Matched:** name:'resched'; body:'has been rescheduled'; body:'we are sorry for the inconvenience'; body:'new date and time'
- **Body:**

  {{1}}, the session has been rescheduled. The new date and time is {{2}}. We are sorry for the inconvenience.


## Uncategorized

### `random_ping` (en)  ⚠️ review

- **Score:** 0.0 (next: reminder 0.0)
- **Review:** no rule scored high enough
- **Body:**

  Hello {{1}}, hope you are doing well.

