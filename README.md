# Optevra UI Verification

Internal, local, configuration-driven verification utility for the Salesforce-hosted Optevra UI. No Salesforce package, paid tool, external database, CI deployment integration or dedicated VM is required. The existing GitHub workflow runs synthetic tests manually only.

**Readiness:** framework implementation and offline checks are separate from live qualification. The committed 22 screens plus Remediation & ROI Advisor are candidate contracts, intentionally disabled until verified against the deployed development org. Do not treat an unconfigured or selected-only run as a release sign-off.

## 1. Install (Windows PowerShell, macOS, Linux)
Install Git, Node.js 22+ and Poppler (pdftoppm on PATH). In PowerShell or Terminal:
```sh
git clone https://github.com/bhushan-deshpande/Optevra-UI-Verification.git
cd Optevra-UI-Verification
npm ci
npx playwright install chromium
npm run selftest
npm run demo
```
On Linux install Playwright browser dependencies if required: `npx playwright install --with-deps chromium`. The included synthetic demo deliberately uses no Salesforce credentials. Negative demo: `npm run demo -- --bad` must return nonzero and report defects. Browser download requires access to the Playwright CDN. For a controlled installed Chromium set PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH; document its version and use the same executable for baseline and comparison.

## 2. Configure the development org
Run `npm run setup` for guided environment setup, or create ignored `config/local.json` from `config/settings.json`. Set:
- environment development or sandbox; URL for the deployed Optevra app; exact HTTPS origin(s) after login.
- authReady: a verified Optevra-only role/name locator or data-testid. Do not use body.
- dedicated least-privilege test user and manually seeded, non-production fixture records. Example settings fixtures: [{"id":"portfolio-readonly","verified":true}]. Mark verified only after inspecting data. No test or tool creates, deletes, updates or scans target records automatically.
- theme light or dark; this sets browser color-scheme only. Verify actual Optevra theme, use explicit reviewed read-only navigation action if needed.
- Keep fixed browser version, timezone, locale, fonts and fixture content across comparisons.

```sh
npm run auth
npm run discover
```
**Shared org connection (optional):** use Optevra Forge's local Org Connection Manager
(`http://127.0.0.1:8080/connections`) to connect and test an alias, then run:

```sh
npm run auth -- --org qa-sandbox --org-id 00Dxxxxxxxxxxxxxxx
npm run discover
```

Replace the placeholder with the actual 18-character org ID. Both tools must run
under the same local OS account. Shared auth independently verifies the live org
identity and Sandbox or Developer Edition type, the configured app origin and
the Salesforce CLI session origin before creating the existing private Playwright
storage state. No token is displayed or copied to a config file; never enable
Playwright debug logging for this step. If CLI authorization expires, reconnect
in the manager and repeat auth. If the org's host mapping or session cannot be
verified, use existing manual browser auth; no fallback bypass is attempted.
Do not use production or a shared workstation.

Without the optional arguments, the browser opens for interactive Salesforce login and MFA; navigate to the app and press Enter. Session remains in ignored .auth/state.json. Discovery writes candidates to reports/discovery/candidates.json; it does not approve routes. Renew auth on session expiry. Never copy authentication state to GitHub or share traces containing credentials/customer data.

## 3. Confirm screen contracts
For a single state, run `npm run contract -- --screen S03 --state populated` to create a guided initial contract, then add detailed state assertions. Alternatively, copy the relevant objects from config/screens.json to ignored config/screens.local.json (JSON array). Use config/contract.example.json as the field reference; all template identifiers must be replaced with observed values. Keep all candidate states and set configured=true for each state only after adding real checks, fixture, route, ready locator and safe actions; enable screen only after verification. Each action must explicitly declare readOnly:true after human review; state-changing workflows requiring record writes are manually tested using dedicated disposable fixture records outside this runner. Do not click deploy, scan, delete, email, grant-permission or destructive controls. Run discover when routes change. Mandatory screen/state omissions fail preflight. Candidate PDF page numbers and source mappings are not approved runtime facts.

