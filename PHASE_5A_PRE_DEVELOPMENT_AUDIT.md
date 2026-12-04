# EMS Phase 5A — Pre-Development Audit and Safe Start

Audit date: 2026-12-04  
Repository: `education-management-system-project`  
Local branch: `main`  
Local HEAD: `6248a826b0baa932cc1e2e3e47ea36c2b09c2727` (matches the supplied latest verified GitHub `main` commit)

## Recommendation

**PARTIALLY READY** — safe planning and read-only source investigation can proceed. Implementation cannot be assigned a repository-defined first module because no Phase 5 roadmap, phase plan, scope statement, or acceptance criteria were found. Do not start implementation until Phase 5 scope and this report have been reviewed. The user's authorization permits safe planning and independent development despite Phase 4F being incomplete, but it does not waive the outstanding database-safety gates for work that depends on them.

## Phase 5 objective and documented scope

No Phase 5 objective, module list, sequence, dependencies, or acceptance criteria are documented in the checked-in repository at the audited commit. Searches across Markdown documentation and source/config files found Phase 4F references only. The root README documents the MERN stack, roles, and broad architecture, but does not describe Phase 5.

Consequently, an exact Phase 5 starting module cannot be derived from repository evidence. Choosing one from the existing feature inventory would invent scope. A Phase 5 scope/roadmap document is a required planning input before selecting a first module.

## Repository and Git status

- `git status --short --branch` (using a command-scoped safe-directory override because the sandbox identity differs from repository ownership): `main...origin/main`.
- The worktree has eight untracked JSON reports under `docs/phase4f-reports/`, timestamped 2026-12-04. They are existing user/worktree artifacts and must be preserved.
- No tracked modifications were reported at audit start.
- Local HEAD matches the supplied latest verified GitHub `main` commit exactly.
- No fetch, checkout, reset, commit, push, merge, or history modification was performed.

## Phase 4F status and conflict

Phase 4F is **not complete**. `PHASE_4F_FINAL_COMPLETION_REPORT.md` states that fresh outputs from the required audits are absent and no database-dependent pass is claimed. The Phase 4F documents record these remaining gates:

| Gate | Status / consequence for Phase 5 |
|---|---|
| Preflight | User-reported PASS; does not resolve the other gates. |
| Backup verification | BLOCKED. No live archive integrity, coverage of tenant and platform databases, or isolated restore is proven. Any feature requiring migration, destructive repair, or data-dependent regression must wait. |
| Capacity audit | Inventory has 55 collections; Atlas tier capacity still requires confirmation. Avoid plans that add collections/indexes until capacity is confirmed. |
| Index decision audit | BLOCKED. Do not perform index cleanup or migrations. Avoid schema/index work dependent on the pending decisions. |
| Role-reference audit | User-reported PASS. Do not generalize this to all platform or tenant readiness. |
| Two-institute readiness/regression | BLOCKED; only one active institute is currently ready. Cross-institute isolation acceptance cannot be demonstrated on production data; use only a separately verified disposable test database. |
| Final verification | BLOCKED. |
| Platform DB selection | Needs correction and independent verification that the configured URI selects `ems_platform`. Do not use platform DB behavior as verified until corrected and checked. |
| Website Editor nested-array ownership | Requires investigation. Website Editor work that reads/writes nested institute-owned arrays must wait for an explicit ownership and isolation audit. |

There is a conflict between the old Phase 4F orchestrator verdict (`PHASE 5 NOT AUTHORIZED`) in saved JSON and the current user instruction explicitly authorizing safe Phase 5 planning and independent development. This report follows the current authorization for planning; it does not mark Phase 4F complete or treat the database safety gates as waived. The saved reports are untracked, generated artifacts, not proof of database completion.

## Existing architecture and boundaries

- JavaScript only; React/Vite with normal CSS; Node/Express/Mongoose.
- Preserve the existing Option A architecture: tenant records use the shared tenant database and must be scoped by authenticated `instituteId`.
- Never accept frontend-provided `instituteId` as authority. Derive institute context from authenticated backend middleware.
- Preserve existing response shapes and business logic.
- Do not modify Exam Result workflows or Subject Question Bank.
- No destructive database operations, migrations, index cleanup, or production-data regression tests.
- No Phase 5 feature requirement can currently be tested for completeness because no feature scope is specified. The invariants above remain mandatory for any later-approved module.

## Module sequence

### Repository-defined sequence

**None found.** The repository does not identify any Phase 5 starting module or subsequent module order.

### Proposed safe sequencing method (planning recommendation, not a requirements claim)

After the Phase 5 roadmap is supplied/reviewed, sequence modules by dependency and data risk:

1. Choose the documented first module only after tracing its existing UI/API/model dependencies and confirming it does not depend on a blocked Phase 4F gate.
2. Implement independent presentation or validation work only where the approved module scope is clear and no database/schema/index change or unresolved tenant ownership is involved.
3. For any module touching institute-owned records, first establish the authenticated institute context and trace all list/read/create/update/delete paths, references, uploads, and nested arrays.
4. Defer platform-database-dependent work until database selection is corrected and verified.
5. Defer database migrations, index/schema changes, destructive repair, and data-dependent behavior until backup verification, capacity/index decisions, and required isolated regression are complete.
6. Run module-focused checks and, where tenant isolation changes, isolated two-institute regression before marking the module accepted.

