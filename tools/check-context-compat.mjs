#!/usr/bin/env node
// 验证 adaptPiContext：把「新版 pi-ai transcript 形状」与「旧版 systemPrompt/tools 形状」
// 互相补齐，避免旧版 openai-completions（0.85.1）在收到 transcript 形状时静默丢掉
// system prompt 与全部 tools（2026-12-29 线上事故：GLM-5.3-Flash 永远不发 tool-call）。
import { adaptPiContext, withRetryFriendlyFetch, withSanitizedContext } from '../lib/scnet-fetch.js';

let failures = 0;
function expect(label, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  console.log(`  ${ok ? '✓' : '✗'} ${label}: ${JSON.stringify(actual)}${ok ? '' : ` (期望 ${JSON.stringify(expected)})`}`);
  if (!ok) failures += 1;
}

const toolA = { name: 'bash', description: 'run bash', parameters: { type: 'object', properties: {} } };
const toolB = { name: 'grep', description: 'grep', parameters: { type: 'object', properties: {} } };

console.log('1. transcript 形状（新版 adapter normalizeContext 之后）→ 补回 systemPrompt 与 tools');
{
  const transcript = {
    messages: [
      { role: 'system', content: 'SYSTEM PROMPT', toolsAdded: [toolA, toolB], timestamp: 0 },
      { role: 'user', content: [{ type: 'text', text: 'hello' }], timestamp: 1 },
    ],
  };
  const adapted = adaptPiContext(transcript);
  expect('补出 systemPrompt', adapted.systemPrompt, 'SYSTEM PROMPT');
  expect('补出 tools', adapted.tools.map((t) => t.name), ['bash', 'grep']);
  expect('消息原样保留（含 system 消息）', adapted.messages.length, 2);
  expect('system 消息未丢 toolsAdded', adapted.messages[0].toolsAdded.length, 2);

  // 第二次调用应识别为已补齐、返回同一引用（幂等）
  expect('幂等返回同一引用', adaptPiContext(adapted) === adapted, true);
}

console.log('2. system 消息含 content 块 + sections；toolsAdded/toolsRemoved 按顺序生效');
{
  const transcript = {
    messages: [
      {
        role: 'system',
        content: [{ type: 'text', text: 'head' }],
        sections: { role: 'section-text', bad: undefined, n: 3, off: null },
        toolsAdded: [toolA, toolB],
        timestamp: 0,
      },
      { role: 'user', content: [{ type: 'text', text: 'hi' }], timestamp: 1 },
      { role: 'system', content: 'later note', toolsRemoved: [{ name: 'bash' }], timestamp: 2 },
    ],
  };
  const adapted = adaptPiContext(transcript);
  expect('systemPrompt 合并 content + sections + 后续 system', adapted.systemPrompt, 'head\n\nsection-text\n\nlater note');
  expect('先加后删后剩 grep', adapted.tools.map((t) => t.name), ['grep']);
}

console.log('3. 旧形状（只有 systemPrompt + tools）→ 给新版 pi-ai 补前置 system 消息');
{
  const legacy = {
    systemPrompt: 'OLD STYLE',
    tools: [toolA],
    messages: [{ role: 'user', content: [{ type: 'text', text: 'hi' }], timestamp: 1 }],
  };
  const adapted = adaptPiContext(legacy);
  expect('保留 systemPrompt', adapted.systemPrompt, 'OLD STYLE');
  expect('保留 tools', adapted.tools.length, 1);
  expect('新增首条 system 消息', adapted.messages[0].role, 'system');
  expect('首条 system 内容为块', adapted.messages[0].content, [{ type: 'text', text: 'OLD STYLE' }]);
  expect('首条携带 toolsAdded', adapted.messages[0].toolsAdded.map((t) => t.name), ['bash']);
  expect('原有 user 消息顺延', adapted.messages[1].role, 'user');
}

console.log('4. 边界输入');
{
  const plain = { messages: [{ role: 'user', content: [{ type: 'text', text: 'x' }] }] };
  expect('无 system/tools 原样返回', adaptPiContext(plain) === plain, true);
  for (const weird of [undefined, null, {}, { messages: null }, { messages: 'x' }]) {
    expect('不抛异常', (() => { try { adaptPiContext(weird); return true; } catch { return false; } })(), true);
  }
}

console.log('5. withSanitizedContext / withRetryFriendlyFetch 传入适配后的 context');
{
  const transcript = {
    messages: [
      { role: 'system', content: 'SYS', sections: { ok: 'sec', broken: undefined }, toolsAdded: [toolA], timestamp: 0 },
      { role: 'user', content: [{ type: 'text', text: 'hi' }], timestamp: 1 },
    ],
  };
  let seen;
  const api = {
    stream: (model, context) => { seen = context; return 's'; },
    streamSimple: (model, context) => { seen = context; return 's'; },
  };
  const sanitized = withSanitizedContext(api);
  sanitized.streamSimple({}, transcript, {});
  expect('streamSimple：systemPrompt 补出', seen.systemPrompt, 'SYS\n\nsec');
  expect('streamSimple：tools 补出', seen.tools.length, 1);
  expect('streamSimple：sections 已净化', JSON.stringify(seen.messages[0].sections), '{"ok":"sec"}');
  sanitized.stream({}, transcript, {});
  expect('stream：systemPrompt 补出', seen.systemPrompt, 'SYS\n\nsec');
  expect('stream：tools 补出', seen.tools.length, 1);

  let seenFetch;
  let seenRetry;
  const api2 = {
    stream: (model, context, options) => { seenRetry = context; seenFetch = options?.fetch; return 's'; },
    streamSimple: (model, context, options) => { seenRetry = context; seenFetch = options?.fetch; return 's'; },
  };
  const injected = async () => new Response('{}');
  const retry = withRetryFriendlyFetch(api2, injected);
  retry.streamSimple({}, transcript, {});
  expect('retry 包装也补出 systemPrompt', seenRetry.systemPrompt, 'SYS\n\nsec');
  expect('retry 包装也补出 tools', seenRetry.tools.length, 1);
  expect('retry 包装注入 fetch', seenFetch === injected, true);
}

console.log(failures === 0 ? '\n结论：全部通过' : `\n结论：失败 ${failures} 项`);
process.exitCode = failures === 0 ? 0 : 1;
