import { buildApiUrl } from './apiConfig';

const ADMIN_TOKEN_KEY = 'obus.admin.token';

function parseJsonSafely(text) {
  try {
    return JSON.parse(text);
  } catch (_error) {
    return null;
  }
}

export function getAdminToken() {
  if (typeof window === 'undefined') {
    return '';
  }

  return String(window.localStorage.getItem(ADMIN_TOKEN_KEY) || '');
}

export function clearAdminToken() {
  if (typeof window === 'undefined') {
    return;
  }

  window.localStorage.removeItem(ADMIN_TOKEN_KEY);
}

export function getAdminAuthHeaders() {
  const token = getAdminToken();
  if (!token) {
    return {};
  }

  return {
    Authorization: `Bearer ${token}`
  };
}

export async function loginAdminViaApi({ email, password }) {
  const response = await fetch(buildApiUrl('/api/admin/login'), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ email, password })
  });

  const payload = parseJsonSafely(await response.text()) || {};

  if (!response.ok) {
    const code = String(payload?.message || `HTTP_${response.status}`);
    const error = new Error(code);
    error.code = code;
    throw error;
  }

  const token = String(payload?.token || '');
  if (token && typeof window !== 'undefined') {
    window.localStorage.setItem(ADMIN_TOKEN_KEY, token);
  }

  return payload?.admin || null;
}

export async function fetchAdminSession() {
  const token = getAdminToken();
  if (!token) {
    return null;
  }

  const response = await fetch(buildApiUrl('/api/admin/me'), {
    method: 'GET',
    headers: {
      ...getAdminAuthHeaders()
    }
  });

  if (!response.ok) {
    clearAdminToken();
    return null;
  }

  const payload = parseJsonSafely(await response.text()) || {};
  return payload?.admin || null;
}
