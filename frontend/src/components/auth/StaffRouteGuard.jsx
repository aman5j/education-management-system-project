import { Navigate, useLocation } from "react-router-dom";
import { useAuth } from "../../context/AuthContext";
import { evaluateStaffRouteAccess } from "./staffRoutePermissions";

const StaffRouteGuard = ({ children }) => {
  const { user, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="route-loading">
        <p>Checking permissions...</p>
      </div>
    );
  }

  const access = evaluateStaffRouteAccess(user, location.pathname);

  if (!access.allowed) {
    return <Navigate to="/unauthorized" replace />;
  }

  return children;
};

export default StaffRouteGuard;
