# Security Summary

**Reviewed Files**: 11 core backend, database, and client files (plus a codebase-wide pattern scan and a 305-package dependency audit)
**Issues Resolved**: 7 fixed in code/schema, 2 follow-up items noted

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Double-approval race condition | `server.ts` | 2083 | Approving a subscription in Supabase mode read the row and then updated it in two separate steps, allowing simultaneous clicks or requests to extend a user's subscription twice. | High | Fixed | Replaced the read-then-update flow with a single conditional update requiring `.eq('status', 'pending')`, returning `409 Conflict` if the payment was already reviewed. |
| Duplicate UTR reuse | `server.ts` / `supabase/schema.sql` | 1310 / 89 | Candidates could resubmit the same UPI transaction reference (UTR) across multiple requests to request extra subscription time. | Medium | Fixed | Added a case-insensitive duplicate check against `pending` and `active` records (returning `409`) and added a partial unique index `idx_subscriptions_unique_utr` in `supabase/schema.sql` to back it up at the database level. |
| Wildcard pattern matching in UTR check | `server.ts` | 1300 | The `.ilike()` lookup passed the raw UTR string, so inputs containing `%` or `_` could act as wildcards and falsely match existing subscriptions. | Medium | Fixed | Restricted `utr_reference` characters with a strict allowlist regex and escaped `\`, `%`, and `_` before running `.ilike()`. |
| Missing rate limits on auth & payments | `server.ts` | 135 | Login, signup, first-run admin setup, and payment submission routes had no throttling against repeated brute-force or spam attempts. | Medium | Fixed | Added rate limiting (`authLimiter`: 25 requests / 15 min per IP on auth routes; `subscriptionLimiter`: 10 requests / hour per user on `POST /api/subscriptions`). |
| Uncaught async errors in upload & file routes | `server.ts` | 920 / 926 / 976 / 1014 / 1408 | Async callbacks inside `multer` upload handlers and file-signing routes were not wrapped to forward unexpected rejections to Express's JSON error handler. | Medium | Fixed | Wrapped upload callbacks in `try/catch` forwarding errors to `next(err)`, and wrapped file-signing and subscription reject routes in `asyncHandler`. |
| Orphaned screenshot files on failed inserts | `server.ts` | 1277 | Optional UPI screenshots written to local disk were left behind if the subsequent database insert failed (for example, on a duplicate UTR `23505` error). | Low | Fixed | Added `cleanupScreenshot()` on both insert failures and unexpected exceptions in `POST /api/subscriptions`. |
| Overbroad table insert grant | `supabase/schema.sql` | 269 | `authenticated` users had `insert` granted on `public.profiles` even though profiles are created automatically by the `on_auth_user_created` database trigger. | Low | Fixed | Removed `insert` from the `authenticated` grant on `public.profiles`, keeping only `select` and `update` (with privileged columns locked by `trg_protect_profile_columns`). |
| Payment screenshots stored on local disk | `server.ts` | 1354 | In Supabase mode, optional payment screenshots are still written to local `storage/screenshots/` rather than Supabase Storage, so files can disappear after container restarts. | Low | Needs Follow-Up | Left on local disk to preserve the free-tier single-bucket setup (`resumes`). Move screenshots to a private Supabase Storage bucket (e.g., `payment-proofs`) if deploying on ephemeral hosting. |
| Pending Supabase schema refresh | `supabase/schema.sql` | 89 / 269 | The new partial unique UTR index and tightened `profiles` grant need to be executed in the live Supabase SQL Editor (and in-memory rate limits/session fallback reset on restart). | Low | Needs Follow-Up | Re-run the updated `supabase/schema.sql` in Supabase SQL Editor, and set a persistent `SESSION_SECRET` (plus shared rate-limit storage if scaling to multiple server instances). |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| API Keys & Secrets | `server/supabase.ts` | `SUPABASE_SERVICE_ROLE_KEY`, `SESSION_SECRET`, and `ADMIN_PASSCODE` are read only on the server (`process.env`) and never exposed to browser bundles. |
| Authentication & Passwords | `server/auth.ts` | Local passwords use per-user random salt with `scryptSync` and constant-time comparison (`timingSafeEqual`); Supabase sessions are validated server-side via `auth.getUser()`. |
| Browser Token Storage | `src/lib/api.ts` | Auth tokens are kept in memory only (the only `localStorage` entry is the light/dark theme preference). |
| Role-Based Access & Blind Listings | `server.ts` / `supabase/schema.sql` | Admin endpoints enforce `requireAdmin`; public/student feeds read from the `public_jobs` view and `toPublicJob()`, stripping `real_company_name`, `hr_contact`, and commission columns. |
| File Upload Validation & Path Safety | `server.ts` / `server/store.ts` | Resumes require `.pdf` extension, `application/pdf` MIME type, `%PDF-` magic bytes, and a 2MB cap; screenshots verify PNG/JPG/WEBP magic bytes; disk paths are checked with `resolveSafePath()` using `path.sep`. |
| Signed Preview URLs | `server.ts` / `server/auth.ts` | Private resumes and screenshots are served via 5-minute signed URLs after verifying owner or admin identity. |
| Spreadsheet Export Safety | `server.ts` | CSV exports pass every cell through `csvCell()` to neutralize leading formula characters (`=`, `+`, `-`, `@`, tab, CR). |
| Safe Rendering & Links | `src/` | Zero instances of `dangerouslySetInnerHTML`, `innerHTML`, `eval`, `window.open`, or `window.alert`; profile URLs are validated to `http://` or `https://` via `safeHttpUrl`. |
| Error Handling | `server.ts` | Unknown `/api/*` routes return JSON `404`, malformed JSON returns JSON `400`, and unexpected failures return a generic JSON error without stack traces. |
| Dependency Audit | `package.json` | `bun audit` reported 0 vulnerabilities across 305 installed packages. |

