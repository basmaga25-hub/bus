function trimTrailingSlash(value) {
  return String(value || '').trim().replace(/\/+$/, '');
}

export function buildApiUrl(pathname) {
  const path = String(pathname || '').startsWith('/') ? String(pathname) : `/${String(pathname || '')}`;
  const baseUrl = trimTrailingSlash(import.meta.env.VITE_API_BASE_URL || '');

  if (!baseUrl) {
    return path;
  }

  return `${baseUrl}${path}`;
}
