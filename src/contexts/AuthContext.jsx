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
    setProfile(data);
    return data;
  }, []);

  useEffect(() => {
    if (!supabase || !isSupabaseConfigured) {
      setLoading(false);
      return;
    }
    let active = true;
    (async () => {
      const { data } = await supabase.auth.getSession();
      if (!active) return;
      setSession(data.session || null);
      if (data.session?.user) await loadProfile(data.session.user.id);
      if (active) setLoading(false);
    })();

    const { data: listener } = supabase.auth.onAuthStateChange(async (_event, nextSession) => {
      if (!active) return;
      setSession(nextSession || null);
      if (nextSession?.user) {
        await loadProfile(nextSession.user.id);
      } else {
        setProfile(null);
      }
      setLoading(false);
    });

    return () => {
      active = false;
      listener?.subscription?.unsubscribe();
    };
  }, [loadProfile]);

  const refreshProfile = useCallback(async () => {
    const { data } = await supabase.auth.getUser();
    if (!data.user) {
      setProfile(null);
      return null;
    }
    return loadProfile(data.user.id);
  }, [loadProfile]);

  const signIn = useCallback(async ({ name, username, password }) => {
    if (!supabase || !isSupabaseConfigured) {
      throw new Error("Sign-in is not connected yet. Configure Supabase and try again.");
    }
    const { data, error } = await supabase.functions.invoke("login-player", {
      body: { name: name.trim(), username: username.trim(), password }
    });
    if (error) {
      const message = error?.context?.error || error?.message || "";
      if (/FunctionsHttpError|Edge Function/i.test(message) && /404|not found/i.test(message)) {
        throw new Error("Sign-in service is not deployed yet. Ask the organiser to deploy the login-player Edge Function.");
      }
      throw new Error("We couldn't verify those details. Check your name, username and password, then try again.");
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
    const { error } = await supabase.auth.updateUser({ password: newPassword });
    if (error) throw error;
    const { error: rpcError } = await supabase.rpc("clear_must_change_password");
    if (rpcError) throw rpcError;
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
