
export const LIVE_CLASSES_ROUTE_PERMISSIONS = Object.freeze([
  "live_classes.view",
  "live_classes.create",
  "live_classes.conduct",
  "live_classes.join",
  "live_classes.manage",
  "live_classes.manage_own",
]);

export const LECTURES_ROUTE_PERMISSIONS = Object.freeze([
  "lectures.view",
  "lectures.create",
  "lectures.update",
  "lectures.delete",
  "lectures.publish",
  "lectures.archive",
  "lectures.manage",
  "lectures.manage_own",
]);

export const getUserPermissions = (user) => {
  if (user?.role === "staff" && user?.assignedRole?.isActive === false) {
    return [];
  }

  return Array.isArray(user?.assignedRole?.permissions)
    ? user.assignedRole.permissions
    : [];
};

export const hasPermission = (user, permission) => {
  if (user?.role === "admin") return true;

  const permissions = getUserPermissions(user);

  return (
    permissions.includes("*") ||
    permissions.includes(permission)
  );
};

export const hasAnyPermission = (user, permissions = []) =>
  permissions.some((permission) => hasPermission(user, permission));

export const canAccessPermissionSpec = (permissions = [], requiredPermission) => {
  if (!requiredPermission) return false;
  if (Array.isArray(requiredPermission)) {
    return requiredPermission.some(
      (permission) =>
        permissions.includes("*") || permissions.includes(permission)
    );
  }
  return (
    permissions.includes("*") || permissions.includes(requiredPermission)
  );
};
