# SES production access request (submitted 2026-12-30, ca-central-1)

Submit in the AWS console, account <account-id>, region **ca-central-1**:
Amazon SES → Account dashboard → Request production access.
The identity `snapsort.page` is verified.

## Form fields

- **Mail type:** Transactional
- **Website URL:** https://snapsort.page
- **Contact language:** English
- **Additional contacts:** your choice

## Use case description

snapsort (https://snapsort.page) is a small web app where a person makes a list,
invites a group to rank it, and shares the result (for example, who gets which
item, or which option the group picked). We send transactional email only. No
marketing, newsletters or bought or imported mailing lists.

Sender: snapsort <hello@snapsort.page>, on our own domain with Easy DKIM, a
custom MAIL FROM domain (mail.snapsort.page) with SPF, and a DMARC record.

What we send, and what triggers each:

1. Sign-in code and link: only when someone asks to sign in with that address.
2. Invites: only when a list owner, who has confirmed their own email address,
   enters or picks the people to invite.
3. Results: only when the list owner chooses to email them, to members of that
   list who confirmed an email address.
4. Reminders: only when the list owner presses the button, to members who have
   not finished ranking. Nothing is sent on a schedule.

Volume is small: we expect well under 200 messages a day at launch. The limits
we are asking for can be the default production ones.

Limits enforced by the application:

- Sign-in: at most 5 emails per hour to one address, and 5 per hour per account.
- Invites: at most 50 a day per owner (100 addresses per request at most).
- Reminders: at most one per person per list every 24 hours.
- Results: at most 3 sends per list per day.

Opt-out: results and reminder emails carry a "Stop emails about this list" link
and the List-Unsubscribe and List-Unsubscribe-Post (one-click) headers. It takes
effect immediately, with no sign-in, for that list. A person who opts out is also
no longer offered as someone to invite from that owner's other lists. Sign-in
emails (requested by the recipient) and invites have no opt-out link.

Bounces and complaints: every message is sent with a configuration set that
publishes bounce and complaint events to Amazon SNS. A Lambda function records
each address that hard-bounces or complains, and the application then refuses to
send it anything again: sign-in codes, invites, results and reminders. The SES
account-level suppression list is also enabled for bounces and complaints.
CloudWatch alarms on the account's reputation metrics (bounce rate over 5%,
complaint rate over 0.1%) email the operator.

Receiving: mail to hello@, postmaster@ and abuse@snapsort.page is received by
SES and forwarded to the operator. Our privacy page (https://snapsort.page/privacy)
gives hello@snapsort.page as the contact address.

## Notes before submitting (not part of the request)

- Submitted 2026-12-30 with `aws sesv2 put-account-details`; additional contact hello@snapsort.page.
- Test forwarding first: send an email from your own mailbox to
  hello@snapsort.page and check it arrives (look in spam too).
- There is no per-IP limit on creating anonymous users (a WAF rule is still in
  TODO.md), so the per-account sign-in cap can be sidestepped with new sessions.
  The per-address cap still holds.
