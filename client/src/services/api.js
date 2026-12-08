import axios from 'axios';

export const TOKEN_KEY = 'claritas.token';
export const USER_KEY = 'claritas.user';
export const UNAUTHORIZED_EVENT = 'claritas:unauthorized';

/**
 * Shared axios instance. Every module service uses this:
 *   const { data } = await api.get('/vendors');   // -> { success, data, message }
 */
const api = axios.create({
  baseURL: `${import.meta.env.VITE_API_BASE_URL || ''}/api`,
  timeout: 15000,
});

api.interceptors.request.use((config) => {
  const token = localStorage.getItem(TOKEN_KEY);
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

api.interceptors.response.use(
  (res) => res,
  (err) => {
    const isLogin = err.config?.url?.includes('/auth/login');
    if (err.response?.status === 401 && !isLogin) window.dispatchEvent(new Event(UNAUTHORIZED_EVENT));
    return Promise.reject(err);
  },
);

/** Readable message from any API / network error. */
export function getErrorMessage(err) {
  if (err?.response?.data?.message) return err.response.data.message;
  if (err?.code === 'ERR_NETWORK' || err?.response?.status === 502 || err?.response?.status === 504) {
    return 'Cannot reach the API server. Is it running on port 5000?';
  }
  return err?.message || 'Something went wrong';
}

export default api;
