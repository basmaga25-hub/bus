import { buildApiUrl } from './apiConfig';
import { getAdminAuthHeaders } from './adminAuthService';

function parseJsonSafely(text) {
  try {
    return JSON.parse(text);
  } catch (_error) {
    return null;
  }
}

export async function fetchBackendDataSnapshot({ serviceDate } = {}) {
  const normalizedDate = String(serviceDate || '').trim();
  const query = normalizedDate ? `?serviceDate=${encodeURIComponent(normalizedDate)}` : '';

  const response = await fetch(buildApiUrl(`/api/admin/data/snapshot${query}`), {
    method: 'GET',
    headers: {
      ...getAdminAuthHeaders()
    }
  });

  const payload = parseJsonSafely(await response.text()) || {};

  if (!response.ok) {
    const code = String(payload?.message || `HTTP_${response.status}`);
    const error = new Error(code);
    error.code = code;
    throw error;
  }

  return payload;
}

export async function refreshBackendDataSnapshot({ serviceDate } = {}) {
  const normalizedDate = String(serviceDate || '').trim();

  const response = await fetch(buildApiUrl('/api/admin/data/refresh'), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...getAdminAuthHeaders()
    },
    body: JSON.stringify({ serviceDate: normalizedDate || undefined })
  });

  const payload = parseJsonSafely(await response.text()) || {};

  if (!response.ok) {
    const code = String(payload?.message || `HTTP_${response.status}`);
    const error = new Error(code);
    error.code = code;
    throw error;
  }

  return payload;
}
