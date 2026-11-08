# Modules 2 and 3: implementation and operation

## Proposal traceability and agreed decisions

Source: `proposal_project (2).pdf`, section 5.1, printed pages 7–8 (PDF pages 8–9). Household fields also follow the project objectives on printed page 6 and field collection description on printed page 11.

The proposal provides feature names, but no detailed data dictionary, assessment formula, or verification permissions. During implementation the project owner explicitly chose to retain the existing **MongoDB** architecture and authorized **documented configurable assessment rules with administrator-only verification**. These rules are implementation policy, not formulas quoted from the proposal or validated humanitarian standards.

| Proposal requirement | Implemented behavior |
| --- | --- |
| Dynamic emergency announcements | Administrators create, edit, publish, schedule, expire and withdraw sourced announcements. Public pages refresh every minute and support manual refresh. District filtering includes nationwide announcements. |
| Relief camp finder | Public district, service and operational-status filters; address, coordinates, map link, contact, services, reported capacity/occupancy, and update time. |
| Help request tracking | Each household's relief request receives a random private reference. Public tracking shows registration verification progress without identity or medical details. |
| Affected area information | Sourced, dated area reports with severity and public guidance; drafts, future reports and expired reports are excluded from public results. |
| Household record validation | Four-step form plus independent server validation of identity format, contact, address, household size, vulnerability counts, incident date, damage and relief needs. |
| Duplicate detection | Atomic unique CNIC digest index plus potential demographic/contact matches presented to administrators for human review. |
| Vulnerability score | Versioned, configurable, deterministic advisory score with contributing factors and a stored policy snapshot. |
| Damage severity classification | Deterministic classification of submitted damage observations with visible reasoning and configurable labels. |
| Verification workflow | Administrator-controlled review, correction requests, resubmission, verification, rejection and reopening; version checks prevent lost updates. |

Module 4 mapping/geospatial assessments, module 5 AI priority models, module 6 NGO assignments, module 8 allocations/deliveries and module 9 offline/SMS sync remain separate proposal modules. Camp location links support this module's finder; a GIS assessment map is not implemented here. Tracking describes verification of the household's included relief request and does not claim allocation, dispatch or delivery.

## User journeys

1. Open `/` without signing in to read published information or track a request.
2. Sign in as a Household, Volunteer or Admin and select **Household records / Household verification → Register household**.
3. Complete identity/location, member counts, damage/needs, and review. Submission creates a `submitted` record and private tracking reference.
4. Save the reference. The submitting account can retrieve it from the record later. Refreshing or leaving an unfinished form discards unsaved information; sensitive drafts are not saved in browser storage.
5. An administrator opens the record, checks possible duplicates, and starts review.
6. The administrator verifies, rejects, or requests corrections with an explanatory note. The submitting account sees the note and history.
7. A record returned for corrections can be edited and resubmitted. Verified/rejected records can be reopened by an administrator for another review.

Administrators publish portal information through **Portal publishing**. Every entry requires a source. No emergency reports, camps, or official feeds are invented or automatically seeded into the application database. With a fresh database, the portal deliberately displays empty states until real information is published.

## Permissions

| Action | Public | Household | Volunteer | NGO / Donor | Admin |
| --- | --- | --- | --- | --- | --- |
| Read published portal information | Yes | Yes | Yes | Yes | Yes |
| Track with a private reference | Status only | Status only | Status only | Status only | Status only |
| Register households | No | Yes | Yes | No | Yes |
| List/read household records | No | Own submissions | Own submissions | No | All |
| Edit submitted / returned records | No | Own submissions | Own submissions | No | All |
| Read possible duplicate identities | No | No | No | No | Yes |
| Make verification decisions | No | No | No | No | Yes |
| Publish portal information | No | No | No | No | Yes |

