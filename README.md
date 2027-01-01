# RollCall Misdinar

`index.html`, `app.css`, `js/`, `img/` and `fonts/` are the whole app: static files, no build step.

```sh
python3 -m http.server 8831 --bind 127.0.0.1
```

Open http://127.0.0.1:8831 . On this computer the app uses sample data saved in the browser. Child: `misdi`, PIC of a group: `pic`, coordinator: `admin`, password `123456` (also `siti` and `pengurus`, password `contoh123`). These are sample logins only: never create them on the real server. The sample also runs on `*.github.io` and `*.vercel.app`: there, every phone keeps its own data and nothing is shared. Everywhere else the app calls `/functions/v1/app`, the real server.

QR check-in: the child opens the QR tab, the pengurus or PIC taps Scan QR. The camera needs HTTPS or localhost. `js/vendor/` holds jsQR 1.4.0 (Apache-2.0, reads) and qrcode-generator 2.0.4 (MIT, draws), both unchanged.

Tests: `node --test test/*.mjs`. Design sources: `design/reference-map.md`.

## The real server

`server/` is the shared one: a Cloudflare Worker with one Durable Object that holds all data in SQLite. Every phone sees a change within seconds. The rules are in `js/actions*.js`; the sample in the browser runs the same files, so what works there works here.

| File | What it does |
|---|---|
| `server/worker.js` | The door: who may knock, how large, how often. The live connection |
| `server/parish.js` | One request: who is asking, may they, run the rule, store it, tell the other phones |
| `server/safety.js` | Passwords (scrypt), sign-ins, signed QR codes, the brake on guessing |
| `server/store.js` | Memory to SQLite and back |
| `server/build.mjs` | Copies the app to `server/public/`, without the sample and its logins |

Try it on this computer (Node 22 or later). `.dev.vars` is never committed:

```sh
echo "SETUP_CODE=$(openssl rand -base64 24 | tr '+/' '-_')" > .dev.vars
npx wrangler@4.177.0 dev --local-protocol https
```

Put it online. The free Cloudflare plan is enough for about 250 children:

```sh
npx wrangler@4.177.0 login
npx wrangler@4.177.0 deploy
npx wrangler@4.177.0 secret put SETUP_CODE   # a random code of 20 characters or more
```

Then open `https://<address>/#mulai=<SETUP_CODE>` once. It makes the first pengurus, who picks the password. After that:

1. Anak, plus, Tempel daftar: paste the list of children, kakak adik and pengurus. With a part `Akun` (one `Name ddmmyy` per line) everybody named there gets a ready account.
2. A new child presses Buat akun on the login page. Nothing exists yet: the pengurus see a number on Anak and press Terima or Tolak.
3. Jadwal, Jaga, the people button: Buat akun for each other pengurus.

**Lost the first account?** Set a new `SETUP_CODE` and open the new link. It replaces that account and signs it out everywhere. Always make a new code, never go back to an old one.

**Good to know**

- The free plan has room for 100,000 requests a day. Someone who wants to cause trouble can use those up; then the app stops until 07.00 WIB. No data is lost. Rate limiting rules in front of an own domain help against that.
- A child's QR is good for two minutes, so a screenshot sent to a friend works that long. Whoever scans should look at the child.
- Cloudflare keeps 30 days of history of the database (point in time recovery). Going back in time has to be done by a developer; there is no button for it.
- Some Indonesian providers block `workers.dev`. If the app does not open on mobile data, connect an own domain.

The text below describes the earlier version. Its attendance and database rules still apply; its screens, `npm` commands and sample logins do not.

# RollCall - Acolyte Attendance

`index.html` is the whole site: a single self-contained page (no framework, no build step for the UI) that talks to the attendance Function in `functions/`. Supervisors punch acolytes in and out and read the day's ledger; acolytes see only their own record. The page is served as static files from `dist/`.

Local preview (browser-only demo; no data service required):

```sh
npm run dev
```

In the browser-only preview, the app uses sample attendance saved in that browser. Sign in with `supervisor` / `supervisor123`, or `budi` / `participant123`; new usernames can also be used to try the screens. The page marks preview mode so sample activity is not mistaken for parish records. Start `node dev/function-local.mjs 8000` only when you specifically want to exercise the local Function-backed fixture.


## Weekly Mass schedule

The supervisor selects a scheduled Mass before taking attendance. The roster is scoped to that service, while the ledger records its session code and shows the scheduled time and site. Late arrivals are flagged when they sign in after the scheduled start. Calendar days and scheduled times use Asia/Jakarta (WIB).

- Saturday: 17:00 at Gereja St Yakobus, then practice (Latihan rutin) at 18:30. Practice takes attendance but gives no star.
- Sunday: 07:30 and 10:30 at Stasi Pegangsaan Dua (P2); 08:00, 11:00 and 17:00 at Gereja St Yakobus.

