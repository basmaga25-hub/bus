import { buildApiUrl } from './apiConfig';

const EXTERNAL_REPORT_TOKEN_KEY = 'obus.externalReport.token';

function parseJsonSafely(text) {
  try {
    return JSON.parse(text);
  } catch (_error) {
    return null;
  }
}

export function getExternalReportToken() {
  if (typeof window === 'undefined') {
    return '';
  }

  return String(window.localStorage.getItem(EXTERNAL_REPORT_TOKEN_KEY) || '');
}

export function clearExternalReportToken() {
  if (typeof window === 'undefined') {
    return;
  }

  window.localStorage.removeItem(EXTERNAL_REPORT_TOKEN_KEY);
}

function getExternalReportHeaders() {
  const token = getExternalReportToken();
  if (!token) {
    return {};
  }

  return {
    Authorization: `Bearer ${token}`
  };
}

export async function loginExternalReport({ username, password }) {
  const response = await fetch(buildApiUrl('/api/external-report/login'), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ username, password })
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
    window.localStorage.setItem(EXTERNAL_REPORT_TOKEN_KEY, token);
  }

  return payload?.user || null;
}

export async function fetchExternalReportSession() {
  const token = getExternalReportToken();
  if (!token) {
    return null;
  }

  const response = await fetch(buildApiUrl('/api/external-report/me'), {
    method: 'GET',
    headers: {
      ...getExternalReportHeaders()
    }
  });

  if (!response.ok) {
    clearExternalReportToken();
    return null;
  }

  const payload = parseJsonSafely(await response.text()) || {};
  return payload?.user || null;
}

export async function fetchExternalReportSnapshot({ serviceDate } = {}) {
  const normalizedDate = String(serviceDate || '').trim();
  const query = normalizedDate ? `?serviceDate=${encodeURIComponent(normalizedDate)}` : '';

  const response = await fetch(buildApiUrl(`/api/external-report/snapshot${query}`), {
    method: 'GET',
    headers: {
      ...getExternalReportHeaders()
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
