import {api, MODEL} from './ollama.js';
import {runAgent} from './agent-loop.js';
import {estimate, summarize} from './context.js';
import {setupVoice} from './speech.js';

const $ = id => document.getElementById(id);
const examples = [
  'Сколько будет 17*19? Используй инструмент run_js.',
  'Сколько раз буква «с» встречается в слове «миссисипи»? Используй инструмент count_letter.',
  'Что такое агентский цикл? Используй конспект course_note по теме loop.'
];
const stages = {
  request:['Запрос к модели', 'Вопрос и список инструментов'],
  intent:['Намерение', 'Выбор инструмента и аргументов'],
  tool:['Выполнение', 'Результат работы инструмента'],
  repeat:['Повторный запрос', 'Передача результата модели'],
  answer:['Ответ агента', 'Итоговое сообщение'],
  error:['Ошибка', 'Запрос прерван']
};
let history = [], events = [], active, system, ready = false;
const models = $('models');
const prompt = $('prompt');
const log = $('log');

function status(text, state = '') {
  $('status').textContent = text;
  $('status').className = state;
}

function renderSteps() {
  const view = [...events];
  const order = ['request','intent','tool','repeat','answer'];
  const last = view.at(-1)?.type;
  if (last !== 'error') {
    for (const type of order.slice(order.indexOf(last) + 1)) view.push({type});
  }
  $('steps').replaceChildren();
  view.forEach(({type, data}, i) => {
    const row = document.createElement('details');
    const title = document.createElement('summary');
    const number = document.createElement('b');
    const info = document.createElement('span');
    number.textContent = i + 1;
    let hint = stages[type][1];
    if (data) {
      row.className = 'event';
      if (type === 'request') hint = data.model + (data.tools ? ' · tools[' + data.tools.length + ']' : ' · обычный чат');
      if (type === 'intent') hint = 'tool_calls → ' + data.tool_calls.map(c => c.function.name).join(', ');
      if (type === 'repeat') hint = 'role: tool → ' + data.model;
      if (data.content && type !== 'intent') {
        hint = (type === 'tool' ? data.tool_name + ' → ' : '') + data.content.slice(0,95);
        if (data.content.length > 95) hint += '…';
      }
      const code = document.createElement('pre');
      code.textContent = JSON.stringify(data, null, 2);
      row.append(code);
    } else {
      title.onclick = e => e.preventDefault();
      title.tabIndex = -1;
    }
    info.textContent = hint;
    title.append(number, stages[type][0], info);
    row.prepend(title);
    $('steps').append(row);
  });
  $('download').disabled = !events.length;
}

function record(type, data) {
  events.push({type, time:new Date().toISOString(), data});
  renderSteps();
  if (type === 'answer') {
    const results = events.filter(e => e.type === 'tool');
    if (!results.length && !$('allowTools').checked) status('Ответ без инструментов', 'done');
    else if (!results.length) status('Модель ответила без инструмента', 'warn');
    else if (results.some(r => r.data.content.startsWith('ERROR:'))) status('Инструмент вернул ошибку', 'warn');
    else status('Цикл завершён', 'done');
  } else if (type === 'error') status('Остановлено', 'warn');
  else status('Агент работает…', 'running');
}

function say(role, content) {
  $('welcome').hidden = true;
  const message = document.createElement('div');
  message.className = 'message ' + role;
  const name = document.createElement('strong');
  name.textContent = {user:'Вы', assistant:'Vibe', error:'Сообщение', info:'Контекст'}[role];
  message.append(name, content);
  log.append(message);
  $('dialog').scrollTop = $('dialog').scrollHeight;
  return message;
}

function busy(value) {
  active = value;
  for (const id of ['models','reset','allowTools','prompt']) $(id).disabled = !!active;
  $('mic').hidden = !!active;
  for (const btn of $('connect').querySelectorAll('button')) btn.disabled = !!active;
  $('send').querySelector('use').setAttribute('href', active ? '#stop' : '#arrow');
  $('send').ariaLabel = $('send').title = active ? 'Остановить' : 'Отправить';
  $('summarize').disabled = !!active || history.length < 4 || !ready;
  $('ctxInfo').textContent = history.length ? 'Контекст чата ≈ ' + estimate(history) + ' ток.' : 'Контекст пуст';
}

function notice(text, action, callback) {
  const box = $('connect');
  box.hidden = false;
  box.replaceChildren(text);
  if (action) {
    const button = document.createElement('button');
    button.textContent = action;
    button.onclick = callback;
    box.append(' ', button);
  }
  return box;
}

async function pull() {
  ready = false;
  const controller = new AbortController();
  const box = notice('Начинаю загрузку…', 'Отмена', () => controller.abort());
  try {
    const response = await api('pull', {model:MODEL, stream:true}, controller.signal);
    let buffer = '';
    for await (const chunk of response.body.pipeThrough(new TextDecoderStream())) {
      const lines = (buffer + chunk).split('\n');
      buffer = lines.pop();
      for (const line of lines) {
        if (!line) continue;
        const event = JSON.parse(line);
        if (event.error) throw Error(event.error);
        box.firstChild.textContent = 'Загрузка ' + MODEL + (event.total ?
          ' · ' + Math.floor(100 * (event.completed || 0) / event.total) + '%' : '…');
      }
    }
    await connect();
  } catch (e) {
    if (controller.signal.aborted) return connect();
    notice('Выполните в терминале ollama pull ' + MODEL + '. ' + e.message, 'Проверить', connect);
  }
}

