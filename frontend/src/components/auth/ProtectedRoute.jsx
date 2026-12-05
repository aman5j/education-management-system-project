
import { Navigate, useLocation } from "react-router-dom";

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

  if (authStatus === "unavailable") {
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
          <h2 style={{ color: "#172554" }}>
            Unable to verify your session
          </h2>

          <p style={{ color: "#64748b", lineHeight: 1.6 }}>
            {authError ||
              "The authentication service is temporarily unavailable."}
          </p>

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
          from: `${location.pathname}${location.search}${location.hash}`,
        }}
      />
    );
  }

  return children;
};

export default ProtectedRoute;