The rota follows the parish's own lists (January to March 2027, groups A–N). Later months start empty; on the Jadwal page a pengurus makes the kelompok of a quarter, the Mass schedule and the pengurus on guard with one tap each, and can change every result. Weekdays have no Mass to record. For Christmas or Easter, a pengurus taps Tambah Misa besar on the Jadwal page. Pekan Suci and Natal come with their dates and suggested times; the times must be checked each year.
## Attendance integrity

The ledger is checked, not just recorded. A session that was left open, a sign-in that was made twice, and a tap of under a minute are all anomalies, and the supervisor sees them in the **Needs attention** panel at the top of the console.

- **Automatic sign-out.** Every open session closes exactly two hours after sign-in. A Supabase Cron job checks once a minute and records the automatic sign-out in the audit log; the supervisor page also catches up overdue rows. The duration stops at two hours, and a supervisor can still correct an unusual case with an audit note.
- **Duplicate sign-in.** An acolyte can only have one open session, so a second sign-in is refused. A partial unique index makes that true across concurrent supervisors; the handler repeats the check for installations where the index is not applied yet.
- **Possible accidental tap.** A session of under a minute is flagged and hidden from the ledger until the supervisor asks to see it.
- **Automatic catch-up.** The supervisor can run the two-hour sign-out immediately from **Needs attention** if a scheduled run is delayed.

The two-hour sign-out limit is fixed in both the Function and database job. Deployments can configure only the accidental-tap threshold:

| Variable | Default | Meaning |
| --- | --- | --- |
| `SHORT_SESSION_MINUTES` | `1` | A session shorter than this counts as a possible accidental tap. |

Apply `functions/migrations/20261106_mass_session.sql` to add the scheduled Mass field, `functions/migrations/20261106_mass_group_assignments.sql` to store supervisor edits, and `functions/migrations/20261106_acolyte_group_codes.sql` to support group membership on acolyte accounts. Supervisors assign members from the **Misdinar group members** panel; changes are saved to the database. Existing accounts remain unassigned until set. Older attendance rows remain without a session label until reviewed. Apply `functions/migrations/20261023_attendance_audit_rpc.sql` before `functions/migrations/20261108_auto_signout_two_hours.sql`; the latter schedules automatic two-hour sign-out and writes each closure to the audit table. Enable Supabase Cron (`pg_cron`) before applying it. Apply `functions/migrations/20261108_manage_acolyte_groups.sql` to enable supervisor membership edits. `functions/migrations/20261023_unique_open_attendance.sql` adds the partial unique index; read it after the duplicate sessions in the panel have been resolved.

Local checks (each one starts from the same sample data):

```sh
node dev/smoke.mjs                          # Function API, fixture data
node dev/integrity-check.mjs                # the panel, the flags and the correction, in a browser
ROLL_CALL_MODE=cutoff node dev/integrity-check.mjs   # automatic two-hour sign-out
```

The browser checks need the fixture Function, a Vite server and a Chrome with `--remote-debugging-port=9222`; they read `ROLL_CALL_URL` and `ROLL_CALL_FUNCTION_URL`.

`src/` and `components/` hold the template's React and shadcn scaffold. It is not referenced by `index.html`, so it is not part of the current build; delete it or keep it as the starting point for a React rewrite of the same screens.

# Qoder Sites React starter

## Publish the static preview with GitHub Pages

The default RollCall experience is a browser-only demo and does not require a data service. To publish it, push this project to a GitHub repository using the `main` branch, then open **Settings → Pages** and set **Build and deployment → Source** to **GitHub Actions**. The workflow in `.github/workflows/deploy-pages.yml` will build `dist/` and publish the preview on each push to `main`. You can also start it from the **Actions** tab with **Deploy RollCall preview** → **Run workflow**.

This hosted preview stores demo attendance and preferences in each visitor's own browser. It is not shared parish data and should not be used as the operational attendance system. GitHub will show the published URL in **Settings → Pages** and in the deployment workflow.

A React, TypeScript, Vite and Tailwind frontend with a bundled Shadcn component catalog. Vite produces static files in `dist/`. The parish data service is optional for the browser-only preview and is needed only for live attendance records.

## Develop

Use Node 20.19+, 22.12+, or a later even-numbered LTS release:

```sh
npm ci
npm run dev
```

Use the loopback URL printed by Vite. Edit `src/App.tsx`, `src/globals.css` and the title/description in `index.html`. Replace the sample page with the requested product before presenting a first meaningful preview. Import existing UI primitives from `@/components/ui/<component>` and compose them for the site's design. The neutral starter theme is a starting point, not the finished visual direction.

For production output:

```sh
npm run build
npm run preview
```

