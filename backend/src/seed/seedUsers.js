
/**
 * EMS — Legacy User Seed (Retired)
 *
 * Phase 4F.4 — Step 2
 *
 * The previous seed implementation:
 * - Globally upserted Role documents by name.
 * - Created users without institute ownership.
 * - Updated existing user accounts.
 *
 * The current EMS architecture requires institute-scoped
 * user accounts and staff permission roles.
 *
 * This legacy seed is intentionally disabled.
 *
 * No database connection is made.
 * No user or role records are modified.
 */

console.error("====================================================");
console.error("EMS LEGACY USER SEED — DISABLED");
console.error("====================================================");

console.error("");
console.error("The legacy seedUsers.js script is no longer supported.");
console.error("");
console.error("Reason:");
console.error("- Role records are institute-owned.");
console.error("- User accounts require institute ownership.");
console.error("- Existing accounts must not be overwritten by demo seeds.");
console.error("");
console.error("Current supported architecture:");
console.error("- Admin access uses User.role.");
console.error("- Staff permissions use User.assignedRole.");
console.error("- Staff roles are managed through the institute-scoped API.");
console.error("- Student accounts are managed through the student account workflow.");
console.error("");
console.error("No MongoDB connection was established.");
console.error("No database documents were modified.");
console.error("");
console.error("Use the appropriate institute-scoped account creation workflow.");
console.error("====================================================");

process.exitCode = 1;