Locator options: testId, role + name, label, text, css (not body/html/*). Assertion options: visible, hidden, text, count, enabled, disabled, value, attribute (name/value), style (CSS property name/value). Actions: click, fill, select, press, hover. Geometry: minWidth, maxHeight, expectedX/Y, tolerance. Use specific locators and semantic expectations for typography, tokens, icons, chart presence and tab order. Axe findings are automated signals, not full accessibility certification; document keyboard/focus and permission variants separately.

## 4. Design and regression baseline approval
Keep approved PDF local (design/) and use the correct page and crop. No automatic baseline approval, no image stretching. Render at 96 DPI with explicit pixel app-boundary crop matching the selected viewport. If the source PDF is not a true viewport reference, obtain an approved equivalent export or record an explicit design exception separately; never silently resize.
```sh
npm run pdf -- --input design/approved.pdf --page 4 --crop 0,0,1440,900 --id S03_populated_desktop_candidate
npm run baseline -- --kind design --screen S03 --state populated --viewport desktop --input baselines/design/S03_populated_desktop_candidate.png --approved-by Reviewer --confirm I-REVIEWED-THE-IMAGE
```
Coordinates above are **examples only**, not approved crop coordinates. Review the PNG first. Add approved references for every required viewport, state and theme. PDF mapping stores original PDF hash, page, crop, image hash and operator sign-off.

Run initial capture/functional checks WITHOUT visual/regression comparison after contracts are configured:
```sh
npm run verify -- --screens S03 --state populated --types functional,responsive,accessibility,runtime,performance --confirm NON-PRODUCTION
```
Inspect actual.png, confirm fixture, browser/theme and any masks. Approve regression reference separately:
```sh
npm run baseline -- --kind regression --screen S03 --state populated --viewport desktop --input reports/RUN_ID/evidence/S03_populated_desktop/actual.png --approved-by Reviewer --confirm I-REVIEWED-THE-IMAGE
```
Never approve a failed screenshot simply to clear a defect. Regression baseline and design reference are independent. Hash mismatch/missing reference fails preflight.

## 5. Run and review
```sh
npm run preflight -- --screens S03 --state populated
npm run verify -- --screens S03 --state populated --confirm NON-PRODUCTION
npm run preflight -- --screens S03
npm run verify -- --screens S03 --confirm NON-PRODUCTION
npm run verify -- --screens S03,S09 --confirm NON-PRODUCTION
npm run verify -- --confirm NON-PRODUCTION
npm run verify -- --failed reports/RUN_ID/summary.json --confirm NON-PRODUCTION
```
The last command reruns the previously failed screens; it is not a full run. Default checks include functional, visual, regression, responsive, accessibility, runtime and performance. Mandatory screen-state assertions execute regardless of selected types. Every run writes reports/RUN_ID/index.html, gaps.csv, summary.json, screenshots, geometry, visual metrics, diff images and traces when available. Open index.html locally. Nonzero exit means blocked or failed. A PASS in selected types/screens does not certify complete coverage.

Optional LWC correlation: clone the Optevra-Salesforce source revision corresponding to the deployed org. Run:
```sh
npm run correlate -- --report reports/RUN_ID/summary.json --source-root ../Optevra-Salesforce
```
source-correlation.json records candidate files, hashes, source commit and literal selector match line numbers. The tool cannot prove causality: inspect files manually, fix in the product repository, deploy via the approved pipeline and retest. No source changes are made.

## 6. Operations and troubleshooting
- Missing browser: reinstall Chromium; check prerequisites and executable path. Offline unit tests alone are not browser qualification.
- Login redirect: renew interactive auth, verify origin and app-ready selector. Do not bypass MFA.
- Missing baseline: verify PNG dimensions, theme, hash, crop and sign-off.
- Noisy diff: stabilize fixtures, browser and font rendering; use narrowly reviewed masks; review per-screen semantic geometry rather than treating pixels as fidelity score.
- Broken selectors: use stable app-owned test IDs or accessible labels; confirm permissions and Lightning navigation after seasonal releases.
- Report storage: private local folder only. Screenshots/trace may contain Salesforce data, session details and unmasked content; never upload live reports to public services or CI artifacts without review. Masks affect screenshots, not trace snapshots. Review private data before sharing.
- Exceptions: explicit screen/state/viewport/testId, owner, reason, expiry and ID in local settings; only P2 findings may be accepted, never block a missing baseline or mandatory assertion.
- Cleanup old timestamped reports: `npm run clean -- --confirm DELETE-OLD-REPORTS`. Baselines and local auth are not removed.
- Optional Actions workflow uses synthetic app only; no production credentials, Salesforce deployments or dedicated runners.

## Acceptance
Confirm all actual routes and required states; review reference PDF and regression baselines per viewport/theme; seed and verify non-production fixtures; run all types for all mandatory screen states; inspect critical/serious findings and manually verify focus, permissions and business data consistency; archive reviewed run evidence. See Docs/IMPLEMENTATION-HANDOVER.md for open live dependencies.
