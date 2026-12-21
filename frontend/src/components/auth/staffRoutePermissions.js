import {
  LECTURES_ROUTE_PERMISSIONS,
  LIVE_CLASSES_ROUTE_PERMISSIONS,
  hasAnyPermission,
  hasPermission,
} from "../../utils/permissions.js";

export const STAFF_ROUTE_PERMISSIONS = [
  [/^\/staff\/dashboard\/?$/, "dashboard.view"],

  [/^\/staff\/students\/?$/, "students.view"],
  [/^\/staff\/students\/add\/?$/, "students.create"],
  [/^\/staff\/students\/[^/]+\/edit\/?$/, "students.update"],
  [/^\/staff\/students\/[^/]+\/payments\/?$/, "payments.view"],

  [/^\/staff\/admissions\/?$/, "admissions.view"],
  [/^\/staff\/admissions\/add\/?$/, "admissions.create"],
  [/^\/staff\/admissions\/[^/]+\/edit\/?$/, "admissions.update"],
  [/^\/staff\/admissions\/[^/]+\/?$/, "admissions.view"],

  [/^\/staff\/courses\/?$/, "courses.view"],
  [/^\/staff\/courses\/add\/?$/, "courses.create"],
  [/^\/staff\/courses\/[^/]+\/edit\/?$/, "courses.update"],
  [/^\/staff\/courses\/[^/]+\/?$/, "courses.view"],

  [/^\/staff\/categories\/?$/, "courses.view"],
  [/^\/staff\/categories\/add\/?$/, "courses.create"],
  [/^\/staff\/categories\/[^/]+\/edit\/?$/, "courses.update"],
  [/^\/staff\/categories\/[^/]+\/?$/, "courses.view"],

  [/^\/staff\/subjects\/?$/, "subjects.view"],
  [/^\/staff\/subjects\/add\/?$/, "subjects.create"],
  [/^\/staff\/subjects\/edit\/[^/]+\/?$/, "subjects.update"],
  [/^\/staff\/subjects\/view\/[^/]+\/?$/, "subjects.view"],
  [/^\/staff\/subjects\/[^/]+\/question-bank\/?$/, "question_bank.view"],

  [/^\/staff\/batches\/?$/, "batches.view"],
  [/^\/staff\/batches\/add\/?$/, "batches.create"],
  [/^\/staff\/batches\/[^/]+\/edit\/?$/, "batches.update"],
  [/^\/staff\/batches\/[^/]+\/?$/, "batches.view"],

  [/^\/staff\/attendance\/?$/, "attendance.view"],
  [/^\/staff\/live-classes\/?$/, LIVE_CLASSES_ROUTE_PERMISSIONS],
  [/^\/staff\/lectures\/?$/, LECTURES_ROUTE_PERMISSIONS],
  [/^\/staff\/lectures\/add\/?$/, ["lectures.create", "lectures.manage"]],
  [
    /^\/staff\/lectures\/[^/]+\/edit\/?$/,
    ["lectures.update", "lectures.manage", "lectures.manage_own"],
  ],
  [/^\/staff\/lectures\/[^/]+\/?$/, LECTURES_ROUTE_PERMISSIONS],

  [/^\/staff\/payments\/?$/, "payments.view"],
  [/^\/staff\/payments\/add\/?$/, "payments.manage"],
  [/^\/staff\/payments\/[^/]+\/edit\/?$/, "payments.manage"],
  [/^\/staff\/payments\/[^/]+\/?$/, "payments.view"],

  [/^\/staff\/expenses\/?$/, "expenses.view"],
  [/^\/staff\/expenses\/add\/?$/, "expenses.manage"],
  [/^\/staff\/expenses\/[^/]+\/edit\/?$/, "expenses.manage"],

  [/^\/staff\/exams\/schedule\/?$/, "exams.view"],
  [/^\/staff\/hall-tickets\/?$/, "exams.view"],
  [/^\/staff\/exams\/results\/?$/, "results.view"],

  [/^\/staff\/reports\/?$/, "reports.view"],
  [/^\/staff\/reports\/payments\/?$/, "reports.view"],
  [/^\/staff\/reports\/students\/?$/, "reports.view"],
  [/^\/staff\/reports\/admissions\/?$/, "reports.view"],
  [/^\/staff\/reports\/courses\/?$/, "reports.view"],
  [/^\/staff\/reports\/batches\/?$/, "reports.view"],
  [/^\/staff\/reports\/fees\/?$/, "reports.view"],
  [/^\/staff\/reports\/expenses\/?$/, "reports.view"],
  [/^\/staff\/reports\/attendance\/?$/, "attendance.view"],
  [/^\/staff\/reports\/pending-fees\/?$/, "reports.view"],

  [/^\/staff\/certificates\/?$/, "certificates.view"],
  [/^\/staff\/communication\/?$/, "settings.manage"],

  [/^\/staff\/website-editor\/?$/, "website.view"],
  [/^\/staff\/pages\/?$/, "website.view"],
  [/^\/staff\/media\/?$/, "website.view"],
  [/^\/staff\/seo\/?$/, "website.view"],

  // Every authenticated staff member can access their own profile.
  [/^\/staff\/profile\/?$/, null],
  [/^\/staff\/notifications\/?$/, "dashboard.view"],
];

/**
 * Evaluate whether an authenticated user may access a `/staff/*` pathname.
 */
export const evaluateStaffRouteAccess = (user, pathname = "") => {
  if (!pathname.startsWith("/staff")) {
    return { allowed: true, reason: null };
  }

  if (!user || user.role !== "staff") {
    return { allowed: false, reason: "staff_role_required" };
  }

  const assignedRole = user.assignedRole;
  if (!assignedRole || assignedRole.isActive !== true) {
    return { allowed: false, reason: "role_missing_or_inactive" };
  }

  const routeRule = STAFF_ROUTE_PERMISSIONS.find(([pattern]) =>
    pattern.test(pathname)
  );

  // Fail closed: a Staff route without an explicit rule is denied.
  if (!routeRule) {
    return { allowed: false, reason: "route_not_configured" };
  }

  const [, requiredPermission] = routeRule;

  if (Array.isArray(requiredPermission)) {
    if (!hasAnyPermission(user, requiredPermission)) {
      return { allowed: false, reason: "missing_permission" };
    }
  } else if (requiredPermission && !hasPermission(user, requiredPermission)) {
    return { allowed: false, reason: "missing_permission" };
  }

  return { allowed: true, reason: null };
};
