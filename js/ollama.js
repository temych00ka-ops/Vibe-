export const BASE = 'http://127.0.0.1:11434/api/';
export const MODEL = 'qwen3:1.7b';

export async function api(endpoint, data, signal) {
  const request = data ? {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(data)} : {};
  const response = await fetch(BASE + endpoint, {...request, signal});
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw Error(body.error || 'Ollama HTTP ' + response.status);
  }
  return response;
}

export async function chat(payload, signal) {
  const response = await api('chat', payload, signal);
  const result = await response.json();
  if (!result.message || result.error) throw Error(result.error || 'Пустой ответ Ollama');
  return result.message;
}
