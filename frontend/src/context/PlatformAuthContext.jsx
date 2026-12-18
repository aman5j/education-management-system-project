
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";

import { platformAuthService } from "../services/platformAuthService";

import {
  clearPlatformAccessToken,
  broadcastPlatformLogout,
} from "../services/platformApi";
import { classifyHost } from "../utils/tenantHost";

const PlatformAuthContext = createContext(null);

const shouldRestorePlatformSession = () => {
  const host = classifyHost();
  if (
    host.isTenantHost ||
    (host.isSharedOrLocal && !host.config.allowLegacyPlatformRoutes)
  ) {
    return false;
  }

  const path = window.location.pathname;

  // Do not refresh the Platform session on its login page.
  if (path === "/platform/login") {
    return false;
  }

  return (
    path === "/platform" ||
    path.startsWith("/platform/")
  );
};

export const PlatformAuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  const [authStatus, setAuthStatus] =
    useState("checking");

  const [authError, setAuthError] = useState("");

  const login = useCallback(async (credentials) => {
    const loggedInUser =
      await platformAuthService.login(credentials);

    if (loggedInUser?.role !== "super_admin") {
      clearPlatformAccessToken();

      throw new Error(
        "This account is not a Platform Super Admin."
      );
    }

    setUser(loggedInUser);
    setAuthStatus("authenticated");
    setAuthError("");

    return loggedInUser;
  }, []);

  const logout = useCallback(async () => {
    try {
      await platformAuthService.logout();
    } finally {
      clearPlatformAccessToken();

      setUser(null);
      setAuthStatus("unauthenticated");
      setAuthError("");

      broadcastPlatformLogout();
    }
  }, []);

  const refreshSession = useCallback(async () => {
    setAuthStatus("checking");
    setAuthError("");

    try {
      const currentUser =
        await platformAuthService.refresh();

      if (currentUser?.role !== "super_admin") {
        clearPlatformAccessToken();

        setUser(null);
        setAuthStatus("unauthenticated");

        return null;
      }

      setUser(currentUser);
      setAuthStatus("authenticated");

      return currentUser;
    } catch (error) {
      const status = error?.response?.status;

      if (status === 401 || status === 403) {
        clearPlatformAccessToken();

        setUser(null);
        setAuthStatus("unauthenticated");

        setAuthError(
          error.response?.data?.message ||
            "Your Platform session is no longer valid. Please sign in."
        );

        return null;
      }

      // Preserve the route during temporary network/server errors.
      setAuthStatus("unavailable");

      setAuthError(
        "We could not verify your Platform session because the service is temporarily unavailable. Check your connection and retry."
      );

      return null;
    }
  }, []);

  // Restore Platform authentication only inside Platform routes.
  useEffect(() => {
    let mounted = true;

    const initialize = async () => {
      if (!shouldRestorePlatformSession()) {
        if (mounted) {
          setAuthStatus("unauthenticated");
          setLoading(false);
        }

        return;
      }

      await refreshSession();

      if (mounted) {
        setLoading(false);
      }
    };

    initialize();

    return () => {
      mounted = false;
    };
  }, [refreshSession]);

  // Handle logout from another Platform browser tab.
  useEffect(() => {
    const handleOtherTabLogout = () => {
      clearPlatformAccessToken();

      setUser(null);
      setAuthStatus("unauthenticated");
      setAuthError("");

      window.location.replace("/platform/login");
    };

    window.addEventListener(
      "ems:platform-session-logout",
      handleOtherTabLogout
    );

    return () => {
      window.removeEventListener(
        "ems:platform-session-logout",
        handleOtherTabLogout
      );
    };
  }, []);

  // Handle an expired Platform refresh session.
  useEffect(() => {
    const handleExpired = (event) => {
      clearPlatformAccessToken();

      setUser(null);
      setAuthStatus("unauthenticated");

      setAuthError(
        event.detail?.message ||
          "Your Platform session has expired. Please sign in again."
      );
    };

    window.addEventListener(
      "ems:platform-session-expired",
      handleExpired
    );

    return () => {
      window.removeEventListener(
        "ems:platform-session-expired",
        handleExpired
      );
    };
  }, []);

  const value = useMemo(
    () => ({
      user,
      loading,
      authStatus,
      authError,
      isAuthenticated: Boolean(user),
      login,
      logout,
      refreshSession,
    }),
    [
      user,
      loading,
      authStatus,
      authError,
      login,
      logout,
      refreshSession,
    ]
  );

  return (
    <PlatformAuthContext.Provider value={value}>
      {children}
    </PlatformAuthContext.Provider>
  );
};

export const usePlatformAuth = () => {
  const context = useContext(PlatformAuthContext);

  if (!context) {
    throw new Error(
      "usePlatformAuth must be used inside PlatformAuthProvider."
    );
  }

  return context;
};

export default PlatformAuthContext;
