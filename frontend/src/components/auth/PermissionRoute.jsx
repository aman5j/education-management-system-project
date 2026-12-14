
import { Navigate } from "react-router-dom";
import { useAuth } from "../../context/AuthContext";
import { hasAnyPermission, hasPermission } from "../../utils/permissions";
import ProtectedRoute from "./ProtectedRoute";

const PermissionRoute = ({ permission, anyPermissions, children }) => {
  const { user } = useAuth();
  const isAllowed =
    Array.isArray(anyPermissions) && anyPermissions.length > 0
      ? hasAnyPermission(user, anyPermissions)
      : hasPermission(user, permission);

  return (
    <ProtectedRoute>
      {isAllowed ? children : <Navigate to="/unauthorized" replace />}
    </ProtectedRoute>
  );
};

export default PermissionRoute;
