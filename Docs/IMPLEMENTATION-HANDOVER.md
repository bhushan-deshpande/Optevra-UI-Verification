# Handover and qualification register

## Delivered framework
- Configuration-driven 23 screen identifiers (S01–S15 with all S14 subdivisions, plus ROI); candidate routes left disabled until runtime proof.
- Protected interactive auth and discovery, preflight, selection, execution, failed-screen rerun and evidence export.
- Functional actions and state assertions, geometry/computed-style checks, axe, runtime and readiness measurements, separate image regression and design comparisons with explicit approval/hashes.
- Local CSV/JSON/HTML report, evidence links, source-correlation utility, local retention, pinned npm dependencies, synthetic sample and tests.
- Optional manual synthetic GitHub Actions workflow. Existing Backstop configuration is legacy and not part of the supported execution path; Playwright and pixelmatch implement the common path.

## Outstanding qualification (not falsely marked complete)
| Work | Ownership |
|---|---|
| Actual Salesforce dev org URL, interactive MFA and dedicated test principal | Operator |
| Candidate routes, selectors, app boundary, supported theme and actual screen-state checks | Operator + UI owner |
| Approved design PDF revision and exact page/crop for each state/viewport/theme | UI owner |
| Pre-seeded fixture data and safety verification; manual records lifecycle | Operator |
| Initial approved regression captures, threshold/mask review | UI owner |
| Source revision bound to deployed org; confirmed root causes | UI owner |
| Manual keyboard/focus, permission and data-consistency checks | UI owner |
| Full live run, evidence review, sign-off | Operator |
| Automated write/seed/cleanup for Salesforce records | Not implemented; read-only runner intentionally avoids record mutation. |

No app changes are performed. Browser traces are local and may contain sensitive data. Avoid sharing trace without review. No data from a synthetic run proves Salesforce readiness.

## Framework validation evidence (23 December 2026)
- Dependency install and lockfile generation succeeded; Node v24.24.0, npm 11.21.3. Node 22+ is the supported runtime.
- Offline unit tests: 7 passed, 0 failed (registry, empty/unknown selection, origin allowlist, traversal/locator guard, PNG visual comparison and dimensions, missing/invalid baseline, HTML/CSV escaping).
- Synthetic positive browser run: 2/2 screen-viewport executions passed, zero findings.
- Synthetic negative browser run: 2/2 executions correctly failed, 12 findings: missing component, broken action, document overflow, missing component geometry, missing image alternative text and JS exception across both viewports. Expected nonzero exit.
- Standard Playwright Chromium download was blocked (access denied); tests were executed with temporary Chromium 158.0.8127.0 via the supported executable override. The default pinned Playwright browser installation still requires validation on the operator's machine.
- Live preflight with absent credentials, route and screen contract correctly blocked. Live Salesforce execution not performed.

No real org credentials, design baselines, or screenshots are committed. The local preflight intentionally blocks all unverified screen states. Synthetic and unit qualification is not acceptance of the Salesforce application.
