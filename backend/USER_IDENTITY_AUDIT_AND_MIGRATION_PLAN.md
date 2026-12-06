# Institute User Identity Audit and Migration Plan

## Architecture finding

EMS stores institute users in the single Mongoose `User` model and the shared `users` collection. Institute ownership is stored on each user as `instituteId`; institute documents are in the shared `institutes` collection. `Institute.databaseName` is retained metadata, not a per-institute MongoDB connection selector. The schema declares `User.email` as trimmed, lowercased, and unique, so this is a global identity index on the shared collection rather than one index per tenant collection.

The sign-in path now uses that account record as the identity mapping:

1. Normalize the submitted email.
2. Find at most one account in the global User collection.
3. Verify the existing password hash.
4. Resolve the account's stored `instituteId` against the Institute registry.
5. Check selected role, account status, and institute active/provisioning status.
6. Issue existing institute-bound tokens and set the refresh and selector cookies.

Browser-supplied institute IDs, domains, and arbitrary headers do not choose the login tenant. Platform Super Admin remains on its separate routes and model.

## Account lifecycle audit

- **Institute Admin creation:** `platformInstituteAdmin.controller.js` checks the shared User collection and creates an account with the trusted Platform Institute `_id`.
- **Staff creation:** `staff.controller.js` normalizes email, checks the shared User collection, and creates with the authenticated `req.institute.instituteId`.
- **Student login creation:** `studentPortal.controller.js` checks existing account/link, then creates with the authenticated institute ID and student record.
- **Profile email change:** `auth.controller.js` normalizes and validates email, checks for an existing global User, and saves through the same globally unique model/index.
- **Deletion and bulk User creation:** no active User deletion, `insertMany`, or User bulk-import path was found. Student import creates Student records, not User accounts. Account status changes do not remove or reassign identity.
- **New mapping synchronization:** no separate mapping collection exists or is needed. These account operations persist the identity and ownership together in the User document.

## Read-only audit

`scripts/auditInstituteUserIdentity.js` reports account counts, missing emails, missing or unmatched `instituteId`, normalized duplicate emails, and actual User collection index definitions. It accepts only an explicitly supplied local MongoDB database named `ems_identity_audit_*`; it never falls back to `MONGO_URI`, and it performs only reads. No production connection or migration was run for this change.

For existing production users, first run this audit against an explicitly supplied, approved isolated snapshot. Resolve duplicate normalized emails and missing/invalid ownership using independent account and institute records. Do not infer or assign ownership from email, institute domain, or any other assumption. If the global unique email index is absent, first resolve all conflicts and prepare a separately reviewed index deployment plan; do not create the index automatically from this audit.

Legacy users with valid `instituteId` remain eligible for email-only login without a new mapping backfill. Users missing ownership or pointing to a nonexistent Institute fail closed and require an administrator to establish ownership before login.
