import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api } from '../lib/api';
import { applyTheme } from '../lib/brand';
import { applyMasters } from '../lib/constants';
import { setCurrency } from '../lib/format';

const AuthContext = createContext(null);

// The login token lives in sessionStorage: it is dropped when the browser/tab is closed, so every
// new visit asks for the email & password again. Remove tokens left in localStorage by older builds.
localStorage.removeItem('token');
const EXTERNAL = ['Client', 'Contractor', 'Worker'];

export function AuthProvider({ children }) {
  const qc = useQueryClient();
  const [state, setState] = useState({ user: null, access: {}, company: null, loading: !!sessionStorage.getItem('token') });

  const loadMe = useCallback(async () => {
    try {
      const { data } = await api.get('/auth/me');
      applyTheme(data.company?.themeColor);
      // Company choices: extra list values, departments, default taxes and currency
      const quiet = (url, params) => api.get(url, { params }).then((r) => r.data).catch(() => null);
      const [set, deps] = await Promise.all([quiet('/settings'), data.access?.company?.view ? quiet('/departments', { active: true, limit: 500 }) : null]);
      applyMasters(set, deps?.items?.map((d) => d.name));
      setCurrency(set?.currency);
      setState({ user: data.user, access: data.access || {}, company: data.company || null, loading: false });
    } catch {
      sessionStorage.removeItem('token');
      applyTheme(null);
      setState({ user: null, access: {}, company: null, loading: false });
    }
  }, []);

  useEffect(() => {
    if (sessionStorage.getItem('token')) loadMe();
    const onLogout = () => {
      applyTheme(null);
      setState({ user: null, access: {}, company: null, loading: false });
      qc.clear();
    };
    window.addEventListener('auth:logout', onLogout);
    return () => window.removeEventListener('auth:logout', onLogout);
  }, [loadMe, qc]);

  const login = useCallback(
    async (email, password) => {
      const { data } = await api.post('/auth/login', { email, password });
      sessionStorage.setItem('token', data.token);
      await loadMe();
    },
    [loadMe],
  );

  const logout = useCallback(() => {
    sessionStorage.removeItem('token');
    applyTheme(null);
    setState({ user: null, access: {}, company: null, loading: false });
    qc.clear();
  }, [qc]);

  const value = useMemo(() => {
    const role = state.user?.role;
    const isSuperAdmin = role === 'Super Admin';
    const isAdmin = isSuperAdmin || role === 'Admin';
    // action: view / create / edit / delete / approve / export / print = data access, 'menu' = module shown in sidebar, search and as a page.
    // The server resolves every role (Super Admin included) into the `access` map.
    const can = (module, action = 'view') => {
      if (!role) return false;
      if (!module) return true;
      return !!state.access[module]?.[action];
    };
    return { ...state, role, isSuperAdmin, isAdmin, isExternal: EXTERNAL.includes(role), can, login, logout, reload: loadMe, setUser: (user) => setState((s) => ({ ...s, user })) };
  }, [state, login, logout, loadMe]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);
