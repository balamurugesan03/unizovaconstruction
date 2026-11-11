import axios from 'axios';
import { toast } from 'sonner';

export const api = axios.create({ baseURL: `${import.meta.env.BASE_URL}api` });

api.interceptors.request.use((config) => {
  const token = sessionStorage.getItem('token');
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

api.interceptors.response.use(
  (res) => res,
  (err) => {
    const blocked = err.response?.data?.code === 'TENANT_BLOCKED'; // company suspended / subscription expired
    if ((err.response?.status === 401 || blocked) && !err.config.url.includes('/auth/login')) {
      sessionStorage.removeItem('token');
      if (blocked) sessionStorage.setItem('logoutReason', err.response.data.message);
      window.dispatchEvent(new Event('auth:logout'));
    }
    return Promise.reject(err);
  },
);

export const errMsg = (e) => e?.response?.data?.message || e?.message || 'Something went wrong';
export const toastError = (e) => toast.error(errMsg(e));

export const get = (url, params) => api.get(url, { params }).then((r) => r.data);
export const post = (url, body) => api.post(url, body).then((r) => r.data);
export const put = (url, body) => api.put(url, body).then((r) => r.data);
export const del = (url) => api.delete(url).then((r) => r.data);

export async function uploadFiles(files) {
  const fd = new FormData();
  for (const f of files) fd.append('files', f);
  const { data } = await api.post('/uploads', fd);
  return data.files;
}
