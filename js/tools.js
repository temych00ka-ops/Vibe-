const notes = {
  logic: 'Неявная логика складывается в весах сети из примеров. Модель может обобщать шаблоны, но не гарантирует точного выполнения алгоритма.',
  tokens: 'Токенизатор делит текст на элементы и выдаёт их номера. Эмбеддинг сопоставляет номеру вектор, с которым работает сеть. Один токен может быть частью слова.',
  context: 'Контекст — всё, что модель видит в конкретном запросе. Сессия — история диалога, которую хранит приложение и заново передаёт модели.',
  tools: 'Намерение — предложение модели вызвать функцию с аргументами. Программа проверяет разрешение и аргументы, выполняет функцию и передаёт результат модели.',
  loop: 'Агентский цикл начинается с запроса к модели с описанием доступных инструментов. Модель возвращает tool_calls. Программа выполняет функцию, добавляет сообщение с ролью tool и снова запрашивает модель. Цикл завершается ответом без нового вызова или по лимиту шагов.',
  summary: 'Суммаризация сохраняет цели, факты и решения из старых сообщений в коротком резюме. Системные инструкции и последние реплики обычно оставляют целиком. Простая обрезка может потерять важные факты.',
  harness: 'Харнес управляет диалогом с моделью, контекстом, разрешениями и инструментами. AGENTS.md задаёт правила работы с проектом для агента разработки, например OpenCode.',
  skills: 'Скилл задаёт процедуру решения задачи и может содержать примеры и скрипты. Плагин расширяет возможности среды через код или интеграции.',
  sdd: 'В Spec-Driven Development сначала фиксируют требования и критерии приёмки. Затем строят план, реализуют изменения и проверяют их по спецификации.',
  mcp: 'Model Context Protocol (MCP) задаёт единый способ подключения инструментов и данных к приложениям с ИИ. Клиент запрашивает список инструментов у сервера и может вызывать их по имени.',
  markers: 'Служебные маркеры отделяют части входа и выхода модели. Например, они могут отмечать границы зрительных данных или вызова функции. В Ollama приложение получает структурированное поле tool_calls.'
};

function schema(name, description, properties) {
  return {type: 'function', function: {name, description,
    parameters: {type: 'object', properties, required: Object.keys(properties)}}};
}

export const tools = [
  schema('run_js', 'Evaluate an arithmetic expression. Always use for math.', {
    code: {type: 'string', description: 'Expression with numbers, parentheses and + - * /, e.g. 12*34'}
  }),
  schema('count_letter', 'Count occurrences of one letter in a word or text.', {
    text: {type: 'string', description: 'Exact original word or text'},
    letter: {type: 'string', description: 'One letter'}
  }),
  schema('course_note', 'Look up a short study note from the AI course. Use loop for агентский цикл.', {
    topic: {type: 'string', enum: Object.keys(notes)}
  })
];

// Only the arithmetic subset of JS is accepted. Never evaluate model-generated scripts.
export function runJs(code) {
  if (typeof code !== 'string' || !code.trim() || code.length > 200)
    throw Error('Нужно выражение длиной до 200 символов');
  const tokens = code.trim().replace(/;$/, '').replaceAll('×','*').replaceAll('÷','/')
    .match(/\d+(?:\.\d+)?|\S/g) || [];
  let i = 0;
  function atom() {
    const t = tokens[i++];
    if (t === '(') {
      const value = sum();
      if (tokens[i++] !== ')') throw Error('Не закрыта скобка');
      return value;
    }
    if (t === '-' || t === '+') return (t === '-' ? -1 : 1) * atom();
    if (!/^\d/.test(t)) throw Error('Ожидалось число');
    return Number(t);
  }
  function product() {
    let n = atom();
    while (tokens[i] === '*' || tokens[i] === '/') {
      const op = tokens[i++];
      const rhs = atom();
      if (op === '/' && rhs === 0) throw Error('Деление на ноль');
      n = op === '*' ? n * rhs : n / rhs;
    }
    return n;
  }
  function sum() {
    let n = product();
    while (tokens[i] === '+' || tokens[i] === '-') {
      n += (tokens[i++] === '+' ? 1 : -1) * product();
    }
    return n;
  }
  const value = sum();
  if (i !== tokens.length || !Number.isFinite(value) || Math.abs(value) > Number.MAX_SAFE_INTEGER)
    throw Error('Выражение не поддерживается');
  return value;
}

export function executeTool(call, allowed) {
  if (!allowed) return 'ERROR: tool execution denied by user';
  try {
    const {name, arguments: args} = call.function;
    if (name === 'run_js') return String(runJs(args.code));
    if (name === 'count_letter') {
      if (typeof args.text !== 'string' || typeof args.letter !== 'string' || [...args.letter].length !== 1)
        throw Error('Нужны текст и один символ');
      return String([...args.text.normalize().toLowerCase()].filter(c => c === args.letter.toLowerCase()).length);
    }
    if (name === 'course_note' && Object.hasOwn(notes, args.topic)) return notes[args.topic];
    throw Error('Неизвестный инструмент или тема');
  } catch (error) {
    return 'ERROR: ' + error.message;
  }
}
