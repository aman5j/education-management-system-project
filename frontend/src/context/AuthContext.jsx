
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";

import api, {
  clearAccessToken,
  refreshInstituteSession,
  setAccessToken,
  broadcastInstituteLogout,
} from "../services/api";

import notification from "../utils/notification";

const AuthContext = createContext(null);

const getHttpStatus = (error) =>
  error?.response?.status;

const classifyRefreshFailure = (error) => {
  const status = getHttpStatus(error);
  const code = error?.response?.data?.code;

  if (
    code === "INSTITUTE_DOMAIN_REQUIRED" ||
    code === "INSTITUTE_NOT_FOUND" ||
    code === "INVALID_INSTITUTE_DOMAIN"
  ) {
    return "unknown-institute";
  }

  if (code === "INSTITUTE_NOT_AVAILABLE") {
    return "institute-unavailable";
  }

  if (status === 401 || status === 403) return "unauthenticated";
  if (error?.code === "ECONNABORTED" || error?.code === "ETIMEDOUT") {
    return "network-timeout";
  }
  if (!error?.response) return "network-or-cors-error";
  if (status >= 500) return "service-unavailable";
  return "unexpected-error";
};

const isInstituteProtectedPath = () => {
  const path = window.location.pathname;

  return (
    path === "/" ||
    ["/admin", "/staff", "/student"].some(
      (prefix) =>
        path === prefix ||
        path.startsWith(`${prefix}/`)
    )
  );
};

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [authStatus, setAuthStatus] =
    useState("checking");
  const [authError, setAuthError] = useState("");

  const refreshSession = useCallback(async () => {
    setAuthError("");
    setAuthStatus("checking");

    try {
      const {
        accessToken,
        user: refreshedUser,
      } = await refreshInstituteSession();

      setAccessToken(accessToken);
      setUser(refreshedUser);
      setAuthStatus("authenticated");

      return refreshedUser;
    } catch (error) {
      const failure = classifyRefreshFailure(error);

      if (failure === "unauthenticated") {
        clearAccessToken();
        setUser(null);
        setAuthStatus("unauthenticated");

        setAuthError(
          error.response?.data?.message ||
            "Your session is no longer valid. Please sign in."
        );

        return null;
      }

      if (failure === "institute-unavailable") {
        clearAccessToken();
        setUser(null);
      }

      setAuthStatus(failure);
      const messages = {
        "unknown-institute": error.response?.data?.message ||
          "Select your registered institute domain to continue.",
        "institute-unavailable": error.response?.data?.message ||
          "This institute is inactive or still being provisioned.",
        "network-timeout": "The session request timed out. Check your connection and retry.",
        "network-or-cors-error": "The session service could not be reached. Check your network and the API proxy/CORS configuration, then retry.",
        "service-unavailable": "The authentication service is temporarily unavailable. Retry in a moment.",
        "unexpected-error": error.response?.data?.message ||
          "An unexpected response prevented session verification.",
      };
      setAuthError(messages[failure]);

      return null;
    }
  }, []);

  const updateUser = useCallback((updatedUser) => {
    setUser((currentUser) => {
      if (!currentUser || !updatedUser) {
        return currentUser;
      }

      return {
        ...currentUser,
        ...updatedUser,
        assignedRole:
          updatedUser.assignedRole?.isActive !== undefined
            ? updatedUser.assignedRole
            : currentUser.assignedRole,
      };
    });
  }, []);

  // Restore institute session on protected routes only.
  useEffect(() => {
    let mounted = true;

    const initializeAuthentication = async () => {
      if (!isInstituteProtectedPath()) {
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

    initializeAuthentication();

    return () => {
      mounted = false;
    };
  }, [refreshSession]);

  // Handle an expired refresh session.
  useEffect(() => {
    let handlingExpiration = false;

    const handleSessionExpired = async (event) => {
      if (handlingExpiration) {
        return;
      }

      handlingExpiration = true;

      await notification.alert({
        title: "Session Expired",
        text:
          event.detail?.message ||
          "Your login session has expired. Please sign in again.",
        icon: "warning",
        confirmText: "Login Again",
      });

      clearAccessToken();
      setUser(null);
      setAuthError("");
      setAuthStatus("unauthenticated");

      window.location.replace("/login");
    };

    window.addEventListener(
      "ems:session-expired",
      handleSessionExpired
    );

    return () => {
      window.removeEventListener(
        "ems:session-expired",
        handleSessionExpired
      );
    };
  }, []);

  // Handle logout from another browser tab.
  useEffect(() => {
    const handleOtherTabLogout = () => {
      clearAccessToken();
      setUser(null);
      setAuthError("");
      setAuthStatus("unauthenticated");

      window.location.replace("/login");
    };

    window.addEventListener(
      "ems:session-logout",
      handleOtherTabLogout
    );

    return () => {
      window.removeEventListener(
        "ems:session-logout",
        handleOtherTabLogout
      );
    };
  }, []);

  const login = useCallback(
    async (email, password, role, instituteDomain = "") => {
      setAuthError("");

      try {
        const response = await api.post(
          "/auth/login",
          {
            email,
            password,
            role,
              ...(instituteDomain
                ? { instituteDomain }
                : {}),
          }
        );

        const {
          accessToken,
          user: loggedInUser,
        } = response.data.data;

        if (!accessToken || !loggedInUser) {
          throw new Error("Invalid login response.");
        }

        setAccessToken(accessToken);
        setUser(loggedInUser);
        setAuthStatus("authenticated");

        return loggedInUser;
      } catch (error) {
        const message =
          error.response?.data?.message ||
          error.message ||
          "Unable to sign in.";

        setAuthError(message);

        throw new Error(message);
      }
    },
    []
  );

  const logout = useCallback(async () => {
    try {
      await api.post(
        "/auth/logout",
        {},
        {
          silent: true,
        }
      );
    } catch {
      // Clear the local session even if the server is offline.
    } finally {
      clearAccessToken();
      setUser(null);
      setAuthError("");
      setAuthStatus("unauthenticated");

      broadcastInstituteLogout();
    }
  }, []);

  const register = useCallback(async (payload) => {
    const response = await api.post(
      "/auth/register",
      payload
    );

    return response.data;
  }, []);

  const forgotPassword = useCallback(async (email) => {
    const response = await api.post(
      "/auth/forgot-password",
      { email }
    );

    return response.data;
  }, []);

  const resetPassword = useCallback(
    async (token, newPassword) => {
      const response = await api.post(
        "/auth/reset-password",
        {
          token,
          newPassword,
        }
      );

      return response.data;
    },
    []
  );

  const changePassword = useCallback(
    async (
      currentPassword,
      newPassword,
      options = {}
    ) => {
      const response = await api.put(
        "/auth/change-password",
        {
          currentPassword,
          newPassword,
        },
        {
          silent: Boolean(options.silent),
        }
      );

      clearAccessToken();
      setUser(null);
      setAuthStatus("unauthenticated");

      return response.data;
    },
    []
  );

  const value = useMemo(
    () => ({
      user,
      loading,
      authStatus,
      authError,
      isAuthenticated: Boolean(user),
      login,
      logout,
      register,
      forgotPassword,
      resetPassword,
      changePassword,
      refreshSession,
      updateUser,
    }),
    [
      user,
      loading,
      authStatus,
      authError,
      login,
      logout,
      register,
      forgotPassword,
      resetPassword,
      changePassword,
      refreshSession,
      updateUser,
    ]
  );

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);

  if (!context) {
    throw new Error(
      "useAuth must be used inside AuthProvider."
    );
  }

  return context;
};

export default AuthContext;
