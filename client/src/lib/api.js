const KEY = 'hr_agent_token';
export const getToken = () => sessionStorage.getItem(KEY);
export const setToken = (t) => (t ? sessionStorage.setItem(KEY, t) : sessionStorage.removeItem(KEY));

async function request(path, method, body) {
  const isForm = body instanceof FormData;
  const token = getToken();
  try {
    return await fetch(`/api${path}`, {
      method,
      headers: { ...(token && { Authorization: `Bearer ${token}` }), ...(body && !isForm && { 'Content-Type': 'application/json' }) },
      body: isForm ? body : body && JSON.stringify(body)
    });
  } catch {
    throw new Error('Cannot reach the server. Check that it is running.');
  }
}

async function readJson(res) {
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    if (res.status === 401 && getToken()) { setToken(null); window.dispatchEvent(new Event('session-ended')); }
    throw new Error(data?.error?.message || 'The server is not responding. Check that it is running.');
  }
  return data;
}

export const api = async (path, method = 'GET', body) => readJson(await request(path, method, body));

// For work that reports progress: the server sends one JSON object per line while it runs.
export async function stream(path, body, onLine) {
  const res = await request(path, 'POST', body);
  if (!res.ok) return readJson(res);
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let text = '';
  let last;
  for (;;) {
    const { value, done } = await reader.read().catch(() => { throw new Error('The connection was lost. Reload the page to see the result.'); });
    if (done) break;
    const lines = (text + value).split('\n');
    text = lines.pop();
    for (const line of lines) {
      last = JSON.parse(line);
      if (last.error) throw new Error(last.error.message);
      onLine(last);
    }
  }
  if (!last?.command?._id) throw new Error('The connection was lost. Reload the page to see the result.');
  return last;
}