## PoC Verification

### Concurrent Double-Approval of a Payment Request

#### Summary
| Field | Value |
|---|---|
| Issue Type | Race Condition on Subscription Approval |
| Impact | High |
| Affected File | `server.ts:2067-2114` |
| Test Scenario | Two simultaneous `POST /api/admin/subscriptions/:id/approve` requests sent for the same pending subscription ID |

#### How It Was Fixed
Changed the Supabase service-role approval step to a conditional update that only succeeds when `status` is still `'pending'`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Both requests enter `POST /api/admin/subscriptions/:id/approve` (`server.ts:2067`) and pass `requireAdmin` | Admin session verified |
| 2 | Both execute `.update({ status: 'active', ... }).eq('id', req.params.id).eq('status', 'pending')` (`server.ts:2083-2088`) | Database row lock lets only the first update match |
| 3 | First request extends `subscription_expires_at` once; second receives `null` from `.maybeSingle()` and returns `409` (`server.ts:2094-2097`) | **Handled Safely** |

#### Conclusion
**Fix Verified** - A pending payment can only transition to `active` once, preventing accidental double-extension of subscription access.

### Duplicate and Wildcard UTR Submission

#### Summary
| Field | Value |
|---|---|
| Issue Type | Payment Reference Reuse & Wildcard Pattern Matching |
| Impact | Medium |
| Affected File | `server.ts:1291-1328` |
| Test Scenario | Candidate submits `utr_reference: "%%%%%%"` or resubmits an existing UTR with different casing (`"ab123456"` vs `"AB123456"`) |

#### How It Was Fixed
Added an allowlist regex rejecting wildcard characters like `%`, escaped `\`, `%`, and `_` before querying `.ilike()`, enforced a `409` duplicate check, and added a case-insensitive partial unique index in `supabase/schema.sql`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Request enters `POST /api/subscriptions` (`server.ts:1274`), passes `requireAuth` and `subscriptionLimiter` | Throttled and authenticated |
| 2 | `"%%%%%%"` fails the `utr_reference` regex at `server.ts:1299` | Rejected with `400 Bad Request` |
| 3 | `"ab123456"` is escaped at `server.ts:1310` and matched against existing `pending`/`active` rows (`server.ts:1313-1328`) | Rejected with `409 Conflict` |
| 4 | Even under simultaneous submissions, `idx_subscriptions_unique_utr` (`supabase/schema.sql:89`) raises Postgres `23505`, handled at `server.ts:1377-1382`, and `cleanupScreenshot()` deletes any temp upload | **Handled Safely** |

#### Conclusion
**Fix Verified** - Wildcard inputs cannot probe or block other payments, and reused UTRs are rejected both in code and at the database layer.

### Repeated Authentication Attempts & Malformed Requests

#### Summary
| Field | Value |
|---|---|
| Issue Type | Missing Brute-Force Throttling & Error Exposure |
| Impact | Medium |
| Affected File | `server.ts:135`, `server.ts:573`, `server.ts:2190-2214` |
| Test Scenario | Burst of >25 `POST /api/auth/login` calls from one IP, malformed JSON body (`{bad`), and unauthenticated `GET /api/admin/overview` |

#### How It Was Fixed
Applied `authLimiter` (25 requests per 15 minutes per IP) to auth endpoints and verified JSON-only error responses across unknown routes, malformed JSON, and invalid credentials.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Unauthenticated `GET /api/admin/overview` hits `requireAdmin` | Returned `401 {"error":"Authentication required"}` |
| 2 | Malformed JSON body `{bad` hits Express error middleware (`server.ts:2202`) | Returned `400 {"error":"Invalid JSON request body."}` |
| 3 | Unknown route `GET /api/does-not-exist` hits `/api/*` handler (`server.ts:2191`) | Returned `404 {"error":"API endpoint not found."}` |
| 4 | Once an IP exceeds 25 requests in 15 minutes, `authLimiter` (`server.ts:126-129`) returns `429` before reaching password or Supabase checks | **Handled Safely** |

#### Conclusion
**Fix Verified** - Auth routes are throttled against brute-force bursts and error responses return clean JSON without exposing internals.