The build fixes `NODE_ENV=production` before loading Vite, independently of the terminal environment. It checks the frontend and bundled component types and emits `dist/index.html` and assets. `npm run preview` serves this output locally. Reuse passing checks while source is unchanged; no additional unit-test suite or browser QA is required by the template.

## Optional Function

The default page is entirely static and does not call a Function. For server behavior, adapt the public, credential-free example in `functions/handler.ts`. `functions/index.ts` is the Deno deployment entry point. With Deno installed, use a separate terminal:

```sh
npm run check:function
npm run dev:function
```

The local service binds to `127.0.0.1:8000`; Vite development and built preview proxy `/functions/v1/app` to it, preserving the path. For example:

```sh
curl --fail 'http://127.0.0.1:5173/functions/v1/app?name=Visitor'
```

Use Vite's actual port if it differs. The same frontend request after deployment is routed by Qoder Sites. Local proxy configuration is not production routing. Keep local-only servers and fixtures in `dev/`, outside both publication directories. The included Function has no dependencies; add self-contained runtime imports as required. Frontend npm dependencies are not automatically installed in Functions.

#
## Weekly Mass schedule

The supervisor selects a scheduled Mass before taking attendance. The roster is scoped to that service, while the ledger records its session code and shows the scheduled time and site. Late arrivals are flagged when they sign in after the scheduled start. Calendar days and scheduled times use Asia/Jakarta (WIB).

- Saturday: 17:00 at Gereja St Yakobus, then practice (Latihan rutin) at 18:30. Practice takes attendance but gives no star.
- Sunday: 07:30 and 10:30 at Stasi Pegangsaan Dua (P2); 08:00, 11:00 and 17:00 at Gereja St Yakobus.

The rota follows the parish's own lists (January to March 2027, groups A–N). Later months start empty; on the Jadwal page a pengurus makes the kelompok of a quarter, the Mass schedule and the pengurus on guard with one tap each, and can change every result. Weekdays have no Mass to record. For Christmas or Easter, a pengurus taps Tambah Misa besar on the Jadwal page. Pekan Suci and Natal come with their dates and suggested times; the times must be checked each year.
## Attendance integrity and Mass schedule database migrations

Apply `functions/migrations/20261106_mass_session.sql`, `functions/migrations/20261106_mass_group_assignments.sql`, and `functions/migrations/20261106_acolyte_group_codes.sql` to the app's Supabase database to support scheduled Masses, supervisor-edited group assignments, and acolyte group membership. Existing accounts have `group_code = null` until assigned. Apply `functions/migrations/20261023_attendance_audit_rpc.sql` before `functions/migrations/20261108_auto_signout_two_hours.sql`; enable Supabase Cron (`pg_cron`) first. That migration schedules an automatic sign-out every minute, setting `punch_out` to exactly two hours after `punch_in` and writing an audit entry. Apply `functions/migrations/20261108_manage_acolyte_groups.sql` and deploy the handler and UI to let supervisors assign or clear group membership. Review and resolve any duplicate open sessions in the supervisor's **Needs attention** panel, then apply `20261023_unique_open_attendance.sql`. The partial unique index is the database-level guard against simultaneous sign-ins by multiple supervisors and browser sessions. The second migration intentionally fails while legacy duplicate open sessions remain so it cannot silently pick a record to close.

The Supabase Cron job runs independently of an open browser tab. The static GitHub Pages preview has no database scheduler, so it simulates the two-hour sign-out while the page is open and catches up when it is opened again.

## Publish with Qoder Sites

Open a local conversation in this project and follow the `sites-hosting` skill. Workspace registration is optional. Use the directory returned by `get_local_context` with:

- `webDirectory: "dist"` after the build.
- `spa: false` for the default single page; use `true` when adding client-side deep routes that need fallback.
- `functionDirectory: "functions"` only if the application uses the Function. Omit it for static-only delivery.

The Sites tools prepare artifacts and generate the publication descriptor; publish completed hosted work by default, unless the user explicitly requests a preview first or defers publication. Do not upload the project root, `node_modules`, `dev`, or source as the web artifact. A successful build or release does not prove an external integration works.

For a database-backed React page, the installed `sites-building` Skill provides `assets/database-react/App.tsx` and a matching three-file database Function. Follow its `references/database.md` to connect the page, apply the reviewed schema and publish. These optional assets stay in the Skill rather than being copied into every static project.

For database or Storage, follow the corresponding `sites-building` references and `sites-management` capability workflow. For AI, follow `sites-build-agent-app` and keep Cloud Agents access in the Function. Application credentials belong in server-side Sites Settings; frontend environment variables are public. This starter does not implement visitor login, database permissions, Cloud resource coordination or QCA sessions; add those only for the requested feature using the existing skills.

See `PROVENANCE.md` and `vendor/` for source attribution and the preserved stylesheet license.



