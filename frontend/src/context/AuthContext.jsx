import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { clearStoredTokens, setStoredTokens } from "../api/client.js";
import { createApi } from "../api/endpoints.js";
import { resetDemoState } from "../api/demoData.js";

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [isDemo, setIsDemo] = useState(false);
  const [loading, setLoading] = useState(true);
  const [toasts, setToasts] = useState([]);

  const api = useMemo(() => createApi(isDemo), [isDemo]);

  const notify = useCallback((message, type = "info") => {
    const id = `${Date.now()}-${Math.random()}`;
    setToasts((prev) => [...prev, { id, message, type }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3600);
  }, []);

  const dismissToast = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  useEffect(() => {
    let active = true;
    const liveApi = createApi(false);

    liveApi
      .getCurrentUser()
      .then((res) => {
        if (active && res?.data) {
          setUser(res.data);
        }
      })
      .catch(() => {
        if (active) setUser(null);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const login = async (credentials) => {
    const liveApi = createApi(false);
    const res = await liveApi.login(credentials);
    setStoredTokens({
      accessToken: res.data?.accessToken,
      refreshToken: res.data?.refreshToken,
    });
    setIsDemo(false);
    setUser(res.data?.user || null);
    notify("Signed in to Project Camp", "success");
    return res;
  };

  const register = async (payload) => {
    const liveApi = createApi(false);
    const res = await liveApi.register(payload);
    notify(
      "Account created. Check your inbox to verify your email.",
      "success"
    );
    return res;
  };

  const clearLocalSession = useCallback(
    (message = "", type = "info") => {
      if (!isDemo) {
        clearStoredTokens();
      } else {
        resetDemoState();
      }
      setIsDemo(false);
      setUser(null);
      if (message) {
        notify(message, type);
      }
    },
    [isDemo, notify]
  );

  const logout = async () => {
    if (!isDemo) {
      try {
        await api.logout();
      } catch {
        // Clear local session even if server cookie already expired
      }
      clearStoredTokens();
    } else {
      resetDemoState();
    }
    setIsDemo(false);
    setUser(null);
    notify("Signed out");
  };

  const enterDemoMode = async () => {
    resetDemoState();
    setIsDemo(true);
    const demoRes = await createApi(true).getCurrentUser();
    setUser(demoRes.data);
    notify("Entered Demo Workspace — switch roles in the top bar", "success");
  };

  const value = {
    user,
    setUser,
    isDemo,
    loading,
    api,
    login,
    register,
    logout,
    clearLocalSession,
    enterDemoMode,
    toasts,
    notify,
    dismissToast,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
