# CourseHelper for HKUST(GZ)

CourseHelper is a static web app for planning a timetable from the school's
[Class Schedule & Quota](https://sisn.hkust-gz.edu.cn/cq). You can search,
compare sections and build a plan without an account or token.

## Run locally

Use Node 22.18+ or Node 24 and npm.

```sh
npm ci
npm test
npm run build
npx serve dist --listen tcp://127.0.0.1:3000
```

Open [the planner](http://127.0.0.1:3000/). Any static HTTP server can serve
`dist/`. No course datasets are included in the build.

## Plan a term

1. CourseHelper opens your saved term or the school's default published term.
   To change or refresh it, open **School SSO & data**, choose a term and click
   **Load schedule**. Only terms published by the school can load.
2. Search by code, title or description. Inspect section times, rooms, instructors
   and prerequisites. Drag sections to the grid or use their add buttons.
3. Right-click a block to switch sections. Drag on empty time to block periods or
   right-drag to filter plans. Cross-section dragging shows alternative slots.
4. In **Auto Scheduler**, use **Load current** or enter courses and times.
   Compare plans by evenness or walking distance. **Dependencies** shows
   prerequisite relationships.
5. Open **Selected courses → School carts & class numbers**. Use **Course
   Market** in the browser profile where you signed in to [SISN](https://sisn.hkust-gz.edu.cn/).
   The link includes only the loaded term. If SISN asks you to sign in, check
   the term again after login.
6. Put both windows side by side. Drag a class number into **Class Nbr** or
   click to copy the number and paste it there. Search, choose all matching
   sections and click **Add to Cart** in SISN. See [the university's guide,
   questions 7–8](https://ars.hkust-gz.edu.cn/programs-courses/guides-on-course-registration/faq-ug-validation/).
   KLMS sections are listed separately for entry in [KLMS](https://klms.hkust-gz.edu.cn/).
   Use **Review cart** to check your changes. Enrollment is a separate step.

The school manages its own session. CourseHelper cannot see whether you
are signed in or whether SISN added a class. Opening a link, copying or
dragging a number leaves the cart unchanged.

The browser saves the timetable, planner settings, blocked periods and filters
locally. **Export** and **Import** move plans as JSON. Sections missing from a
different term or data source stay in the save until their data returns.
**Clear timetable** also clears those sections after confirmation.

## Course data

- The browser requests public SISN and KLMS schedules directly without cookies.
  A KLMS outage still allows SISN planning. The header shows the active source.
  The public loader rejects incomplete pages and sections from other terms.
- If SISN cannot load at startup, **Retry** requests the live schedule again.
  **School SSO & data** lets you select another term or use **Load JSON files**.
  A failed refresh leaves the current schedule intact.
- For custom data, load a SISN or KLMS course array first. You can then add
  a catalog array for records beyond the current term. For overlapping course
  codes, KLMS provides the sections and cart destination. Files stay in memory.

## Optional CourseHelper sign-in

The default build uses the school portals for authentication. To display a
verified account name inside CourseHelper, obtain an HKUST(GZ) public browser
client for the [campus OpenID provider](https://sso.hkust-gz.edu.cn/.well-known/openid-configuration).
It needs authorization code flow with S256 PKCE, the `openid profile` scopes,
and browser access from the deployment origin to discovery, token and signing-key
endpoints. Register the exact HTTPS page URL including the path and trailing
slash, for example `https://example.org/CourseHelper/`.

```sh
HKUST_SSO_CLIENT_ID=your-public-client-id npm run build
```

Use only the assigned public client ID. Never put a client secret in this build.
The app checks the callback state, nonce and ID token signature. It keeps only
the display name and expiry in memory. Reloading or signing out of CourseHelper
clears that display. School portal sessions remain separate. This identity
flow grants no SISN or KLMS cart or enrollment access.

### Legacy Worker integration

**Manual Worker API** supports existing installations. A successful Worker load
keeps the manual token and student ID in tab storage and saves nonsecret settings
locally. Older persistent credentials migrate to the tab. Use **Forget token and ID**
to clear them. There are no automatic Worker requests.

**Use only trusted endpoints.** The legacy protocol sends the manual token in
the request URL, which may be logged. Cart and enrollment buttons appear when
a token is supplied and require confirmation. The app never forwards its
OpenID tokens to Workers.

## Development and deployment

- Edit `src/`. The build type-checks TypeScript, bundles with esbuild and copies
  the HTML, CSS and vendored React, React DOM and React Flow into `dist/`.
  `npm run build:dev` keeps the bundle readable. `backup.html` is the legacy copy.
- `npm test` runs offline tests for public feeds, normalization, storage, Worker
  responses and a simulated OpenID provider. It makes no real enrollment requests.
- For GitHub Pages, select **GitHub Actions** as the Pages source. The workflow
  tests, builds and publishes `dist/` on pushes to `main` or manual dispatch.
  Vercel uses `vercel.json`. For a registered client, set `HKUST_SSO_CLIENT_ID`
  as a GitHub Actions repository variable or Vercel build environment variable.
