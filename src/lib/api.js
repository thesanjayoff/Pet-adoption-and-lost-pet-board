const KEYS = {
  authToken: 'un_auth_token',
  postTokens: 'un_anon_post_tokens',
  threadTokens: 'un_thread_tokens',
  lang: 'un_lang',
};

export function getStoredLang() {
  return localStorage.getItem(KEYS.lang) === 'ta' ? 'ta' : 'en';
}

export function setStoredLang(lang) {
  localStorage.setItem(KEYS.lang, lang === 'ta' ? 'ta' : 'en');
}

export function getAuthToken() {
  return localStorage.getItem(KEYS.authToken) || '';
}

export function setAuthToken(token) {
  if (token) localStorage.setItem(KEYS.authToken, token);
  else localStorage.removeItem(KEYS.authToken);
}

export function saveAnonPostToken(postId, token) {
  if (!postId || !token) return;
  const map = getAnonPostTokens();
  map[postId] = token;
  localStorage.setItem(KEYS.postTokens, JSON.stringify(map));
}

export function getAnonPostTokens() {
  try {
    return JSON.parse(localStorage.getItem(KEYS.postTokens) || '{}');
  } catch {
    return {};
  }
}

export function getAnonPostToken(postId) {
  return getAnonPostTokens()[postId] || '';
}

export function saveThreadToken(threadId, token, label = '') {
  const list = getSavedThreadTokens();
  list.unshift({ threadId, token, label, savedAt: new Date().toISOString() });
  localStorage.setItem(KEYS.threadTokens, JSON.stringify(list.slice(0, 25)));
}

export function getSavedThreadTokens() {
  try {
    return JSON.parse(localStorage.getItem(KEYS.threadTokens) || '[]');
  } catch {
    return [];
  }
}

export async function apiFetch(path, options = {}) {
  const headers = { ...(options.headers || {}) };
  const auth = getAuthToken();
  if (auth && !headers.Authorization) {
    headers.Authorization = `Bearer ${auth}`;
  }
  const isFormData = options.body instanceof FormData;
  if (options.body && !isFormData && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }
  const res = await fetch(path, {
    ...options,
    headers,
    body: options.body && !isFormData && typeof options.body !== 'string' ? JSON.stringify(options.body) : options.body,
  });
  const text = await res.text();
  let data = null;
  try {
    data = JSON.parse(text);
  } catch {
    data = { raw: text };
  }
  if (!res.ok) {
    const err = new Error(data?.error || `Request failed (${res.status})`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}
