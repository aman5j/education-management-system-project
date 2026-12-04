# Phase 4F two-institute regression plan

## Architecture correction

EMS uses Option A: institute-owned records share the tenant database and are separated by authenticated `instituteId`. `Institute.databaseName` remains for legacy compatibility; it must not select a tenant database. The previous readiness script incorrectly used `dbName: institute.databaseName`. It now connects to `MONGO_URI` once per read-only check and scopes user/admin/role counts by that institute's `_id`. It performs no writes.

## Minimum safe test setup

1. A dedicated, disposable shared test tenant database selected through `PHASE4F_TEST_MONGO_URI`, distinct from both production `MONGO_URI` and `PLATFORM_MONGO_URI`, on a non-production cluster/account. Confirm the effective database name and that it is disposable before writes.
2. Two institute records with `status: active` and `provisioningStatus: ready` in an isolated platform test database; two distinct valid ObjectId institute IDs.
3. In the shared test tenant database, each institute must have an active `role: admin` user with matching `instituteId`, and at least one institute-owned role with matching `instituteId`. Each role reference must resolve and belong to the same institute (or be an explicitly supported global system role).
4. Seed separate test fixtures for both institutes using application-supported setup/API paths. Confirm same human/business keys can coexist where intended (for example same roll number, receipt number, role name, and settings key), and verify each authenticated institute can read/update only its own fixtures. Include negative cross-institute read/update attempts.
5. Capture before/after counts and remove only fixtures by their unique test marker after evidence is retained. No production setup, account, or data is used.

The current audit reads active/ready institutes from `PLATFORM_MONGO_URI` and verifies matching users and roles in the shared database selected by `MONGO_URI`. `PHASE4F_TEST_MONGO_URI` is only a safety gate here; it is not a test runner. Regression remains blocked until a disposable test environment is separately provisioned and explicitly verified. Never use institute.databaseName as a database selector.

Required environment variable names: `MONGO_URI`, `PLATFORM_MONGO_URI`, `PHASE4F_TEST_MONGO_URI`. Do not print their values. Expected readiness output must identify the platform database as `ems_platform`, the shared tenant database name consistently for both institute rows, both active admin counts >= 1, scoped roles >= 1, and an isolated test URI status. Any mismatch, zero admin, no role, or production URI equality is BLOCKED.
