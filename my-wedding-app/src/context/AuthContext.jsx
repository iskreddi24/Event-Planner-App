import React, { createContext, useContext, useState, useEffect, useCallback } from "react";
import axiosClient, { setAccessToken } from "../utils/axiosClient";
import { connectAuthenticatedSocket, disconnectSocket } from "../utils/socket";

const AuthContext = createContext(null);

// eslint-disable-next-line react-refresh/only-export-components
export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
};

export const AuthProvider = ({ children }) => {
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [user, setUser] = useState(null);
  const [token, setToken] = useState(null);
  const [loading, setLoading] = useState(true);
  const [bootstrapStatus, setBootstrapStatus] = useState({ superAdminConfigured: true, requiresClaim: false });

  // Clean up any legacy localStorage token left from pre-upgrade versions
  useEffect(() => {
    try {
      localStorage.removeItem("token");
      localStorage.removeItem("user");
    } catch {
      // ignore
    }
  }, []);

  const applySession = useCallback((userData, accessToken) => {
    const normalizedUser = {
      ...userData,
      id: userData.id || userData._id,
      _id: userData._id || userData.id,
    };
    setAccessToken(accessToken);
    setToken(accessToken);
    setUser(normalizedUser);
    setIsAuthenticated(true);
    connectAuthenticatedSocket(accessToken);
  }, []);

  // Restore session securely via HttpOnly refresh cookie + check first-run Super Admin bootstrap status
  useEffect(() => {
    let active = true;
    const init = async () => {
      try {
        const bootRes = await axiosClient.get("/auth/bootstrap-status");
        if (active && bootRes.data) {
          setBootstrapStatus({
            superAdminConfigured: Boolean(bootRes.data.superAdminConfigured),
            requiresClaim: Boolean(bootRes.data.requiresClaim),
          });
        }
      } catch {
        // ignore
      }

      try {
        const res = await axiosClient.post("/auth/refresh");
        if (active && res.data?.token && res.data?.user) {
          applySession(res.data.user, res.data.token);
        }
      } catch {
        if (active) {
          connectAuthenticatedSocket(null);
        }
      } finally {
        if (active) setLoading(false);
      }
    };
    init();
    return () => {
      active = false;
    };
  }, [applySession]);

  const login = useCallback(
    (userData, accessToken) => {
      applySession(userData, accessToken);
    },
    [applySession]
  );

  const logout = useCallback(async () => {
    try {
      await axiosClient.post("/auth/logout");
    } catch {
      // ignore network error on logout
    }
    setAccessToken(null);
    setToken(null);
    setUser(null);
    setIsAuthenticated(false);
    disconnectSocket();
  }, []);

  const refreshProfile = useCallback(async () => {
    if (!token) return;
    try {
      const res = await axiosClient.get("/auth/me");
      if (res.data?.user) setUser(res.data.user);
    } catch {
      // ignore
    }
  }, [token]);

  const refreshBootstrapStatus = useCallback(async () => {
    try {
      const bootRes = await axiosClient.get("/auth/bootstrap-status");
      if (bootRes.data) {
        setBootstrapStatus({
          superAdminConfigured: Boolean(bootRes.data.superAdminConfigured),
          requiresClaim: Boolean(bootRes.data.requiresClaim),
        });
      }
    } catch {
      // ignore
    }
  }, []);

  const role = user?.role || "";
  const isSuperAdmin = role === "super_admin";
  const isAdmin = role === "super_admin" || role === "admin";
  const isVendor = role === "vendor" || role === "hallOwner";
  const isEventManager = role === "event_manager";
  const isSupport = role === "support";

  const value = {
    isAuthenticated,
    user,
    token,
    loading,
    bootstrapStatus,
    isSuperAdmin,
    isAdmin,
    isVendor,
    isEventManager,
    isSupport,
    login,
    logout,
    refreshProfile,
    refreshBootstrapStatus,
  };

  if (loading) {
    return (
      <div className="ent-loading-screen">
        <div className="ent-spinner" />
        <p>Initializing JUEYM Events...</p>
      </div>
    );
  }

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};
