import { buildApiUrl } from './apiConfig';

function parseJsonSafely(text) {
  try {
    return JSON.parse(text);
  } catch (_error) {
    return null;
  }
}

function getSupervisorHeaders() {
  const supervisorKey = String(import.meta.env.VITE_SUPERVISOR_ACCESS_KEY || '').trim();
  if (!supervisorKey) {
    return {};
  }

  return {
    'x-supervisor-key': supervisorKey
  };
}

export async function fetchSupervisorSnapshot() {
  const response = await fetch(buildApiUrl('/api/supervisor/snapshot'), {
    method: 'GET',
    headers: {
      ...getSupervisorHeaders()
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

export async function markSupervisorAttendance({
  studentId,
  supervisorName,
  attendanceType,
  supervisorRouteCode,
  selectedScheduleId,
  serviceDate,
  scannedAt
}) {
  const response = await fetch(buildApiUrl('/api/supervisor/attendance/mark'), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...getSupervisorHeaders()
    },
    body: JSON.stringify({
      studentId,
      supervisorName,
      attendanceType,
      supervisorRouteCode,
      selectedScheduleId,
      serviceDate,
      scannedAt
    })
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

export async function markSupervisorAttendanceBulk({
  studentIds,
  supervisorName,
  attendanceType,
  supervisorRouteCode,
  selectedScheduleId,
  serviceDate,
  scannedAt
}) {
  const response = await fetch(buildApiUrl('/api/supervisor/attendance/mark-bulk'), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...getSupervisorHeaders()
    },
    body: JSON.stringify({
      studentIds,
      supervisorName,
      attendanceType,
      supervisorRouteCode,
      selectedScheduleId,
      serviceDate,
      scannedAt
    })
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
