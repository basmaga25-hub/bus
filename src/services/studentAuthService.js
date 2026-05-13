import { buildApiUrl } from './apiConfig';

function mapErrorCode(message, status) {
  const normalized = String(message || '').trim();

  if (normalized === 'INVALID_CREDENTIALS' || status === 401) {
    return 'INVALID_CREDENTIALS';
  }

  if (normalized === 'INVALID_PHONE_FORMAT') {
    return 'INVALID_PHONE_FORMAT';
  }

  if (normalized === 'STUDENT_ID_AND_PHONE_REQUIRED') {
    return 'MISSING_CREDENTIALS';
  }

  if (status >= 500) {
    return 'SERVER_ERROR';
  }

  return 'UNKNOWN_ERROR';
}

export async function loginStudentViaApi({ studentId, phoneNumber }) {
  const response = await fetch(buildApiUrl('/api/student/login'), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ studentId, phoneNumber })
  });

  let payload = null;
  try {
    payload = await response.json();
  } catch (_error) {
    payload = null;
  }

  if (!response.ok) {
    const apiMessage = payload?.message;
    const error = new Error(apiMessage || `HTTP_${response.status}`);
    error.code = mapErrorCode(apiMessage, response.status);
    error.status = response.status;
    throw error;
  }

  return payload?.student || null;
}
