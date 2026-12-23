import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { apiFetch, setAuthToken } from '../lib/api';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import type { AppConfig, Profile } from '../lib/types';

interface AuthContextValue {
  user: Profile | null;
  config: AppConfig | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<Profile>;
  signup: (full_name: string, email: string, password: string) => Promise<Profile>;
  claimAdmin: (full_name: string, email: string, password: string) => Promise<Profile>;
  refreshUser: () => Promise<Profile | null>;
  updateLocalUser: (profile: Profile) => void;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<Profile | null>(null);
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;

    async function boot() {
      try {
        const cfg = await apiFetch<AppConfig>('/api/config');
        if (active) setConfig(cfg);
      } catch {
        if (active) {
          setConfig({
            upiId: 'vetteddesk.placements@upi',
            payeeName: 'VettedDesk Placements',
            plans: {
              Monthly: { amount: 50, duration_days: 30 },
              Annual: { amount: 500, duration_days: 365 },
            },
            supabaseConfigured: false,
          });
        }
      }

      if (isSupabaseConfigured && supabase) {
        try {
          const { data } = await supabase.auth.getSession();
          if (data.session?.access_token) {
            setAuthToken(data.session.access_token);
            const me = await apiFetch<{ user: Profile }>('/api/auth/me');
            if (active) setUser(me.user);
          }
        } catch {
          // Session not ready or invalid
        }
      }

      if (active) setLoading(false);
    }

    void boot();

    if (isSupabaseConfigured && supabase) {
      const { data: listener } = supabase.auth.onAuthStateChange(async (event, session) => {
        if (event === 'SIGNED_IN' && session?.access_token) {
          setAuthToken(session.access_token);
          try {
            const me = await apiFetch<{ user: Profile }>('/api/auth/me');
            if (active) setUser(me.user);
          } catch {
            // Handled by caller
          }
        } else if (event === 'TOKEN_REFRESHED' && session?.access_token) {
          setAuthToken(session.access_token);
        } else if (event === 'SIGNED_OUT') {
          setAuthToken(null);
          if (active) setUser(null);
        }
      });

      return () => {
        active = false;
        listener.subscription.unsubscribe();
      };
    }

    return () => {
      active = false;
    };
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    const res = await apiFetch<{ token: string; user: Profile }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    if (!res.token || !res.user) {
      throw new Error('Authentication did not return a valid session.');
    }
    setAuthToken(res.token);
    setUser(res.user);
    return res.user;
  }, []);

  const signup = useCallback(async (full_name: string, email: string, password: string) => {
    const res = await apiFetch<{ token: string; user: Profile }>('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify({ full_name, email, password }),
    });
    if (!res.token || !res.user) {
      throw new Error('Account created, but no active session was returned. Try signing in.');
    }
    setAuthToken(res.token);
    setUser(res.user);
    return res.user;
  }, []);

  const claimAdmin = useCallback(async (full_name: string, email: string, password: string) => {
    const res = await apiFetch<{ token: string; user: Profile }>('/api/auth/claim-admin', {
      method: 'POST',
      body: JSON.stringify({ full_name, email, password }),
    });
    if (!res.token || !res.user) {
      throw new Error('Admin setup did not return a valid session.');
    }
    setAuthToken(res.token);
    setUser(res.user);
    return res.user;
  }, []);

  const refreshUser = useCallback(async () => {
    try {
      const res = await apiFetch<{ user: Profile }>('/api/auth/me');
      setUser(res.user);
      return res.user;
    } catch {
      return null;
    }
  }, []);

  const updateLocalUser = useCallback((profile: Profile) => {
    setUser(profile);
  }, []);

  const logout = useCallback(() => {
    setAuthToken(null);
    setUser(null);
    if (isSupabaseConfigured && supabase) {
      void supabase.auth.signOut();
    }
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        config,
        loading,
        login,
        signup,
        claimAdmin,
        refreshUser,
        updateLocalUser,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