Household ownership means the authenticated submitting account. No client-supplied owner or organization ID is accepted. NGO case access requires the later assignment module; organization membership alone does not grant access to the registry. Server-side role, session, origin and CSRF checks apply to protected writes. Unauthorized household identifiers return 404 to avoid revealing ownership.

## Validation and duplicate handling

- CNIC accepts 13 ASCII digits or `#####-#######-#`; separators are normalized and repeated-single-digit placeholders are rejected. This is **format validation, not NADRA verification**. No external identity service is connected.
- Only a keyed SHA-256 digest and masked CNIC are stored. Full CNIC is neither returned nor persisted. Human identity checks must be performed through the organization's authorized verification process.
- Exact CNIC matches are prevented by a database unique index, including simultaneous submissions. A duplicate response exposes no existing record details. If a submission succeeds but its response is lost, the submitting account can recover the record and reference from its list.
- Possible duplicates share a normalized contact number in the same district, or share normalized name, district and family size. Unicode/case/spacing are normalized for comparison. Pakistani `03…`, `923…`, `+923…` and `00923…` contact formats normalize to a common form.
- These conservative checks are not fuzzy-name AI. A shared family phone may be legitimate. Possible matches are not automatically merged or rejected. Administrators must acknowledge reviewing them before verification, explain the finding, and can open linked candidates. The current first 20 matches and total are shown; the decision event records their IDs/count.
- Each vulnerability count is between zero and family size. Under-5 and 60+ age groups are disjoint and their combined count cannot exceed family size. Disability/pregnancy counts may overlap age groups.
- Family size is 1–100. Relief items are selected once from food, water, medical, shelter and hygiene. Coordinates must occur together and fall in valid latitude/longitude ranges. Future incident dates are rejected using Pakistan time.

## Assessment policy

The default version is `household-v1`. Each factor contributes once when present, regardless of how many members have that factor:

| Factor | Default points |
| --- | ---: |
| At least one child under 5 | 15 |
| At least one adult aged 60+ | 15 |
| At least one member with a disability | 25 |
| At least one pregnant member | 15 |
| Reported urgent medical need | 30 |

The score is the sum capped at 100. A zero score means no scored factors were reported; it is not a finding that the household needs no assistance. There are no automatically assigned urgency bands or allocation decisions.

Damage classification follows this precedence:

1. Home destroyed → **Destroyed**.
2. Otherwise, reported structural damage → **Severe**.
3. Otherwise, floodwater entered home → **Moderate**.
4. Otherwise → **No reported housing damage**.

Displacement and narrative damage remain available to reviewers but do not add an undocumented score. The observations are self-reported until human verification; this is not a structural safety assessment.

Configure weights and labels using `HOUSEHOLD_POLICY` as a JSON object in `backend/.env`, for example:

```dotenv
HOUSEHOLD_POLICY='{"version":"household-v2","young_children":20,"elderly_members":20,"disabled_members":25,"pregnant_members":15,"urgent_medical":20,"destroyed_label":"Destroyed","structural_label":"Severe","water_label":"Moderate","none_label":"No reported housing damage"}'
```

Change `version` whenever policy changes. Each saved registration/revision includes the policy snapshot, factor breakdown and classification basis. Changing configuration applies to new or edited submissions, not silently to existing assessments. Restart the API after configuration changes. Production policy should be approved by the responsible relief organization before operational use.

## Verification transitions and integrity

```text
submitted → under_review → verified
                        → rejected
                        → needs_changes → submitted (edit/resubmit)
verified / rejected / needs_changes → under_review (admin reopen)
```

Submitted records can be edited before review. Records under review or with final decisions are locked against direct edits. The API requires a current integer version on edits and reviews; conflicting/stale saves return 409. Every accepted mutation increments the version and appends a history event atomically in the same MongoDB document. Read, review and update buttons provide refresh paths. Event notes are visible to the submitting account, so administrators should avoid including other households' private information in them.

The application exposes no history-edit/delete endpoint. These embedded histories provide module-level traceability; they are not a substitute for module 12's proposed immutable security logging or protection against database administrators.

