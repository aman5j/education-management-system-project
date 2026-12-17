
import { Navigate } from "react-router-dom";
import { useAuth } from "../../context/AuthContext";
import { hasAnyPermission, hasPermission } from "../../utils/permissions";
import ProtectedRoute from "./ProtectedRoute";

const PermissionRoute = ({ permission, anyPermissions, children }) => {
  const { user } = useAuth();
  const hasInvalidStaffRole =
    user?.role === "staff" &&
    (!user?.assignedRole || user.assignedRole.isActive !== true);

  const isAllowed =
    !hasInvalidStaffRole &&
    (Array.isArray(anyPermissions) && anyPermissions.length > 0
      ? hasAnyPermission(user, anyPermissions)
      : hasPermission(user, permission));

  return (
    <ProtectedRoute>
      {isAllowed ? children : <Navigate to="/unauthorized" replace />}
    </ProtectedRoute>
  );
};

export default PermissionRoute;
