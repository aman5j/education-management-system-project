
import { Navigate, useLocation, useNavigate } from "react-router-dom";

import { useAuth } from "../../context/AuthContext";

const ProtectedRoute = ({ children }) => {
  const {
    isAuthenticated,
    loading,
    authStatus,
    authError,
    refreshSession,
  } = useAuth();

  const location = useLocation();
  const navigate = useNavigate();

  if (loading || authStatus === "checking") {
    return (
      <div
        className="route-loading"
        role="status"
        aria-live="polite"
      >
        <div className="route-loading-spinner" />
        <p>Restoring your session...</p>
      </div>
    );
  }

  const recoverableStatuses = [
    "unknown-institute",
    "institute-unavailable",
    "network-timeout",
    "network-or-cors-error",
    "service-unavailable",
    "unexpected-error",
  ];

  if (recoverableStatuses.includes(authStatus)) {
    const titleByStatus = {
      "unknown-institute": "Institute domain not identified",
      "institute-unavailable": "Institute unavailable",
      "network-timeout": "Session check timed out",
      "network-or-cors-error": "Could not reach the session service",
      "service-unavailable": "Session service temporarily unavailable",
      "unexpected-error": "Unable to verify your session",
    };

    return (
      <main
        style={{
          minHeight: "100vh",
          display: "grid",
          placeItems: "center",
          padding: "24px",
          background: "#f4f7fb",
          fontFamily: "Inter, Arial, sans-serif",
        }}
      >
        <section
          style={{
            width: "100%",
            maxWidth: "460px",
            padding: "32px",
            borderRadius: "16px",
            background: "#fff",
            boxShadow: "0 12px 36px rgba(15,23,42,0.08)",
            textAlign: "center",
          }}
        >
          <h2 style={{ color: "#172554" }}>{titleByStatus[authStatus]}</h2>

          <p style={{ color: "#64748b", lineHeight: 1.6 }}>
            {authError ||
              "The authentication service is temporarily unavailable."}
          </p>

          <div style={{ display: "flex", justifyContent: "center", gap: "10px", flexWrap: "wrap" }}>
            <button
              type="button"
              onClick={refreshSession}
              style={{
                border: 0,
                borderRadius: "10px",
                padding: "12px 20px",
                background: "#172554",
                color: "#fff",
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              Retry
            </button>
            {(authStatus === "unknown-institute" || authStatus === "institute-unavailable") && (
              <button
                type="button"
                onClick={() => navigate("/login", { replace: true, state: { from: location.pathname } })}
                style={{
                  border: "1px solid #cbd5e1",
                  borderRadius: "10px",
                  padding: "12px 20px",
                  background: "#fff",
                  color: "#172554",
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                Choose institute / sign in
              </button>
            )}
          </div>
        </section>
      </main>
    );
  }

  if (!isAuthenticated) {
    return (
      <Navigate
        to="/login"
        replace
        state={{
          from: location.pathname,
        }}
      />
    );
  }

  return children;
};

export default ProtectedRoute;
