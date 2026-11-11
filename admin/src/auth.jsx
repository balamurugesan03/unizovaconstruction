import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { get, post, getToken, setToken } from './api';

const Ctx = createContext(null);

export function AuthProvider({ children }) {
  const [state, setState] = useState({ admin: null, meta: {}, loading: !!getToken() });

  const loadMe = useCallback(async () => {
    try {
      const { admin, meta } = await get('/auth/me');
      setState({ admin, meta, loading: false });
    } catch {
      setToken(null);
      setState({ admin: null, meta: {}, loading: false });
    }
  }, []);

  useEffect(() => {
    if (getToken()) loadMe();
    const onLogout = () => setState({ admin: null, meta: {}, loading: false });
    window.addEventListener('platform:logout', onLogout);
    return () => window.removeEventListener('platform:logout', onLogout);
  }, [loadMe]);

  const value = useMemo(
    () => ({
      ...state,
      login: async (email, password) => {
        const { token } = await post('/auth/login', { email, password });
        setToken(token);
        await loadMe();
      },
      logout: () => {
        setToken(null);
        setState({ admin: null, meta: {}, loading: false });
      },
    }),
    [state, loadMe],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useAuth = () => useContext(Ctx);
