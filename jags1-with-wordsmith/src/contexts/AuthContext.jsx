import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { isSupabaseConfigured, supabase } from "../lib/supabase.js";

const AuthContext = createContext(null);

const PROFILE_FIELDS = "id,player_id,full_name,display_name,username,role,status,must_change_password,is_active";

export function AuthProvider({ children }) {
  const [session, setSession] = useState(null);
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);

  const loadProfile = useCallback(async (userId) => {
    if (!supabase || !userId) return null;
    const { data, error } = await supabase
      .from("profiles")
      .select(PROFILE_FIELDS)
      .eq("id", userId)
      .maybeSingle();
    if (error || !data) return null;
    return data;
  }, []);

  useEffect(() => {
    if (!supabase || !isSupabaseConfigured) {
      setLoading(false);
      return;
    }
    let active = true;
    let requestId = 0;
    const hydrate = async (nextSession) => {
      const currentRequest = ++requestId;
      setSession(nextSession || null);
      if (!nextSession?.user) {
        setProfile(null);
        setLoading(false);
        return;
      }
      setProfile(null);
      setLoading(true);
      const nextProfile = await loadProfile(nextSession.user.id);
      if (!active || currentRequest !== requestId) return;
      setProfile(nextProfile);
      setLoading(false);
    };

    const { data: listener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      // Supabase holds an internal auth lock during this callback. Defer profile
      // queries until the callback returns to avoid waiting on that same lock.
      setTimeout(() => { if (active) void hydrate(nextSession); }, 0);
    });

    void supabase.auth.getSession().then(({ data, error }) => {
      if (!active) return;
      if (error) {
        setSession(null);
        setProfile(null);
        setLoading(false);
        return;
      }
      void hydrate(data.session || null);
    }).catch(() => {
      if (!active) return;
      setSession(null);
      setProfile(null);
      setLoading(false);
    });

    return () => {
      active = false;
      listener?.subscription?.unsubscribe();
    };
  }, [loadProfile]);

  const refreshProfile = useCallback(async () => {
    if (!supabase) {
      setProfile(null);
      return null;
    }
    const { data } = await supabase.auth.getUser();
    if (!data.user) {
      setProfile(null);
      return null;
    }
    const nextProfile = await loadProfile(data.user.id);
    setProfile(nextProfile);
    return nextProfile;
  }, [loadProfile]);

  const signIn = useCallback(async ({ name, username, password }) => {
    if (!supabase || !isSupabaseConfigured) {
      throw new Error("Sign-in is not connected yet. Configure Supabase and try again.");
    }
    const { data, error } = await supabase.functions.invoke("login-player", {
      body: { name: name.trim(), username: username.trim(), password }
    });
    if (error) {
      const status = error?.context?.status;
      if (status === 404) {
        throw new Error("Sign-in service is not deployed yet. Ask the organiser to deploy the login-player Edge Function.");
      }
      if (status === 503) {
        throw new Error("Sign-in is temporarily unavailable. The organiser needs to check the login-player function configuration.");
      }
      if (status === 403) {
        throw new Error("This site is not allowed to use the sign-in service. Ask the organiser to add this site to the function's allowed origins.");
      }
      if (status === 401) {
        throw new Error("We couldn't verify those details. Check your name, username and password, then try again.");
      }
      throw new Error("Could not reach the sign-in service. Check your connection and try again.");
    }
    if (!data?.session?.access_token || !data?.session?.refresh_token) {
      throw new Error(data?.error || "We couldn't verify those details. Check your name, username and password, then try again.");
    }
    const { error: sessionError } = await supabase.auth.setSession(data.session);
    if (sessionError) throw sessionError;
    const nextProfile = data.profile || (await loadProfile(data.session.user?.id));
    if (nextProfile) setProfile(nextProfile);
    return nextProfile;
  }, [loadProfile]);

  const signOut = useCallback(async () => {
    if (supabase) await supabase.auth.signOut();
    setSession(null);
    setProfile(null);
  }, []);

  const changePassword = useCallback(async (newPassword) => {
    if (!supabase) throw new Error("Supabase is not configured.");
    const { data, error } = await supabase.functions.invoke("admin-players", {
      body: { action: "change_own_password", password: newPassword }
    });
    if (error || data?.error) throw new Error(data?.error || error?.message || "Could not update your password.");
    return refreshProfile();
  }, [refreshProfile]);

  const value = {
    session,
    user: session?.user || null,
    profile,
    loading,
    isAuthenticated: Boolean(session?.user && profile),
    isAdmin: profile?.role === "admin",
    isPlayer: profile?.role === "player",
    mustChangePassword: Boolean(profile?.must_change_password),
    signIn,
    signOut,
    changePassword,
    refreshProfile
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used within AuthProvider.");
  return context;
}
