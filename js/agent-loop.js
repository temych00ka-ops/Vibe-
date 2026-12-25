import {chat} from './ollama.js';
import {tools, executeTool} from './tools.js';

export const MAX_STEPS = 5;

export async function runAgent({model, system, history = [], question, allowed, signal,
                                log = () => {}, request = chat}) {
  if (!allowed) {
    system = 'Ты — Vibe, учебный помощник. Отвечай кратко на русском языке. Инструменты отключены. Решай самостоятельно.';
  }
  const messages = [{role:'system', content:system}, ...history, {role:'user', content:question}];
  for (let round = 1; round <= MAX_STEPS; round++) {
    signal?.throwIfAborted();
    const payload = {model, messages:[...messages], stream:false, think:false,
      options:{temperature:0, num_ctx:4096, num_predict:512}};
    if (allowed) payload.tools = tools;
    log(round === 1 ? 'request' : 'repeat', payload);
    const message = await request(payload, signal);
    signal?.throwIfAborted();
    if (!message.tool_calls?.length) {
      if (!message.content?.trim()) throw Error('Модель не вернула текст. Попробуйте другую модель.');
      log('answer', message);
      return message.content.trim();
    }
    log('intent', message);
    messages.push(message);
    if (message.tool_calls.length > 5) throw Error('Слишком много вызовов за один шаг.');
    for (const call of message.tool_calls) {
      const result = {role:'tool', tool_name:call.function.name, content:executeTool(call, allowed)};
      messages.push(result);
      log('tool', result);
    }
  }
  throw Error('За 5 запросов модель не дала итоговый ответ. Начните новый чат.');
}
