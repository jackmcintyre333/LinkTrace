import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { api, forgetLegacyToken } from "../api/client";
import type { BillingConfig, User } from "../types";

interface AuthContextValue {
  user: User | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  /** Sign in or up with a Google ID token. `created` is true for a new account. */
  loginWithGoogle: (credential: string) => Promise<{ created: boolean }>;
  register: (
    email: string,
    password: string,
    firstName?: string,
    lastName?: string,
  ) => Promise<void>;
  logout: () => void;
  /** Replace the signed-in user, e.g. with what an API call returned. */
  updateUser: (user: User) => void;
  /** Fetch the signed-in user again, e.g. after Stripe Checkout. */
  refreshUser: () => Promise<User | null>;
  /** Null until loaded, or if the server could not be asked. */
  billingConfig: BillingConfig | null;
  billingEnabled: boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [billingConfig, setBillingConfig] = useState<BillingConfig | null>(null);

  const loadBilling = useCallback(async () => {
    try {
      setBillingConfig(await api.billingConfig());
    } catch {
      // Billing off or unreachable: nobody is sent to checkout.
      setBillingConfig(null);
    }
  }, []);

  const loadUser = useCallback(async () => {
    try {
      const me = await api.me();
      setUser(me);
    } catch {
      setUser(null);
    }
  }, []);

  useEffect(() => {
    forgetLegacyToken();
    // Both must be known before routing decides whether to show the trial gate.
    void Promise.all([loadBilling(), loadUser()]).finally(() => setLoading(false));
  }, [loadBilling, loadUser]);

  const refreshUser = useCallback(async () => {
    try {
      const me = await api.me();
      setUser(me);
      return me;
    } catch {
      return null;
    }
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    // The API sets the session cookie.
    await api.login(email, password);
    const me = await api.me();
    setUser(me);
  }, []);

  const loginWithGoogle = useCallback(async (credential: string) => {
    const { created } = await api.loginWithGoogle(credential);
    setUser(await api.me());
    return { created };
  }, []);

  const register = useCallback(
    async (
      email: string,
      password: string,
      firstName?: string,
      lastName?: string,
    ) => {
      await api.register({
        email,
        password,
        first_name: firstName,
        last_name: lastName,
      });
      await login(email, password);
    },
    [login],
  );

  const logout = useCallback(() => {
    // Revokes the session and clears the cookie; log out locally even if
    // that call fails (offline).
    void api.logout().catch(() => undefined);
    setUser(null);
  }, []);

  const value = useMemo(
    () => ({
      user,
      loading,
      login,
      loginWithGoogle,
      register,
      logout,
      updateUser: setUser,
      refreshUser,
      billingConfig,
      billingEnabled: billingConfig?.enabled ?? false,
    }),
    [user, loading, login, loginWithGoogle, register, logout, refreshUser, billingConfig],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used within AuthProvider");
  }
  return ctx;
}
