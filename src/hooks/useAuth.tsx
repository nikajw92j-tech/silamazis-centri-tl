import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';

interface AuthState {
  session: Session | null;
  isAdmin: boolean;
  loading: boolean;
  signIn: (email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
}

const Ctx = createContext<AuthState | null>(null);

/** Admin rights are decided by the database (public.admins + RLS), never by the client. */
async function checkAdmin(userId: string): Promise<boolean> {
  const { data, error } = await supabase.from('admins').select('id').eq('id', userId).maybeSingle();
  return !error && Boolean(data);
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    supabase.auth.getSession().then(async ({ data }) => {
      const s = data.session;
      const admin = s ? await checkAdmin(s.user.id) : false;
      if (!active) return;
      setSession(s);
      setIsAdmin(admin);
      setLoading(false);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((event, s) => {
      setSession(s);
      if (event === 'SIGNED_OUT' || !s) setIsAdmin(false);
      // Defer DB calls out of the auth callback (avoids supabase-js lock contention).
      if (event === 'SIGNED_IN' && s) setTimeout(() => checkAdmin(s.user.id).then((a) => active && setIsAdmin(a)), 0);
    });
    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, []);

  const signIn = useCallback(async (email: string, password: string) => {
    const { data, error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    if (error) throw error;
    const admin = await checkAdmin(data.user.id);
    if (!admin) {
      await supabase.auth.signOut();
      throw new Error('ამ ანგარიშს ადმინისტრატორის უფლება არ აქვს.');
    }
    setSession(data.session);
    setIsAdmin(true);
  }, []);

  const signOut = useCallback(async () => {
    await supabase.auth.signOut();
    setSession(null);
    setIsAdmin(false);
  }, []);

  const value = useMemo(() => ({ session, isAdmin, loading, signIn, signOut }), [session, isAdmin, loading, signIn, signOut]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth(): AuthState {
  const v = useContext(Ctx);
  if (!v) throw new Error('useAuth must be used inside AuthProvider');
  return v;
}
