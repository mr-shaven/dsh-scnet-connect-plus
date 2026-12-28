#!/usr/bin/env node
// 离线回归：账号密码登录、控制台 API Key、compat 对齐
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildModel } from '../lib/scnet-models.js';
import { createLoginManager } from '../lib/scnet-login.js';

const dirs = [];
function tempHome() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scnet-auth-'));
  dirs.push(dir);
  return dir;
}
function json(body, init = {}) {
  return new Response(JSON.stringify(body), { status: 200, ...init, headers: { 'content-type': 'application/json', ...(init.headers || {}) } });
}

const realFetch = globalThis.fetch;
let mode = 'normal';
const setMode = (m) => { mode = m; };
globalThis.fetch = async (input, init = {}) => {
  const url = String(input);
  const body = String(init.body ?? '');
  if (url.endsWith('/api/llm/v1/models')) {
    if (mode === 'bad-key') return json({ error: 'Authentication Failed' }, { status: 401 });
    return json({ data: [{ id: 'SCNet-Max' }] });
  }
  if (url.includes('/sso/auth/login.action')) {
    const p = new URLSearchParams(body);
    if (p.get('mode') === '0') {
      assert.equal(p.get('userName'), 'passuser');
      assert.equal(p.get('encrypted'), 'true');
      // 密码必须是 RSA 加密后的 base64，绝不能是明文
      const enc = p.get('password') || '';
      assert.notEqual(enc, 'secret');
      assert.ok(enc.length > 40 && /^[A-Za-z0-9+/=]+$/.test(enc), 'password should be RSA-encrypted base64');
      if (mode === 'bad-password') return json({ code: '401', msg: 'Username or password is incorrect' });
      return json({ code: '0', data: '/ac/api/auth/loginSsoRedirect.action?ticket=t-9' });
    }
    throw new Error('unexpected sso mode: ' + p.get('mode'));
  }
  if (url.includes('/ac/api/auth/loginSsoRedirect.action')) {
    const headers = new Headers();
    headers.append('set-cookie', 'jsessionid=js-9; Path=/');
    headers.append('set-cookie', 'Token=tok-9; Path=/');
    return new Response('', { status: 200, headers });
  }
  if (url.includes('/acx/user/users/current-user-info')) {
    return json({ code: '0', data: { id: 9, userName: 'passuser', mobilephoneNum: '139****0009' } });
  }
  if (url.includes('/acx/llm/api-key/createActivityApiKey')) {
    return json({ code: '0', data: { apiKey: 'sk-password-derived-99999', baseUrl: 'https://api.scnet.cn/api/llm/v1' } });
  }
  if (url.includes('/acx/user/users/logout')) return json({ code: '0' });
  throw new Error(`unexpected request: ${url}`);
};

let failed = 0;
function check(label, actual, expected) {
  const ok = Object.is(actual, expected);
  console.log(`  ${ok ? '✓' : '✗'} ${label}`);
  if (!ok) { failed += 1; console.log(`    expected ${expected}, got ${actual}`); }
}

try {
  console.log('1. compat 对齐 DSH 内置 pi-ai 1.11.0');
  const m = buildModel({ baseUrl: 'https://api.scnet.cn/api/llm/v1' });
  check('maxTokensField=max_tokens', m.compat.maxTokensField, 'max_tokens');
  check('supportsStrictMode=false', m.compat.supportsStrictMode, false);
  check('不声明 supportsReasoningEffort', 'supportsReasoningEffort' in m.compat, false);
  check('off→none 仍在 thinkingLevelMap', m.thinkingLevelMap.off, 'none');

  console.log('\n2. 账号密码登录');
  const home = tempHome();
  const login = createLoginManager({ env: { DSH_HOME: home } });
  setMode('bad-password');
  const bad = await login.loginWithPassword({ username: 'passuser', password: 'wrong' });
  check('错误密码返回 ok=false', bad.ok, false);
  check('中文错误提示', bad.error, '账号或密码不正确');
  setMode('normal');
  const good = await login.loginWithPassword({ username: 'passuser', password: 'secret' });
  check('正确密码登录成功', good.ok, true);
  check('当前 key 为活动 key', login.currentKey(), 'sk-password-derived-99999');
  check('maskedKey 不泄漏明文', login.snapshot().maskedKey.includes('99999'), false);
  check('via=password', good.via, 'password');
  check('会话文件 0600', (fs.statSync(path.join(home, 'scnet-connect-plus-session.json')).mode & 0o777), 0o600);

  console.log('\n3. 控制台 API Key');
  const badKey = await login.setApiKey('not-a-key');
  check('非 sk- 拒绝', badKey.ok, false);
  setMode('bad-key');
  const invalidKey = await login.setApiKey('sk-console-1234567890');
  check('无效 Key 保存前被网关拒绝', invalidKey.ok, false);
  check('无效 Key 不落盘', login.snapshot().apiKeyConfigured, false);
  setMode('normal');
  const setKey = await login.setApiKey('sk-console-1234567890');
  check('有效 sk- 校验通过并保存', setKey.ok, true);
  check('保存后返回 probe.ok', setKey.probe.ok, true);
  check('快照标注 apiKeyConfigured', login.snapshot().apiKeyConfigured, true);
  check('会话账号池 key 仍优先', login.currentKey(), 'sk-password-derived-99999');
  check('API Key 文件 0600', (fs.statSync(path.join(home, 'scnet-connect-plus-api-key.json')).mode & 0o777), 0o600);
  const cleared = await login.clearApiKey();
  check('清除 API Key 后标记消失', cleared.apiKeyConfigured, false);
  check('清除后账号池 key 不受影响', login.currentKey(), 'sk-password-derived-99999');

  // 无账号池时 API Key 作为唯一凭据
  const home2 = tempHome();
  const login2 = createLoginManager({ env: { DSH_HOME: home2 } });
  await login2.setApiKey('sk-only-key-123456');
  check('纯 API Key 时 currentKey 生效', login2.currentKey(), 'sk-only-key-123456');
} finally {
  globalThis.fetch = realFetch;
  for (const dir of dirs) fs.rmSync(dir, { recursive: true, force: true });
}
console.log(failed === 0 ? '\n结论：全部通过' : `\n结论：${failed} 项失败`);
process.exitCode = failed === 0 ? 0 : 1;
