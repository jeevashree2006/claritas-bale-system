# Claritas Bale Payment – End-to-end test report

**Build:** branch `jeeva`, uncommitted working tree · **Date:** 08 Dec 2026 · **Environment:** local (API :5000, web :5173, MySQL 8 on :3307) · **Data:** fresh `seed-demo.js` (vendors P/Q/R, bills DEMO-B-001…007)

## 1. Summary

| | Result |
|---|---|
| Automated API checks | **Re-test after all fixes: 170 run · 169 passed · 1 failed** (by design, N-1). First run: 157 passed. |
| UI checks (Admin + MD, desktop + 375 px phone) | all passed |
| Production build (`vite build`) | passes |
| Critical / blocking defects | **none** |
| Defects found | 6 – **all fixed and re-tested**; 3 notes remain |

**Verdict:** the Money Out flow (FIFO → exceptions → approvals → release → paid → audit → dashboard) is functionally correct, safe under concurrent use and consistent with the database. All six defects are fixed and re-tested.

## 2. Scope

| Area | Status in this build | Tested |
|---|---|---|
| Sign-in, session, roles | built (foundation) | yes – full |
| Home › Dashboard | built (Money Out part by Jeeva) | yes |
| Bale Payments: FIFO, Approvals + Exceptions, Payment List | built (Jeeva) | yes – full |
| System: Agents & Alerts, Audit Logs | built (Jeeva) | yes – full |
| Purchases, Inventory, Documents, Users, Business Rules | **placeholder screens** (Shipani, not yet built) | access + rendering only |

## 3. What was tested

| Suite | Checks | Pass | Notes |
|---|---|---|---|
| Authentication & session | 22 | 19 | wrong/unknown login, SQL/NoSQL injection, malformed JSON, forged / `alg=none` / expired / role-tampered tokens, logout, deactivated user, brute force |
| HTTP headers, CORS, limits | 5 | 5 | helmet headers, no X-Powered-By, foreign origin refused, 2 MB body limit → 413, JSON 404 |
| Role matrix (every endpoint × anon / Admin / MD) | 27 | 22 | see D-04 |
| MD write attempts on every write endpoint | 10 | 10 | all 403 |
| Audit log append-only (PUT/PATCH/DELETE) | 6 | 6 | no write route exists |
| Hostile query params on 9 list endpoints | 9 | 8 | SQL injection, bad dates, negative/huge paging, 5 000-char search – never a 500; allocations page size 5 000 is by design (CSV) |
| Bad ids (`abc`, `0`, `-1`, `1e3`, `1;DROP`, huge) | 6 | 6 | 400/404, never 500 |
| FIFO rules | 8 | 8 | 3 parallel runs → 1 succeeds; demo result exact; never over-allocates a bill or a conversion; payment = sum of lines; amount = qty × rate; bad scope → 400 |
| Exceptions | 11 | 11 | thresholds come from `business_rules` (changed SMALL_LOT_KG live → result changed); unconfigured rule reported; parallel detection → no duplicates; reason rules; REJECT is final |
| Approvals | 13 | 11 | open exception blocks approval; 4 parallel approvals → exactly 1; partial amount 0 / negative / text / = full / > full refused; hold → bill ON_HOLD; see D-05 |
| Release & paid | 19 | 19 | held / rejected can't be released; can't pay before release; 5 parallel releases → 1; 3 parallel mark-paid → 1; allocations locked; bad Zoho ref / future / invalid date refused; batch validation and duplicate ids |
| Locked allocations | 2 | 2 | a later FIFO run never changes locked lines; new stock skips ON_HOLD bill and goes to next-oldest bill |
| Agents | 7 | 5 | MD review rules (required, ≤ 255), alert de-duplication, double acknowledge → 409; see D-06 |
| Audit trail | 16 | 16 | every action written with its actor |
| Dashboard reconciliation | 8 | 8 | all 7 Money Out figures equal direct SQL; legacy summary unchanged |

### UI (browser)

| Check | Result |
|---|---|
| Deep link without session → sign-in page | ✅ |
| Empty sign-in → "Email / Password is required"; wrong password → "Invalid email or password" | ✅ |
| Sign in as MD → read-only dashboard, agents table, audit count | ✅ |
| MD opens FIFO / Users by URL → "You don't have access to this screen" | ✅ |
| MD: no Generate alerts / Acknowledge / enable toggles; Review available; review recorded | ✅ |
| Sign out; Back button does not re-enter the app | ✅ |
| Invalid / expired token in browser → returned to sign-in | ✅ |
| Stored XSS: reason `<img onerror=…><b>…</b>` shown as plain text, script not run | ✅ |
| Full Admin flow by clicking (run FIFO → detect → approve full / partial / hold → approve / reject → release → batch release → mark paid → audit → dashboard) | ✅ |
| All 15 screens render; unknown URL → "Page not found" | ✅ |
| 375 px phone: no horizontal page scroll on any Money Out / System screen (Admin and MD) | ✅ |

