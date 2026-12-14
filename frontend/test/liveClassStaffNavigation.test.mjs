import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { test } from "node:test";

import {
  canAccessPermissionSpec,
  hasAnyPermission,
  hasPermission,
} from "../src/utils/permissions.js";

const LIVE_CLASSES_ROUTE_PERMS = ["live_classes.view", "live_classes.manage"];

test("frontend permission helpers enforce Staff vs Admin access for Live Classes", () => {
  const adminUser = { role: "admin" };
  const staffViewUser = {
    role: "staff",
    assignedRole: { permissions: ["live_classes.view"] },
  };
  const staffCreateUser = {
    role: "staff",
    assignedRole: { permissions: ["live_classes.view", "live_classes.create"] },
  };
  const staffManageUser = {
    role: "staff",
    assignedRole: { permissions: ["live_classes.manage"] },
  };
  const staffNotesOnly = {
    role: "staff",
    assignedRole: { permissions: ["notes.view"] },
  };
  const staffNoPermissions = {
    role: "staff",
    assignedRole: { permissions: [] },
  };

  assert.equal(hasAnyPermission(adminUser, LIVE_CLASSES_ROUTE_PERMS), true);
  assert.equal(hasAnyPermission(staffViewUser, LIVE_CLASSES_ROUTE_PERMS), true);
  assert.equal(hasPermission(staffViewUser, "live_classes.create"), false);
  assert.equal(hasPermission(staffViewUser, "live_classes.manage"), false);

  assert.equal(hasAnyPermission(staffCreateUser, LIVE_CLASSES_ROUTE_PERMS), true);
  assert.equal(hasPermission(staffCreateUser, "live_classes.create"), true);
  assert.equal(hasPermission(staffCreateUser, "live_classes.manage"), false);

  assert.equal(hasAnyPermission(staffManageUser, LIVE_CLASSES_ROUTE_PERMS), true);
  assert.equal(hasPermission(staffManageUser, "live_classes.manage"), true);

  assert.equal(hasAnyPermission(staffNotesOnly, LIVE_CLASSES_ROUTE_PERMS), false);
  assert.equal(hasAnyPermission(staffNoPermissions, LIVE_CLASSES_ROUTE_PERMS), false);

  assert.equal(
    canAccessPermissionSpec(["live_classes.view"], LIVE_CLASSES_ROUTE_PERMS),
    true
  );
  assert.equal(
    canAccessPermissionSpec(["live_classes.manage"], LIVE_CLASSES_ROUTE_PERMS),
    true
  );
  assert.equal(
    canAccessPermissionSpec(["notes.view"], LIVE_CLASSES_ROUTE_PERMS),
    false
  );
  assert.equal(
    canAccessPermissionSpec(["*"], LIVE_CLASSES_ROUTE_PERMS),
    true
  );
});

test("Sidebar and App.jsx expose Staff Live Classes cleanly without exposing adminOnly routes", async () => {
  const sidebarSource = await fs.readFile(
    path.resolve(process.cwd(), "src/layout/Sidebar.jsx"),
    "utf8"
  );
  const appSource = await fs.readFile(
    path.resolve(process.cwd(), "src/App.jsx"),
    "utf8"
  );

  // Live Classes sidebar item is no longer adminOnly and maps to live_classes view/manage
  assert.ok(
    sidebarSource.includes(
      '{ label: "Live Classes", path: "/admin/live-classes", icon: FiVideo }'
    )
  );
  assert.ok(
    sidebarSource.includes(
      '"/admin/live-classes": ["live_classes.view", "live_classes.manage"]'
    )
  );
  // Admin-only items remain protected from staff
  assert.ok(
    sidebarSource.includes(
      '{ label: "Alert Notice", path: "/admin/alert-notices", icon: FiBell, adminOnly: true }'
    )
  );

  // Both Admin and Staff routes in App.jsx guard Live Classes with PermissionRoute
  const matches = appSource.match(
    /<PermissionRoute\s+anyPermissions=\{\["live_classes\.view",\s*"live_classes\.manage"\]\}>/g
  );
  assert.equal(matches?.length, 2);
});
