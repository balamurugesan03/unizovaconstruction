import { useCallback, useEffect, useState } from 'react';
import { get } from './api';

export const cn = (...c) => c.filter(Boolean).join(' ');
export const money = (n) => `₹${Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
export const fmtDate = (d) => (d ? new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—');
export const toInputDate = (d) => (d ? new Date(d).toISOString().slice(0, 10) : '');
export const daysLeft = (d) => (d ? Math.ceil((new Date(d) - Date.now()) / 86400000) : null);

/** GET a platform endpoint; `reload()` refetches. */
export function useFetch(url) {
  const [state, setState] = useState({ data: null, loading: true, error: null });
  const load = useCallback(async () => {
    if (!url) return;
    setState((s) => ({ ...s, loading: true }));
    try {
      setState({ data: await get(url), loading: false, error: null });
    } catch (e) {
      setState({ data: null, loading: false, error: e.message });
    }
  }, [url]);
  useEffect(() => {
    load();
  }, [load]);
  return { ...state, reload: load };
}

/** Random readable password for new company logins. */
export const genPassword = () => {
  const chars = 'ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
  const arr = crypto.getRandomValues(new Uint32Array(10));
  return Array.from(arr, (n) => chars[n % chars.length]).join('') + '@' + (arr[0] % 90 + 10);
};

/** Licence status of a company for badges. */
export function licence(t) {
  if (t.status === 'Suspended') return { label: 'Suspended', tone: 'red' };
  if (t.licenseType === 'Lifetime') return { label: 'Lifetime', tone: 'brand' };
  const d = daysLeft(t.expiresAt);
  if (d !== null && d < 0) return { label: 'Expired', tone: 'red' };
  if (d !== null && d <= 7) return { label: `${t.licenseType} · ${d}d left`, tone: 'amber' };
  return { label: t.licenseType, tone: t.licenseType === 'Trial' ? 'blue' : 'green' };
}

export const THEME_PRESETS = ['#16a34a', '#059669', '#0d9488', '#0284c7', '#2563eb', '#4f46e5', '#7c3aed', '#c026d3', '#e11d48', '#ea580c', '#ca8a04', '#334155'];
