/* Platform API client: <app base>/api/platform (the panel itself is served from <app base>/admin/) */
export const API_BASE = `${import.meta.env.BASE_URL.replace(/admin\/$/, '')}api/platform`;

export const getToken = () => sessionStorage.getItem('platformToken');
export const setToken = (t) => (t ? sessionStorage.setItem('platformToken', t) : sessionStorage.removeItem('platformToken'));

export async function request(method, url, body) {
  const isForm = body instanceof FormData;
  const res = await fetch(API_BASE + url, {
    method,
    headers: { ...(!isForm && body && { 'Content-Type': 'application/json' }), ...(getToken() && { Authorization: `Bearer ${getToken()}` }) },
    body: isForm ? body : body && JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && !url.includes('/auth/login')) {
    setToken(null);
    window.dispatchEvent(new Event('platform:logout'));
  }
  if (!res.ok) throw new Error(data.message || `Request failed (${res.status})`);
  return data;
}

export const get = (url) => request('GET', url);
export const post = (url, body) => request('POST', url, body);
export const put = (url, body) => request('PUT', url, body);
export const del = (url, body) => request('DELETE', url, body);

export async function uploadFile(file) {
  const fd = new FormData();
  fd.append('files', file);
  const { files } = await post('/uploads', fd);
  return files[0].url;
}