This method does not select a feature. It prevents a guessed dependency order from being mistaken for the project's Phase 5 plan.

## First module: files and readiness

**First module: undefined in repository documentation.** Therefore, there is no defensible exact list of files to modify for a first module. No application source files were modified during this audit.

For the first module selected after scope review, the file audit should trace the applicable existing slices, as present in this repository:

- `backend/src/models/<module model>.js`
- `backend/src/controllers/<module>.controller.js`
- `backend/src/routes/<module>.routes.js` and route registration in the server/app entry point
- relevant auth, institute-resolution, permission, upload, and validation middleware under `backend/src/middleware/`
- `frontend/src/services/<module>Service.js`
- the existing module page/components and their normal CSS under `frontend/src/`
- relevant focused tests or scripts already present (do not invent DB tests against production)

These are path patterns, not a claim that any particular module uses all of them. Exact paths can only be named after the module is identified. If the first module is Website Editor, specifically inspect its controller/model/route set and frontend editor plus nested-array persistence; the current ownership investigation is an unresolved blocker for nested institute-owned writes.

## Safe development boundaries

### May proceed now

- Review/document Phase 5 scope, user flows, API contracts, and dependency map.
- Read-only tracing of existing code and static checks that do not connect to a database or change files other than the audit report.
- Once scope is approved, independent source work only when it does not rely on unresolved platform DB selection, schema/index/data changes, nested ownership, or a live two-institute regression claim. Changes must preserve existing user edits.

### Must wait for the relevant gate

- `ems_platform` reads/writes or platform workflows: platform URI correction plus independent database-name/content verification.
- Any migration, schema/index adjustment, database repair, or rollback-dependent release: verified tenant and platform backups, capacity decision, index decision, and explicit safety plan. No migration/index cleanup is authorized in this audit.
- Tenant isolation claims or cross-institute data behavior: disposable non-production shared test database with two active/ready institutes and isolated regression. One active production institute is insufficient evidence.
- Website Editor nested-array persistence: ownership scoping investigation and isolated cross-institute regression must resolve this ambiguity first.
- Any regression test that might use production data: prohibited.

## Acceptance criteria for Phase 5 planning and later module work

### Phase 5 plan acceptance (currently unmet)

1. A repository-backed Phase 5 scope document names the objective and modules.
2. It identifies the first module and dependency/order rationale, and labels deferred work.
3. For the first module, it names exact model/controller/route/middleware/service/page/style files after source tracing.
4. It specifies API behavior and response compatibility, authorization, authenticated institute scoping, validation, error/empty/loading behavior, and data ownership where relevant.
5. It lists focused non-production checks and explains which Phase 4F gates each dependency requires.
6. It explicitly excludes Exam Result workflows and Subject Question Bank changes.

### Any later-approved module acceptance

- Requirements are traceable to the approved Phase 5 module scope.
- Existing architecture and business behavior/response contracts are preserved unless the approved requirements explicitly change them.
- Every institute-owned query and mutation is scoped using authenticated institute identity; frontend-supplied `instituteId` is ignored as authority.
- Validation, authorization, error paths, and UI states are covered by focused checks.
- No blocked database operation or production-data regression is used.
- Focused checks pass, and any database-dependent regression runs only against a verified disposable environment.

No module-specific acceptance criteria can be truthfully supplied until its requirements are documented.

## Focused commands

No test or build command was run as part of this audit. Suggested local commands for a subsequently approved source-only module (run from the repository root or respective package directory as shown):

```powershell
# Syntax-check only the changed backend JavaScript files
node --check backend/src/controllers/<module>.controller.js
node --check backend/src/routes/<module>.routes.js
node --check backend/src/models/<module model>.js

# Existing frontend lint/build checks (frontend package scripts)
npm --prefix frontend run lint
npm --prefix frontend run build

# Existing backend lint check (backend package script)
npm --prefix backend run lint
```

Replace placeholders with actual audited paths. Do not run database scripts, seed scripts, migrations, index scripts, or production-connected integration tests for this audit. Select only checks relevant to the approved module; a whole-project lint/build is not a substitute for isolated data-safety regression.

## Missing documentation and next planning input

Add or provide the authoritative Phase 5 roadmap/requirements containing module names, first module, intended behaviors, sequencing/dependencies, and acceptance criteria. Then update this report with exact first-module file paths and a module-specific test plan before implementation begins.

## Audit actions

- Read repository Markdown, Phase 4F reports/plans, package scripts, and source file inventory.
- Read Git status and HEAD with a per-command safe-directory override; no Git configuration was changed.
- No source, schema, environment file, database record, index, or Git history was modified.
- No tests or DB-connected scripts were run.