async function connect() {
  ready = false;
  $('dot').className = '';
  try {
    const response = await api('tags', null, AbortSignal.timeout(6000));
    const {models:list} = await response.json();
    const names = list.map(m => m.name).filter(name => !/(:cloud|-cloud)$/.test(name));
    if (!names.length) {
      models.replaceChildren(new Option('Нет модели', ''));
      notice('Для первого запуска нужна локальная модель.', 'Скачать ' + MODEL + ' (1,4 ГБ)', pull);
      return;
    }
    models.replaceChildren(...names.map(name => new Option(name, name)));
    models.value = names.includes(MODEL) ? MODEL : names.find(n => n.startsWith('qwen3:')) || names[0];
    $('dot').className = 'ok';
    if (names.includes(MODEL)) {
      $('connect').hidden = true;
    } else {
      notice('Для примеров рекомендуем Qwen3. Вы также можете выбрать установленную модель с поддержкой tools.',
        'Скачать ' + MODEL + ' (1,4 ГБ)', pull);
    }
    ready = true;
    busy(null);
  } catch {
    models.replaceChildren(new Option('Нет связи', ''));
    const link = document.createElement('a');
    link.href = 'https://ollama.com/download';
    link.target = '_blank';
    link.rel = 'noopener';
    link.textContent = 'Установите Ollama';
    notice(' и запустите её на этом компьютере. ', 'Проверить', connect).prepend(link);
  }
}

async function send(question) {
  if (active) return active.abort();
  if (!question) return prompt.focus();
  if (!ready) {
    prompt.value = question;
    $('connect').scrollIntoView({block:'nearest'});
    return;
  }
  const controller = new AbortController();
  busy(controller);
  events = [];
  renderSteps();
  prompt.value = '';
  say('user', question);
  const pending = say('assistant','Подключаюсь к Ollama…');
  const start = Date.now();
  const limit = 120;
  const timer = setTimeout(() => controller.abort(new DOMException('Timeout', 'TimeoutError')), limit * 1000);
  let diagnostic = '';
  const tick = setInterval(async () => {
    const elapsed = Math.floor((Date.now() - start) / 1000);
    const step = events.at(-1)?.type === 'repeat' ? 'Жду ответ после инструмента' : 'Жду ответ Ollama';
    pending.lastChild.textContent = step + ' · ' + models.value + ' · ' + elapsed + ' с из ' + limit + diagnostic;
    if (elapsed < 5 || elapsed % 10 !== 5) return;
    try {
      const response = await api('ps', null, AbortSignal.timeout(3000));
      const {models:list} = await response.json();
      diagnostic = list.some(m => m.name === models.value) ?
        '\nМодель в памяти.' : '\nМодели пока нет в памяти. При первом запуске загрузка может занять время.';
    } catch {
      diagnostic = '\nНе удалось проверить состояние Ollama. Выполните ollama ps в терминале.';
    }
  }, 1000);
  try {
    if (!system) {
      const res = await fetch('system.md', {signal:controller.signal});
      if (!res.ok) throw Error('Не удалось прочитать system.md');
      system = (await res.text()).trim();
    }
    const answer = await runAgent({model:models.value, system, history, question,
      allowed:$('allowTools').checked, signal:controller.signal, log:record});
    history.push({role:'user', content:question}, {role:'assistant', content:answer});
    pending.remove();
    say('assistant', answer);
  } catch (e) {
    pending.remove();
    const content = controller.signal.reason?.name === 'TimeoutError' ?
      'За ' + limit + ' с ответ не получен.' + diagnostic + '\nПроверьте модель в терминале командой ollama run ' + models.value + ' "Сколько будет 17*19?"' :
      controller.signal.aborted ? 'Запрос отменён.' :
      e.message === 'Failed to fetch' ? 'Проверьте, запущена ли Ollama, и обновите страницу.' : e.message;
    record('error', {content});
    say('error', content);
    prompt.value = question;
  } finally {
    clearTimeout(timer);
    clearInterval(tick);
    busy(null);
    prompt.focus({preventScroll:true});
  }
}

$('composer').onsubmit = e => {
  e.preventDefault();
  send(prompt.value.trim());
};
prompt.onkeydown = e => {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    $('composer').requestSubmit();
  }
};
for (const button of document.querySelectorAll('[data-example]')) {
  button.onclick = () => {
    const question = examples[button.dataset.example];
    send($('allowTools').checked ? question : question.split(' Используй')[0]);
  };
}
$('reset').onclick = () => {
  history = [];
  events = [];
  log.replaceChildren();
  $('welcome').hidden = false;
  prompt.value = '';
  busy(null);
  status('Ожидание запроса');
  renderSteps();
};
$('download').onclick = () => {
  const url = URL.createObjectURL(new Blob([JSON.stringify(events,null,2)], {type:'application/json'}));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'vibe-log.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};
$('summarize').onclick = async () => {
  const controller = new AbortController();
  busy(controller);
  const pending = say('info', 'Сжимаю историю…');
  try {
    const shorter = await summarize(history, models.value, controller.signal);
    if (estimate(shorter) < estimate(history)) {
      history = shorter;
      say('info', history[0].content);
    } else say('info', 'Резюме получилось длиннее. Исходная история сохранена.');
  } catch (e) {
    say('error', controller.signal.aborted ? 'Сжатие отменено.' : e.message);
  } finally {
    pending.remove();
    busy(null);
  }
};
setupVoice($('mic'), prompt, text => say('error', text));
renderSteps();
connect();
