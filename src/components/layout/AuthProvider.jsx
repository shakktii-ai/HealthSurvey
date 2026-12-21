"use client";

import { createContext, useContext, useState, useEffect, useCallback } from "react";

const AuthContext = createContext({
  currentUser: null,
  isLoadingAuth: true,
  setCurrentUser: () => {},
  refreshAuth: async () => null,
});

export function AuthProvider({ children }) {
  const [currentUser, setCurrentUser] = useState(null);
  const [isLoadingAuth, setIsLoadingAuth] = useState(true);

  const refreshAuth = useCallback(async () => {
    try {
      const res = await fetch("/api/auth/me", { cache: "no-store" });
      const data = res.ok ? await res.json() : { authenticated: false };
      if (data.authenticated && data.user) {
        setCurrentUser(data.user);
        return data.user;
      }
      setCurrentUser(null);
      return null;
    } catch {
      return null;
    } finally {
      setIsLoadingAuth(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    fetch("/api/auth/me", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : { authenticated: false }))
      .then((data) => {
        if (!active) return;
        if (data.authenticated && data.user) {
          setCurrentUser(data.user);
        } else {
          setCurrentUser(null);
        }
      })
      .catch(() => {
        if (active) setCurrentUser(null);
      })
      .finally(() => {
        if (active) setIsLoadingAuth(false);
      });

    const handleAuthChanged = (event) => {
      if (event?.detail && "user" in event.detail) {
        setCurrentUser(event.detail.user || null);
        setIsLoadingAuth(false);
      } else {
        refreshAuth();
      }
    };

    window.addEventListener("auth-changed", handleAuthChanged);
    return () => {
      active = false;
      window.removeEventListener("auth-changed", handleAuthChanged);
    };
  }, [refreshAuth]);

  return (
    <AuthContext.Provider value={{ currentUser, isLoadingAuth, setCurrentUser, refreshAuth }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
