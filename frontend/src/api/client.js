const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || '/api').replace(/\/+$/, '');
const AUTH_TOKEN_KEY = 'mau_token';

for (const key of ['mau_sacco_offline_data_v1', 'mau_user', 'mau_sacco_theme', 'mau_sacco_language']) {
  localStorage.removeItem(key);
}

function buildUrl(path, params = {}) {
  const url = new URL(`${API_BASE_URL}${path.startsWith('/') ? path : `/${path}`}`, window.location.origin);
  for (const [key, value] of Object.entries(params)) {
    if (value == null) continue;
    if (Array.isArray(value)) {
      for (const entry of value) url.searchParams.append(key, String(entry));
    } else {
      url.searchParams.set(key, String(value));
    }
  }
  return url.toString();
}

function isBodyValue(value) {
  return (
    (typeof FormData !== 'undefined' && value instanceof FormData) ||
    (typeof Blob !== 'undefined' && value instanceof Blob) ||
    value instanceof ArrayBuffer ||
    ArrayBuffer.isView(value) ||
    value instanceof URLSearchParams
  );
}

async function readResponse(response, responseType) {
  if (response.status === 204) return null;
  if (responseType === 'blob') return response.blob();
  if (responseType === 'arraybuffer') return response.arrayBuffer();

  const contentType = response.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    return response.json();
  }
  const text = await response.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

async function request(method, path, data, config = {}) {
  const headers = new Headers(config.headers || {});
  const token = localStorage.getItem(AUTH_TOKEN_KEY);
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  let body;
  if (data !== undefined) {
    if (isBodyValue(data)) {
      body = data;
    } else {
      body = JSON.stringify(data);
      if (!headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
    }
  }

  const url = buildUrl(path, config.params);
  let response;
  try {
    response = await fetch(url, {
      method,
      headers,
      body,
      signal: config.signal,
      credentials: config.credentials || 'same-origin',
      cache: config.cache,
    });
  } catch (cause) {
    const error = new Error('Unable to connect to the MAU SACCO backend. Please try again.');
    error.cause = cause;
    error.response = {
      status: 0,
      data: { error: error.message },
    };
    throw error;
  }

  const responseData = await readResponse(response, config.responseType);
  const result = {
    data: responseData,
    status: response.status,
    headers: response.headers,
    config,
  };
  if (!response.ok) {
    const normalizedPath = path.replace(/^\/+/, '');
    const isLoginRequest = normalizedPath === 'auth/login';
    const hasStoredToken = Boolean(localStorage.getItem(AUTH_TOKEN_KEY));
    const hasExplicitCredentials = headers.has('Authorization');
    const isLegacyInvalidTokenResponse =
      response.status === 403 && responseData?.error === 'Invalid or expired token.';
    if (
      (response.status === 401 || isLegacyInvalidTokenResponse) &&
      (hasStoredToken || hasExplicitCredentials) &&
      !isLoginRequest
    ) {
      localStorage.removeItem(AUTH_TOKEN_KEY);
      window.dispatchEvent(new Event('mau:unauthorized'));
    }

    const message = responseData?.error || responseData?.message || response.statusText;
    const error = new Error(message || `Request failed with status ${response.status}.`);
    error.response = result;
    throw error;
  }
  return result;
}

const api = {
  get: (path, config = {}) => request('GET', path, undefined, config),
  post: (path, data, config = {}) => request('POST', path, data, config),
  put: (path, data, config = {}) => request('PUT', path, data, config),
  patch: (path, data, config = {}) => request('PATCH', path, data, config),
  delete: (path, config = {}) => request('DELETE', path, config.data, config),
};

export default api;