## 4. Defects

| ID | Sev | Area | Defect | Steps / evidence | Owner |
|---|---|---|---|---|---|
| D-01 ✅ fixed | High | Auth | **Sign-out does not end the session.** The JWT keeps working for up to 8 h after logout. | Log in → `POST /auth/logout` (200) → same token on `/dashboard/summary` → 200 | foundation (`auth`) |
| D-02 ✅ fixed | High | Auth | **Deactivated user keeps access until the token expires.** Only `/auth/me` re-checks `is_active`; every other API trusts the token. | Deactivate a signed-in user → `/auth/me` 401 but `/agents/runs` 200 | foundation (`authenticate` middleware) |
| D-03 ✅ fixed | High | Auth | **No brute-force protection on sign-in.** 25 wrong passwords in a row all answered 401, no throttling or lockout. | loop `POST /auth/login` | foundation |
| D-04 ✅ fixed | Medium | Money Out | **API lets MD read Admin-only screens' data.** Approvals, Exceptions, Decision history, Payment List and the Finance CSV export return 200 for MD, while the menu/route config (and the agreed decision) is Admin-only. | MD token → `GET /api/payments/export` 200 | Jeeva – `approvals.routes.js`, `payments.routes.js` (`read` role list) |
| D-05 ✅ fixed | Low | Approvals | Partial amount with more than 2 decimals is accepted and silently rounded (100.555 → ₹100.56) instead of refused. | `APPROVE_PARTIAL amount=100.555` → 200 | Jeeva – `exceptions.service.js` `parseDecision` |
| D-06 ✅ fixed | Low | Agents | Disabling the FIFO Allocation agent does not stop FIFO runs, and those runs are then missing from agent history (no agent run is recorded). Same pattern for the Exception agent. | `PATCH /agents/:id {is_enabled:false}` → `POST /fifo-runs` 201 | Jeeva – decide: block runs (409) or record anyway |

### Fixes (re-tested 08 Dec 2026)

- **D-04** `approvals.routes.js`, `payments.routes.js`: every Approvals / Exceptions / Payment List endpoint is now Admin-only (MD → 403), matching the menu config.
- **D-05** `exceptions.service.js` `parseDecision`: a partial amount with more than 2 decimals is refused with "Partial amount can have at most 2 decimal places".
- **D-06** new `assertAgentEnabled()` in `agent-activity.service.js`, called by `runFifo` and `detectExceptions`: a switched-off FIFO / Exception agent now refuses the run with 409 "… is switched off in System › Agents". `FifoAllocationPage.jsx` now shows the server's 409 message instead of always "a run is already in progress" (found while re-testing).

- **D-01 / D-02** migration `20261208_1900_jeeva_auth_sessions.sql` adds `users.token_version`; every token carries it (`tv`). `authenticate` now re-reads the user on each request: inactive user → 401, token version out of date → 401 "Your session has ended", role taken from the database. Sign-out bumps the version, which ends that user's sessions on every device. Tokens issued before the migration keep working until the next sign-out.
- **D-03** new `auth/login-throttle.js` (no new dependency): 5 failed sign-ins for one email from one IP within 15 min → 429 with Retry-After and "Too many failed sign-in attempts. Try again in N minute(s)."; 30 failures from one IP across emails → IP blocked; a successful sign-in resets the counter. Counters are in memory (reset on API restart; use a shared store if the API ever runs on several servers).
- Shared files touched for D-01…D-03: `server/src/middleware/authenticate.js`, `server/src/modules/auth/auth.controller.js`, `auth.service.js` (+ new `login-throttle.js` and the migration). Tell Shipani before merging.

### Notes (not defects)

- **N-1** `GET /fifo-runs/allocations` accepts `pageSize` up to 5 000 – intentional for the CSV export; other lists cap at 200.
- **N-2** Material In screens (Vendors, Bills, Assemblies, Warehouses, Downtime, Uploaded Reports, Users, Business Rules) are still placeholders: they show "No … yet" even though the API returns data, and business-rule thresholds cannot be edited in the UI yet (Shipani's modules).
- **N-3** The client has no ESLint config file, so `eslint` cannot run (ESLint 10 needs `eslint.config.js`).

## 5. Test data & clean-up

All checks ran on DEMO-tagged rows plus one temporary user and one temporary conversion (DEMO-C-QA1), both removed or removable with `node database/seed-demo.js --clean`. Business-rule values changed during testing were restored. Audit entries are append-only and remain.
