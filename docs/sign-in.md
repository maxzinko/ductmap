# Sign-in with GitHub and Google

Your team always signs in by email: a link and a 6-digit code, no passwords. GitHub and Google add a one-click button
to the sign-in page. Visitors never sign in. They confirm their email once to vote, and that's it.

Nobody can sign up by signing in. The owner is created by the setup wizard, and everyone else joins through an
invite (Settings → Team). A GitHub or Google account works when its email is the same as a teammate's Ductmap
email. The first time, Ductmap links the account to that teammate. An account whose email isn't on the team gets
"That account isn't on this team yet".

You can enter the keys in the setup wizard's Extras step. To add or change them after setup, set them in `.env` and
run `docker compose up -d`.

## GitHub

1. Open [GitHub → Settings → Developer settings → OAuth Apps → New OAuth App](https://github.com/settings/applications/new).
   For an organisation, use the organisation's settings instead, so the app doesn't belong to one person.
2. Fill in:
   - **Application name:** your product's name, e.g. "Harbor roadmap". People see it on GitHub's consent screen.
   - **Homepage URL:** your `APP_URL`, e.g. `https://roadmap.example.com`
   - **Authorization callback URL:** `https://roadmap.example.com/api/auth/callback/github`
3. Register the app, then **Generate a new client secret**.
4. Add both to `.env`:

   ```sh
   GITHUB_CLIENT_ID=Ov23li...
   GITHUB_CLIENT_SECRET=...
   ```

## Google

1. In [Google Cloud → APIs & Services → Credentials](https://console.cloud.google.com/apis/credentials), pick or
   create a project.
2. If Google asks, set up the consent screen first. Choose **External**, fill in the app name and your email, and
   leave the scopes alone: Ductmap only asks for the email and name, which need no review.
3. **Create credentials → OAuth client ID → Web application**, and fill in:
   - **Authorized JavaScript origins:** `https://roadmap.example.com`
   - **Authorized redirect URIs:** `https://roadmap.example.com/api/auth/callback/google`
4. Copy the client ID and secret into `.env`:

   ```sh
   GOOGLE_CLIENT_ID=1234...apps.googleusercontent.com
   GOOGLE_CLIENT_SECRET=GOCSPX-...
   ```

While the consent screen is in "Testing" mode, only the test users you list can sign in. Publish it (Audience →
Publish app) so the whole team can.

## If it fails

**"redirect_uri mismatch" or "The redirect_uri is not associated with this application".** The callback URL in the
GitHub or Google app has to match `APP_URL` exactly: same `https`, same domain, no trailing slash. If you changed
your domain, update both.

**"That provider didn't share an email address with us".** On GitHub, the account's email is private and unverified,
or there's none. Sign in by email instead, or verify an email on GitHub.
