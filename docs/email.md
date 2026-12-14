# Email

Ductmap sends two kinds of email:

- **To your team:** sign-in links with a 6-digit code, invites, and an email to everyone on the team when a new request
  arrives: when it goes public, or when it's waiting for approval if posts need it. Turn that one off in
  Settings → Requests.
- **To visitors:** the code that confirms their address, then the close-the-loop emails. Those tell people when their
  idea is planned, shipped, declined or merged, when the team replies, when a changelog post goes out, and once a
  week the digest for people who chose it.

It sends them over SMTP, so any email provider works. Visitor emails come from your board's name ("Harbor") at the
address you configure. The close-the-loop emails and the digest have a one-click unsubscribe link that mail apps
like Gmail show next to the sender. The confirmation code email doesn't: the visitor just asked for it.

## Set it up

Pick one:

- **In the app.** The setup wizard's Email step, or Settings → Email later. Fill in the server,
  port, username, password and From address, then send yourself a test email. If it fails, the app explains what
  the server said and what to try.
- **In `.env`.** Takes priority over the app's settings:

  ```sh
  SMTP_URL=smtp://username:password@smtp.example.com:587
  EMAIL_FROM=Harbor <updates@harbor.app>
  ```

  `smtp://` on port 587 upgrades to TLS with STARTTLS. `smtps://` on port 465 uses TLS from the start. URL-encode
  special characters in the username and password: `@` is `%40`, `:` is `%3A`, `/` is `%2F`.

## Providers

Any of these works on the free tier for a small board.

| Provider | Server | Username | Password |
| --- | --- | --- | --- |
| Resend | `smtp.resend.com:587` | `resend` | an API key (`re_...`) |
| Postmark | `smtp.postmarkapp.com:587` | your Server API token | the same token |
| Mailgun | `smtp.mailgun.org:587` (EU: `smtp.eu.mailgun.org`) | from Sending → Domain settings → SMTP credentials | same place |
| Amazon SES | `email-smtp.<region>.amazonaws.com:587` | SMTP credentials from the SES console | same place. These aren't your AWS access keys. |

For example, with Resend:

```sh
SMTP_URL=smtp://resend:re_123abc@smtp.resend.com:587
EMAIL_FROM=Harbor <updates@harbor.app>
```

Gmail and Outlook accounts can send over SMTP with an app password, but they cap how many emails you send a day and
mark bulk mail as suspicious. Use a provider once you have more than a handful of voters.

## Getting into inboxes

The From address must be on a domain your provider lets you send from. Each provider walks you through verifying
the domain, which means adding a few DNS records (SPF, DKIM, and ideally DMARC). Skip this and most emails land in
spam or bounce.

## No SMTP yet

Until email is set up, the app prints every email to its log instead of sending it:

```sh
docker compose logs app
```

You can sign in that way: copy the link or the code from the log. Visitors can't confirm their address until real
email works, so votes and requests wait.

## How sending works

Close-the-loop emails, the digest and the team's new-request emails go into a queue first. Emails caused by something the team did wait a minute
before they're sent, which is the window for Undo in the admin: undo a decision and its emails are never sent. A background job in the app sends what's due every 15
seconds. If the mail server refuses or times out, the job tries again with growing pauses: 1 minute, 2, 4, 8, up
to 6 tries. After that the email is dropped and the reason goes to the log.

The queue keeps a record of each email so nobody hears the same news twice. After 30 days it drops the email's text
and keeps the record. Deleting a request stops the emails about it that haven't gone out yet,
except "It's on the roadmap": that one is about its roadmap item, which stays.

Sign-in emails and visitor codes skip the queue and go out straight away.
