import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runAgent, MAX_STEPS} from '../js/agent-loop.js';
import {executeTool, runJs} from '../js/tools.js';

const call = (name, args) => ({function:{name, arguments:args}});
const calculation = call('run_js', {code:'17*19'});
const intent = {role:'assistant', content:'', tool_calls:[calculation]};
const answer = {role:'assistant', content:'323'};
const params = {model:'qwen3:1.7b', system:readFileSync(new URL('../system.md',import.meta.url),'utf8'),
  question:'Сколько будет 17*19? Используй инструмент run_js.', allowed:true};

test('арифметика, приоритеты, скобки и защита от исполнения кода', () => {
  assert.equal(runJs('17 * 19'),323);
  assert.equal(runJs('-(2+3) * 4 + 0.5'),-19.5);
  for (const bad of ['fetch("url")','1/0','1.2.3','2 +','2 3','this','', '1'.repeat(201)])
    assert.throws(() => runJs(bad));
});
test('подсчёт кириллицы и проверка разрешения', () => {
  const count = call('count_letter', {letter:'с',text:'миССисипи'});
  assert.equal(executeTool(count,true),'3');
  assert.match(executeTool(count,false),/denied/);
  assert.match(executeTool(call('bad',{}),true),/^ERROR/);
  assert.match(executeTool(call('course_note',{topic:'loop'}),true),/tool_calls/);
});
test('контракт Ollama и пять этапов', async () => {
  const requests = [], events = [];
  const result = await runAgent({...params, request:async payload =>
    requests.push(payload) === 1 ? intent : answer, log:type => events.push(type)});
  assert.equal(result,'323');
  assert.deepEqual(events,['request','intent','tool','repeat','answer']);
  assert.equal(requests[0].messages.length,2);
  assert.equal(requests[0].tools[0].function.name,'run_js');
  assert.deepEqual(requests[1].messages.slice(-2),[intent,{role:'tool',tool_name:'run_js',content:'323'}]);
});
test('при запрете инструмент возвращает ошибку в модель',async () => {
  await runAgent({...params,allowed:false, request:async ({messages}) => {
    if (messages.length === 2) return intent;
    assert.match(messages.at(-1).content,/denied/);
    return {role:'assistant',content:'Доступ отключён.'};
  }});
});
test('обычный чат не запрашивает инструменты и обходится одним запросом',async () => {
  const events = [];
  await runAgent({...params,allowed:false,request:async payload => {
    assert.equal(payload.tools,undefined);
    assert.doesNotMatch(payload.messages[0].content,/run_js/);
    return answer;
  },log:type => events.push(type)});
  assert.deepEqual(events,['request','answer']);
});
test('прямой ответ не создаёт фиктивный вызов',async () => {
  const events = [];
  await runAgent({...params,request:async () => answer,log:type=>events.push(type)});
  assert.deepEqual(events,['request','answer']);
});
test('зацикливание ограничено',async () => {
  let total = 0;
  await assert.rejects(runAgent({...params,request:async () => {total++;return intent;}}),/За 5/);
  assert.equal(total,MAX_STEPS);
});
test('живой вызов Qwen3 через Ollama',{skip:!process.argv.includes('--live')},async () => {
  const events = [];
  const result = await runAgent({...params,log:(type,data) => events.push({type,data})});
  assert.ok(events.some(e => e.type === 'intent' && e.data.tool_calls[0].function.name === 'run_js'));
  assert.ok(events.some(e => e.type === 'repeat' && e.data.messages.at(-1).content === '323'));
  assert.match(result,/323/);
});