## API surface

All routes use `/api/v1`:

| Method and path | Purpose |
| --- | --- |
| `GET /public/announcements`, `/public/camps`, `/public/areas` | Paginated published content; district filters; camp status/service filters |
| `POST /public/track` | Status-only lookup with `{ "reference": "RHM-<32 random hex characters>" }` |
| `GET/POST /admin/portal/{kind}` | List drafts/published content or create content with `{ "data": {...} }` |
| `PATCH /admin/portal/{kind}/{id}` | Replace editable fields with `{ "version": n, "data": {...} }` |
| `GET /households/policy` | Current policy for authorized registrars |
| `GET/POST /households` | Scoped paginated registry / create registration |
| `GET/PATCH /households/{id}` | Scoped detail / full validated update with version; omit CNIC to preserve identity |
| `POST /households/{id}/review` | Admin-only status transition with version, explanatory note and duplicate acknowledgment |

`kind` is `announcements`, `camps`, or `areas`. List responses include `items`, `total`, `page`, and `page_size`. Public tracking uses POST so references are not placed in URLs/access logs; browser code never stores them in local storage. Tracking attempts are rate limited, and private references contain 128 random bits. Anyone given a reference can view its status; they cannot retrieve the household details.

## Configuration, migration and deployment

MongoDB indexes are created idempotently during application startup in `database.initialize`. Existing authentication collections are retained; new collections are `households` and `portal_content`. There is no destructive migration or required sample-data import. Startup must fail if indexes cannot be created, rather than silently disabling duplicate guarantees.

`node scripts/configure-local.mjs` creates a new `.env` with independent random session and identity secrets, preserving existing files. **`HOUSEHOLD_IDENTITY_KEY` must be stable, securely backed up and at least 32 random characters.** Production requires it. Development installations without it fall back to `JWT_SECRET` for compatibility. If household records already exist under that fallback, set `HOUSEHOLD_IDENTITY_KEY` to the old JWT secret before rotating the JWT secret. Changing the identity key would invalidate comparison with old CNIC digests; the original CNICs are not retained for automatic rehashing.

Use the README's existing secure-cookie, HTTPS, exact-origin and SMTP production settings. Deploy the frontend and `/api` behind the same origin; the browser uses same-origin session cookies. Serve `index.html` for frontend route fallbacks. Keep MongoDB private, authenticate database connections, restrict application database permissions and protect backups containing addresses, contact and vulnerability information. Keep application/proxy logs free of request bodies and tracking references.

Before operational rollout, have the relief operator validate scoring policy, staff review procedures, current portal sources and data-retention arrangements. The supplied checks demonstrate local functionality; load testing, deployment monitoring, backup recovery and external identity/source integrations are not claimed as completed.

## Verification

```powershell
npm.cmd ci
npm.cmd run build
cd backend
.venv\Scripts\python.exe -m pip install -r requirements-dev.txt
.venv\Scripts\python.exe -m pytest -q
cd ..
npx.cmd playwright install chromium
npm.cmd run test:e2e
```

API tests use isolated `rahma_test_<uuid>` databases. Browser tests launch their own API at port 8011, frontend at port 5174, and a disposable `rahma_e2e_<uuid>` database. MongoDB must be running; override only `MONGODB_TEST_URI` for another test server. Test-only accounts are created only by the browser-test server. Database cleanup happens at normal shutdown; an abruptly killed run may leave its uniquely named test database for manual cleanup.

Coverage includes validation, exact duplicate races, score/classification rules, privacy, owner isolation, role/CSRF enforcement, stale edits, correction/resubmission, conflicting decisions, potential duplicate acknowledgment, public tracking throttling, scheduling/expiry, camp filters, publication withdrawal, and browser journeys on desktop/mobile. Playwright stores failure traces and portal screenshots in ignored `test-results/`.
