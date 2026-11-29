# Elysium

The source of [elysium.tools](https://elysium.tools), the landing site for the [ElysiumOSS](https://github.com/ElysiumOSS) GitHub organization. It has a hero section, a live grid of the organization's public repositories, an About page and a Support page with sponsor links.

The site is built with Astro, rendered on request by a Vercel function, and uses Bun to install dependencies, run scripts and run tests.

## Pages

| Path | Source | Content |
| --- | --- | --- |
| `/` | `src/pages/index.astro` | Hero with links to the GitHub organization and `/about`, then the project grid |
| `/about` | `src/pages/about.astro` | Vision, mission, core values, quick links and a link to Support |
| `/support` | `src/pages/support.astro` | The four sponsor platforms listed under [Support](#support) |
| any other path | `src/pages/404.astro` | "Page not found", built once at build time, served with status 404 and marked `noindex` |

Every page uses `src/layouts/Layout.astro`: a navbar (About, Support, GitHub), a footer (About, Support, License), a skip link, meta, Open Graph and Twitter tags from `astro-seo` (the 404 page gets no canonical link or Open Graph tags), Organization JSON-LD, and the analytics scripts. Canonical URLs have no trailing slash, and the sitemap (`/sitemap-index.xml`, named in `public/robots.txt`) lists pages in the same form.

## Stack

The main dependencies, all from `package.json`:

- `astro` 7 with `output: "server"` and the `@astrojs/vercel` adapter
- `tailwindcss` 4 through `@tailwindcss/vite`, imported in `src/styles/global.css`; most styling is plain CSS in each component's `<style>` block
- `lenis` for smooth scrolling and `motion` for the scroll animations on About and Support; both are skipped when the visitor prefers reduced motion
- `astro-seo` for meta tags and `@astrojs/sitemap` for the sitemap
- `astro-icon` with `@iconify-json/mdi` for the four icons on the Support page
- `open-graph-scraper` to find each repository's social preview image
- `sharp`, Astro's image service behind its built-in `/_image` route
- `@sentry/astro` and `@vercel/analytics`; PostHog loads from its web snippet (bundled from `src/scripts/posthog.js`), not from an npm package

TypeScript uses Astro's `strict` preset, with `@/*` mapped to `src/*`.

## How the project grid works

`src/pages/index.astro` calls `getElysiumRepos()` from `src/lib/github.ts` each time it renders. That is a cached wrapper around `fetchElysiumRepos()`:

- It makes one request to `https://api.github.com/orgs/ElysiumOSS/repos?per_page=100&type=public&sort=updated`, so it gets at most 100 repositories, most recently updated first. The request times out after 5 seconds.
- `package-template` and `.github` are left out. Repository names become titles (`ui-capture` becomes `UI Capture`), and the year comes from `created_at`.
- If GitHub returns an error, rate-limits the call, times out or sends an unexpected response, the function logs it and returns an empty list. The page still renders, and the grid shows a link to the organization on GitHub instead of cards.
- Without `GITHUB_TOKEN` the call is unauthenticated, which GitHub limits to 60 requests an hour per IP. With it, the call sends `Authorization: Bearer <token>`, which raises the limit to 5,000 an hour. The token is read from `process.env` on each request, so it is never inlined into the build.
- `getElysiumRepos()` keeps the list in the function instance for 10 minutes, and concurrent renders share one call (`memoizeAsync` in `src/lib/memo.ts`, settings in `REPO_CACHE`). If GitHub fails, it serves the last list it got (if it is less than a day old) instead of an empty one, and asks GitHub again at most once a minute. The cache lives only as long as the instance, so a cold start still calls GitHub.

`src/components/project-grid.astro` then fetches each repository's GitHub page with `open-graph-scraper` (5 second timeout) and uses its first `og:image` if that is an https URL; otherwise, or if the page can't be fetched, it uses `https://placehold.co/1200x630`. Each card shows the image, title, year and description, and links to the repository. The images are cached the same way (`cachedOgImageFor` in `src/lib/ogs.ts`): an hour per page, with the last real image kept for up to a day while a page keeps failing.

The pages are cached by Vercel's [ISR](https://docs.astro.build/en/guides/integrations-guide/vercel/#isr) (`isr` in `astro.config.mjs`, values in `src/lib/page-cache.ts`). Vercel keeps each rendered page for 10 minutes (`expiration: 600`), then renders it again on a later request. The cache key ignores the query string: the adapter's prerender config lists only its own routing parameters in `allowQuery`, so `/?utm_source=x` and `/?anything` are served from the same copy as `/` instead of each rendering the page and calling GitHub. The query string still reaches the browser, so analytics still sees UTM parameters. The API routes (`/api/*`) are excluded and always reach the function. Astro's middleware runs only when the page is rendered; its security headers are part of the cached response.

The home page also sets its own cache headers, which Vercel respects because `expiration` is set:

- `Vercel-CDN-Cache-Control: max-age=600, stale-while-revalidate=86400` when the list loaded. Vercel's CDN serves the cached page for 10 minutes, then keeps serving it while it renders a fresh copy in the background. When the list is empty the header is `max-age=60`, so the fallback is replaced within a minute.
- `Cache-Control: public, max-age=0, must-revalidate`, so browsers always check with the CDN.

## API routes

All routes are in `src/pages/api/`.

| Route | Methods | Response |
| --- | --- | --- |
| `/api/health` | GET, HEAD, OPTIONS | `{"message":"ok","status":200}` |
| `/api/version` | GET, HEAD, OPTIONS | `{"version":"<version from package.json>","status":200}` |
| `/api/hog/*` | GET, HEAD or POST, by path | PostHog proxy (listed paths only) |
| `/api/sentry-tunnel` | POST | Sentry tunnel |

HEAD on the first two returns an empty 200, and OPTIONS returns 204 with no body.

The two proxies let the browser send analytics and error reports to the site's own origin, so ad blockers that block PostHog and Sentry domains don't drop them. Each one only talks to its own service:

- **PostHog proxy** (`src/pages/api/hog/[...path].ts`, rules in `src/lib/posthog-proxy.ts`). It forwards only the requests posthog-js makes for this site (`PROXY_ROUTES`, checked against posthog-js 1.455.4): GET or HEAD of PostHog's bundles under `static/` and of this project's remote config, `array/<PUBLIC_POSTHOG_KEY>/config` or `config.js`; POST to the event, flag and recording endpoints `e/`, `i/v0/e/`, `flags/` and `s/`; and, for features switched on in the PostHog project, GET of `api/surveys/` and `api/product_tours/` and POST to `i/v1/logs`, whose `token` query parameter must be this site's key. Any other path, or another project's token, gets 404, so the proxy can't serve another project's remote config (which can be JavaScript) from this origin; a listed path with another method gets 405. Site apps, web experiments, early access features and `decide/` are not forwarded, because this site's posthog-js never asks for them. The request path is set on a fixed PostHog origin and never parsed as a URL. Paths under `static/` go to the asset host (for example `https://us-assets.i.posthog.com`), and everything else goes to the API host (`PUBLIC_POSTHOG_HOST`, default `https://us.i.posthog.com`). Only `accept`, `accept-language`, `content-type`, `user-agent` and `x-forwarded-for` are forwarded, so cookies never reach PostHog. Redirects are not followed, and only `content-type`, `cache-control`, `etag`, `last-modified` and `vary` come back, plus `X-Content-Type-Options: nosniff`.
- **Sentry tunnel** (`src/pages/api/sentry-tunnel.ts`, rules in `src/lib/sentry-tunnel.ts`). The browser SDK posts envelopes here (the `tunnel` option in `sentry.client.config.js`). An envelope is forwarded only if the DSN in its header has the same host and project ID as `PUBLIC_SENTRY_DSN`, and the upstream URL is built from that configured DSN, never from the request. Any other envelope gets 400, and so does every envelope when no DSN is set. Only Sentry's `x-sentry-rate-limits` and `retry-after` headers are passed back.

Both proxies return 502 if the upstream request fails.

## Security headers

Every response carries these six headers. They are defined once, in `src/lib/security-headers.ts`:

- `Strict-Transport-Security: max-age=63072000; includeSubDomains`
- `X-Frame-Options: DENY`
- `X-Content-Type-Options: nosniff`
- `Referrer-Policy: strict-origin-when-cross-origin`
- `Permissions-Policy: geolocation=(), microphone=(), camera=()`
- `Content-Security-Policy`, sent on one line with `; ` between directives:

```text
default-src 'self'
script-src 'self'
style-src 'self' 'unsafe-inline'
img-src 'self' data: https:
connect-src 'self'
worker-src 'self' blob:
object-src 'none'
base-uri 'self'
form-action 'self'
frame-ancestors 'none'
```

`Strict-Transport-Security` keeps the two-year `max-age` of Vercel's default for custom domains, which covers only the host it is sent from, and adds `includeSubDomains`, so browsers that have visited the site use HTTPS for every subdomain too. Every name under `elysium.tools` must therefore answer over HTTPS; check that a new subdomain does before pointing it at another host. The header has no `preload`: a domain gets into the browsers' preload lists quickly, but taking it out takes months, so add it (and submit the domain at hstspreload.org) only once every subdomain is certain to stay HTTPS.

Vercel's documentation says its default header can be changed through custom response headers, but not whether a header the function sets replaces the default or is sent next to it. If a response carried both, with Vercel's first, browsers would use only the first one (RFC 6797, section 8.1) and ignore `includeSubDomains` on that response. After a deployment that changes these headers, run `curl -sI` on `/`, `/about`, one `/_astro/*` file, `/favicon.svg` and `/.well-known/security.txt`, and check that each shows exactly one `strict-transport-security: max-age=63072000; includeSubDomains`. If a rendered page shows two, also set the header for the function's paths with a route in `.vercel/output/config.json`.

What the policy allows, and why:

- `script-src 'self'`: no page has an inline script, so `'unsafe-inline'` isn't needed. Astro is told not to inline its bundled scripts (`vite.build.assetsInlineLimit` in `astro.config.mjs`), the `html.js` class is set by `src/scripts/js-class.js`, the PostHog snippet is a bundled module, and the Sentry integration no longer writes its release into each page (`release: { inject: false }`; both Sentry config files pass the release to `Sentry.init`). The Organization JSON-LD stays inline; it is a data block, which CSP does not govern. It is written with `serializeJsonLd` (`src/lib/seo.ts`), which escapes `<`, `>`, `&`, U+2028 and U+2029 as `\u` sequences, so no value can contain `</script>` and end the element. PostHog's library comes through `/api/hog` and the Vercel Analytics script from `/_vercel/insights`, both on this origin.
- `connect-src 'self'`: PostHog (`/api/hog`), Sentry (`/api/sentry-tunnel`) and Vercel Analytics all send to this origin.
- `worker-src 'self' blob:`: Sentry Replay compresses recordings in a worker it starts from a `blob:` URL.
- `img-src 'self' data: https:`: project cards show each repository's https `og:image`, whatever its host, and the background grain is a `data:` SVG.
- `style-src 'self' 'unsafe-inline'`: Astro inlines small stylesheets into the page.

The headers reach responses in two ways, and no response gets them both ways:

- **Rendered responses.** `src/middleware.ts` sets them on everything the function renders: the pages and the API routes. It also runs on every page `astro dev` serves.
- **Static files.** Vercel serves the files in `.vercel/output/static` (the prebuilt `404.html`, `/_astro/*` and everything from `public/`) without running the function. For these, the `staticSecurityHeaders` integration in `astro.config.mjs` edits `.vercel/output/config.json` after the Vercel adapter has written it (rules in `src/lib/vercel-static-headers.ts`):
  - it adds a header route that matches the exact URL path of each built file, split across several routes if one would pass Vercel's 4,096-character limit;
  - it puts the same headers on the route that serves `404.html` for unmatched paths;
  - it leaves the routes the function serves alone;
  - it sets the `Content-Type` of the files listed in `STATIC_CONTENT_TYPES` through the config's `overrides`, instead of leaving it to Vercel's guess from the extension. The only one is `/.well-known/security.txt`, which RFC 9116 requires to be `text/plain; charset=utf-8`.

  A path that is a static file never reaches the function, and the function's paths are never static files, so the site sets each header once (Vercel's own `Strict-Transport-Security` default aside; see above).

In `astro dev` the site's pages show no CSP errors in the console (checked in Chromium). Astro's dev toolbar, which sets its config with an inline script, is turned off (`devToolbar` in `astro.config.mjs`), and Vercel Analytics, which loads a debug script from `va.vercel-scripts.com` in development, is only on the page in production builds. Files from `public/` still don't get the headers in `astro dev`.

## Reporting a vulnerability

`public/.well-known/security.txt`, served at `/.well-known/security.txt` ([RFC 9116](https://www.rfc-editor.org/rfc/rfc9116)), points security researchers to this repository's private vulnerability reporting form, `https://github.com/ElysiumOSS/elysium/security/advisories/new`. Its `Expires` field is one year after it was last updated; change it at least once a year, because a test fails once the date has passed or is more than a year away. Nothing runs the tests on its own (the repository has no CI workflow, and the Vercel build does not run them), so that test only fails when someone runs `bun test`; keep a reminder of the date somewhere else as well.

## Observability

Sentry and PostHog are off unless their environment variables are set:

- **Sentry** (the `@sentry/astro` integration in `astro.config.mjs`, set up by `sentry.client.config.js` and `sentry.server.config.js`). Without `PUBLIC_SENTRY_DSN`, both files log a warning and skip `Sentry.init`. With it, the server and the browser report errors and traces (10% of traces in production). The browser also records session replays (1% of sessions in production, and every session with an error) and sends everything through `/api/sentry-tunnel`. Sentry is the only session recorder; PostHog's is turned off. Sentry doesn't collect visitors' IP addresses, cookies, or request and response bodies. It filters out the headers and query parameters that carry a visitor's address, such as `X-Forwarded-For`, and the `Referer` header, which can name the page or site the visitor came from (in the browser, Sentry reports `document.referrer` as `Referer`). Most filtered values reach Sentry as `[Filtered]` (server error events drop the address headers entirely); other headers, such as `User-Agent`, are still sent. Both files pass this setting to `Sentry.init` as `dataCollection`, from `src/lib/sentry-data-collection.ts`. Sentry 11 dropped the old `sendDefaultPii` option, and without the setting it would collect all of these. Events are tagged with the release `elysium@<PUBLIC_APP_VERSION>`. With `SENTRY_AUTH_TOKEN` set, the build also uploads source maps and creates a Sentry release, but it names that release from `SENTRY_RELEASE` or the commit SHA, not `elysium@<PUBLIC_APP_VERSION>`; without the token the build only prints a warning.
- **PostHog** (`src/components/posthog-analytics.astro`, which loads `src/scripts/posthog.js`). Astro bundles the snippet into a file under `/_astro/`, and it runs only if `PUBLIC_POSTHOG_KEY` was set at build time; without the key the file is empty. It loads PostHog's library and sends events through `/api/hog`, captures page views and page leaves, and creates person profiles only for identified users. Session recording is off (`disable_session_recording: true`), which overrides the PostHog project setting, so PostHog never loads its recorder.
- **Vercel Web Analytics** (`<Analytics />` in `src/layouts/Layout.astro`). It has no environment variable: the component is on every page of a production build (`astro dev` leaves it out), and Vercel collects data only if Web Analytics is turned on for the project.

## Environment variables

None are required. With none set, the site runs with unauthenticated GitHub calls and without Sentry or PostHog.

| Name | Read | Purpose |
| --- | --- | --- |
| `GITHUB_TOKEN` | at request time | GitHub token for the project grid; raises the API rate limit |
| `PUBLIC_SENTRY_DSN` | at build | Turns on Sentry, and is the only project the tunnel forwards to |
| `PUBLIC_APP_VERSION` | at build | Sentry release suffix; defaults to `0.0.1` |
| `SENTRY_AUTH_TOKEN` | at build | Lets the build upload source maps and create the Sentry release |
| `PUBLIC_POSTHOG_KEY` | at build | Turns on PostHog; the only project whose remote config the proxy serves |
| `PUBLIC_POSTHOG_HOST` | at build | PostHog API host for the proxy; must be https on `posthog.com` or a subdomain, otherwise `https://us.i.posthog.com` is used |

The `PUBLIC_*` values are read through `import.meta.env`, which is inlined at build time, so changing one needs a new build. Every `.env*` file (`.env`, `.env.local`, `.env.production` and so on) is ignored by git.

## Prerequisites

- Node.js 22.23.4 or later, the `engines` range of `astro` 7.4.13 (the version in `bun.lock`). The Vercel function runs on the Node.js major that ran the build (22 or 24); building on another major, such as 26, prints a warning and targets Node.js 24.
- Bun 1.2 or later (`bun.lock` is Bun's text lockfile). It is the only lockfile; no Bun version is pinned.

## Development

```sh
bun install
bun run dev      # http://localhost:4321
bun test         # runs tests/
bun run build    # writes dist/ and .vercel/output/
```

`bun run start` is the same as `bun run dev`. Use `bun run build`, not `bun build`, which is Bun's own bundler.

`bun run preview` (`astro preview`) does not work: the Vercel adapter does not support the preview command for server output. Check production builds on a Vercel deployment instead.

The tests cover the GitHub fetch and title casing, the in-process cache for GitHub and Open Graph results, the page cache settings, Open Graph image selection, the rules of both proxies (including the PostHog path allow-list and that the proxy route never contacts PostHog for a path outside it), the SEO helpers, the health and version routes, the service worker kill switch, the footer's License link, a rule of one `<style>` block per component, the security headers, HSTS and Content-Security-Policy (including that no `.astro` file has an inline script, that PostHog doesn't record sessions, and that the dev toolbar is turned off and Vercel Analytics is only rendered in production builds), the JSON-LD escaping (and that every JSON-LD block uses it), the fields of `security.txt` and its `Expires` date, Sentry's data collection setting, and the static-file header routes and content types. After `bun run build`, `tests/build-output.test.ts` also checks that the built HTML has no inline script, that its JSON-LD parses and has no `<`, that `.vercel/output/config.json` gives every static file and the 404 page the headers and sets the content type of `security.txt`, that the pages go through the ISR function and the API routes don't, and that the ISR cache keeps pages for 10 minutes and ignores visitors' query strings; it is skipped when there is no build, and it reads whatever build is there, so rebuild after changing the source. There is no lint or type-check script; `astro check` needs `@astrojs/check` and `typescript`, which are not dependencies.

## Deployment

The site runs on Vercel. `bun run build` produces `.vercel/output/` with the static files, two copies of the server function (`_isr.func` for the pages, cached as described in [How the project grid works](#how-the-project-grid-works), and `_render.func` for the API routes, which are never cached), and a route config that serves `404.html` with status 404 for unmatched paths, caches `/_astro/*` files for a year, and sends the [security headers](#security-headers) with every static file and the 404 page. It also serves `/.well-known/security.txt` as `text/plain; charset=utf-8`. Set the environment variables in the Vercel project; the `PUBLIC_*` ones must be there when the build runs.

## Service worker

`public/service-worker.js` is a kill switch. An earlier version of the site registered a caching service worker at that URL. Browsers that still have it pick up this file, which deletes every cache, unregisters itself and reloads the pages it controlled. Nothing registers a service worker any more. The web app manifest, `public/manifest.json`, is still linked from every page.

## Project layout

```text
.
├── .github/FUNDING.yml       sponsor links
├── astro.config.mjs          server output, Vercel adapter, sitemap, icons, Sentry, static-file headers
├── sentry.client.config.js   Sentry in the browser
├── sentry.server.config.js   Sentry on the server
├── public/                   images, favicons, manifest.json, robots.txt, browserconfig.xml, service-worker.js,
│                             .well-known/security.txt
├── src/
│   ├── middleware.ts         security headers on rendered responses
│   ├── layouts/Layout.astro  shared page shell
│   ├── components/           navbar, footer, project grid, About and Support sections, PostHog, smooth scroll
│   ├── core/types/project.ts the Project type
│   ├── lib/                  github.ts, ogs.ts, memo.ts, page-cache.ts, seo.ts, posthog-proxy.ts,
│   │                         sentry-tunnel.ts, sentry-data-collection.ts, security-headers.ts,
│   │                         vercel-static-headers.ts
│   ├── scripts/              js-class.js and posthog.js, loaded by every page as files
│   ├── pages/                index, about, support, 404 and api/
│   └── styles/global.css     Tailwind import, colour variables, base styles
├── tests/                    bun test files
├── docs/                     the original (build-time) design spec and plan for the project grid
└── LICENSE
```

## Support

The Support page and `.github/FUNDING.yml` list the same four platforms:

- GitHub Sponsors: [@WomB0ComB0](https://github.com/sponsors/WomB0ComB0)
- Open Collective: [@mike-odnis](https://opencollective.com/mike-odnis)
- Ko-fi: [@Y8Y77AJEA](https://ko-fi.com/Y8Y77AJEA)
- Buy Me a Coffee: [@mikeodnis](https://www.buymeacoffee.com/mikeodnis)

## License

Licensed under the Apache License 2.0; see [LICENSE](LICENSE). The license header in the source files reads "Copyright 2025 Elysium OSS".
