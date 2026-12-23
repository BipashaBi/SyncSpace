# Checking SyncSpace with Lighthouse

Run the audits against the public root of a production build. The starting page is the sign-in form. Lighthouse measures a fresh, signed-out visit, so it cannot assess typing latency, collaboration or the contents of your private workspace.

## Current local results

All three mobile runs and all three desktop runs of the updated sign-in page scored 100/100 for Performance, Accessibility, Best Practices and SEO, plus 4/4 for Agentic Browsing. Median largest contentful paint was 0.7 seconds on mobile and 0.2 seconds on desktop. Median total blocking time was 70 ms on mobile and 0 ms on desktop. Cumulative layout shift was zero throughout.

Lighthouse 13.9.1 ran on Chromium 156 with standard simulated throttling, Google sign-in unconfigured and the production build served over loopback. The test machine recorded a higher CPU benchmark than in earlier runs. Hosting and hardware can affect timings. Repeat the test after deployment.

## Reproduce both reports

1. Start Docker and run `docker compose up -d --build` from the folder containing `docker-compose.yml`. Wait for the health check at `http://localhost:3000/api/health` to return `"ok"`.
2. Install Chrome and Node.js 22.19 or later. In a terminal, run the following from the project root.

```sh
cd loadtest
npm ci
npm run lighthouse
```

Open `loadtest/reports/mobile.report.html` and `loadtest/reports/desktop.report.html` in a browser. The matching JSON files contain individual audits, timings and warnings. Save a copy of this directory to keep a run before repeating it. The script runs the default Lighthouse mobile profile and the desktop preset with Performance, Accessibility, Best Practices, SEO and Agentic Browsing. It does not skip audits within these categories or change CPU or network throttling. Set `CHROME_PATH` if Lighthouse cannot locate your Chrome executable.

For a deployment, set `BASE_URL` to the public HTTPS origin in your terminal before running `npm run lighthouse`. For example, in Windows PowerShell use `$env:BASE_URL = "https://your-domain.example"`. In macOS or Linux use `BASE_URL=https://your-domain.example npm run lighthouse`. Never put a private file URL, view token, username or password in the audit command. For a local test, restart the terminal or unset the variable first.

In Chrome DevTools, open the public root in a private window, select **Lighthouse → Navigation**, select all five categories available in the CLI and run **Mobile**, then **Desktop**. Avoid testing a development server with hot reload or a page that requires logging into the hosting service. Close competing apps and compare the median of several runs on the same computer. If Lighthouse flags a slow test CPU, keep that warning with the results. A score depends on the device, browser, build, hosting and network.

## Agentic Browsing

The sign-in page scored **2/4 before and 4/4 after** on both profiles in Lighthouse 13.9.1. The accessibility tree and layout stability passed in both runs. The two failed discovery requests had returned sign-in HTML. They now serve these public files directly.

- `/llms.txt` gives a short plain-text guide to the editors, downloads and sharing permissions.
- `/.well-known/ai-catalog.json` contains the Agentic Resource Discovery manifest. The HTML declares the catalog with `rel="ai-catalog"`. Nginx also serves the same bytes at the older `/.well-known/ard.json` path.

Keep both files in `frontend/public` and include the hidden `.well-known` directory when uploading a build. A custom host must serve these paths before its HTML fallback. Check for plain text and JSON respectively after deployment. Never put account details, private file identifiers, session data or view links in these public files.

The script uses Lighthouse’s own fraction calculation. It exits with an error if one of these four checks fails or has no score. This browser marked three WebMCP checks as inapplicable. Browser versions and enabled features can change which checks apply. If DevTools omits Agentic Browsing, use the pinned CLI version above.

The local run after adding the catalog measured 85 on mobile and 99 on desktop for Performance, with a slow-CPU warning on mobile. Accessibility, Best Practices and SEO each scored 100 on both profiles. These are individual runs.

## Accessibility and editor checks

On a disposable local installation, run the following commands from `loadtest`. The tests create accounts and files.

```sh
npx playwright install chromium
npm run accessibility
npm run caret
npm run ui
npm run editor-preferences
npm run suite
```

The cursor check covers focus on desktop and touch devices, accent changes, dark mode, a custom white accent and saved text.

The accessibility check scans login, mobile registration in dark mode, the file list at two sizes, the three editors and all nine settings sections with axe-core. It tests the rendered page states. It cannot certify WCAG compliance. Also try the keyboard alone, zoom to 200%, navigate headings with a screen reader, and check the focus order when switching views or closing dialogs.

## What to check after changes

- Keep the public HTML descriptive. The public root should return HTML and `/robots.txt` should return plain text. File and settings paths should return `X-Robots-Tag: noindex, nofollow`. This header is an indexing preference. The backend still checks permissions for protected data.
- Check the browser Network panel after a fresh visit. Sign-in should load a small script, an SVG mark and the session summary. The main app loads after sign-in or when a shared file opens. Document editing code loads separately from presentations and spreadsheets. Export libraries load when a download starts.
- The server should compress text responses, revalidate the HTML and cache hashed assets for one year. Session and account responses should have `Cache-Control: no-store`.
- The Google button appears only when a Google client is configured for the current origin. Verify a live sign-in using the [Google setup guide](GOOGLE.md).
- Check off-screen rows in a sheet, then edit a referenced cell. The sheet renders a window of rows around the viewport and keeps the active cell mounted. Calculations and exports still use the entire sheet.

## Earlier four-category performance measurements

The public root was served by Nginx on loopback with the Go API and MongoDB running. The tests used Lighthouse 13.9.1 and Chromium 156 with Google sign-in unconfigured. The figures below compare one initial run per profile with two batches of three runs per profile after the changes. The updated values are medians across the six visits. These earlier runs preceded the addition of Agentic Browsing to the command.

| Measure | Initial mobile | Updated mobile | Initial desktop | Updated desktop |
| --- | ---: | ---: | ---: | ---: |
| Performance | 60 | 77 | 93 | 94.5 |
| Accessibility | 100 | 100 | 100 | 100 |
| Best practices | 96 | 100 | 96 | 100 |
| SEO | 83 | 100 | 83 | 100 |
| Largest contentful paint | 4.0 s | 0.92 s | 0.8 s | 0.24 s |
| Total blocking time | 1,320 ms | 1,102 ms | 180 ms | 191 ms |
| Page transfer | 365 KiB | 9 KiB | 365 KiB | 9 KiB |

In these earlier tests, mobile performance ranged from 73 to 90 and desktop from 79 to 100. Lighthouse warned about the test CPU on mobile. Blocking time varied substantially and contributed to the lower scores. Retest the deployed origin from a quiet machine, then use the Performance panel to investigate long tasks on representative devices. Check actual interaction latency in a populated workspace separately.

The build tool warns about the size of the PDF library and its embedded font bundle. Both load on PDF export. They were absent from the sign-in network trace.
