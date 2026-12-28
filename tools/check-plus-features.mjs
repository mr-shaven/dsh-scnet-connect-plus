#!/usr/bin/env node
// dsh-scnet-connect-plus 新增功能离线回归：
//   1. provider / 路由 / 存储文件名隔离，可与上游并存
//   2. compat 对齐 DSH 内置 pi-ai 1.11.0
//   3. API Key 连通性探测（200 / 401 / 网络错误）
//   4. 从上游导入会话与 API Key（不覆盖本插件数据、不删上游文件）
//   5. 账号密码登录 + 控制台 API Key 渠道

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { sessionFilePath } from '../lib/scnet-platform.js';
import { buildModel } from '../lib/scnet-models.js';
import { createLoginManager } from '../lib/scnet-login.js';

const dirs = [];
function tempHome() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scnet-plus-'));
  dirs.push(dir);
  return dir;
}
function json(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}
let failed = 0;
function check(label, actual, expected) {
  const ok = Object.is(actual, expected);
  console.log(`  ${ok ? '✓' : '✗'} ${label}`);
  if (!ok) { failed += 1; console.log(`    expected ${expected}, got ${actual}`); }
}

const realFetch = globalThis.fetch;
let probeMode = 'ok';
let pwdMode = 'ok';
globalThis.fetch = async (input, init = {}) => {
  const url = String(input);
  const body = String(init.body ?? '');
  if (url.endsWith('/api/llm/v1/models')) {
    if (probeMode === 'unauthorized') return json({ error: 'Authentication Failed' }, 401);
    if (probeMode === 'network') throw new TypeError('fetch failed');
    return json({ data: [{ id: 'SCNet-Max' }] });
  }
  if (url.includes('/ac/api/auth/loginDesktopClient.action')) {
    const p = new URLSearchParams(body);
    assert.equal(p.get('encrypted'), 'true');
    const enc = p.get('password') || '';
    assert.notEqual(enc, 'wrong');
    assert.notEqual(enc, 'secret');
    if (pwdMode === 'bad' || p.get('username') !== '18874450730' && p.get('username') !== 'passuser' || !/^[A-Za-z0-9+/=]{80,}$/.test(enc)) {
      return json({ code: '1014', msg: 'user not exits or password is not correct' });
    }
    const headers = new Headers();
    headers.append('set-cookie', 'jsessionid=js-9; Path=/');
    headers.append('set-cookie', 'Token=tok-9; Path=/');
    headers.append('content-type', 'application/json');
    return new Response(JSON.stringify({ code: '0', data: { 'X-Jwt-Access-Token': 'jwt-9', id: '9', userName: 'passuser' } }), { status: 200, headers });
  }
  if (url.includes('/acx/user/users/current-user-info')) {
    return json({ code: '0', data: { id: 9, userName: 'passuser' } });
  }
  if (url.includes('/acx/llm/api-key/createActivityApiKey')) {
    return json({ code: '0', data: { apiKey: 'sk-password-derived-99999', baseUrl: 'https://api.scnet.cn/api/llm/v1' } });
  }
  if (url.includes('/acx/user/users/logout')) return json({ code: '0' });
  throw new Error(`unexpected request: ${url}`);
};

try {
  console.log('1. 与上游并行安装的隔离标识');
  const entry = fs.readFileSync(new URL('../lib/index.js', import.meta.url), 'utf8');
  const manifest = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  check('name=dsh-scnet-connect-plus', manifest.name, 'dsh-scnet-connect-plus');
  check('provider=scnet-plus', /export const PROVIDER_ID = 'scnet-plus';/.test(entry), true);
  check('路由前缀', /export const ROUTE_PREFIX = '\/plugins\/dsh-scnet-connect-plus';/.test(entry), true);
  check('会话文件独立', path.basename(sessionFilePath({ DSH_HOME: '/tmp/x' })), 'scnet-connect-plus-session.json');

  console.log('\n2. compat 请求构造');
  const m = buildModel({ baseUrl: 'https://api.scnet.cn/api/llm/v1' });
  check('provider=scnet-plus', m.provider, 'scnet-plus');
  check('maxTokensField', m.compat.maxTokensField, 'max_tokens');
  check('supportsStrictMode=false', m.compat.supportsStrictMode, false);
  check('无 supportsReasoningEffort', 'supportsReasoningEffort' in m.compat, false);

  console.log('\n3. API Key 连通性探针');
  const home = tempHome();
  const login = createLoginManager({ env: { DSH_HOME: home } });
  check('有效 key', (await login.verifyApiKey('sk-good-12345')).ok, true);
  probeMode = 'unauthorized';
  const bad = await login.verifyApiKey('sk-bad-12345');
  check('401 判无效', bad.ok, false);
  check('401 状态码', bad.status, 401);
  probeMode = 'network';
  check('网络异常不抛', (await login.verifyApiKey('sk-any-12345')).ok, false);
  check('非 sk- 拒绝', (await login.verifyApiKey('oops')).ok, false);
  probeMode = 'ok';

  console.log('\n4. 从上游导入凭据');
  const upstreamSession = {
    version: 2,
    preferredAccountId: '100',
    accounts: [{
      id: '100', cookies: { jsessionid: 'js-100', Token: 'tok-100' },
      apiKey: 'sk-upstream-100', account: { userId: '100', userName: 'up' }, phase: 'authorized',
    }],
  };
  fs.writeFileSync(path.join(home, 'scnet-session.json'), JSON.stringify(upstreamSession), { mode: 0o600 });
  fs.writeFileSync(path.join(home, 'scnet-api-key.json'), JSON.stringify({ apiKey: 'sk-upstream-console' }), { mode: 0o600 });
  const imported = await login.importFromUpstream();
  check('导入成功', imported.ok, true);
  check('导入两类凭据', imported.imported.join(','), '登录会话,API Key');
  check('当前 key 来自上游会话', login.currentKey(), 'sk-upstream-100');
  check('上游文件仍在', fs.existsSync(path.join(home, 'scnet-session.json')), true);
  check('本插件文件 0600', (fs.statSync(path.join(home, 'scnet-connect-plus-session.json')).mode & 0o777), 0o600);
  const again = await login.importFromUpstream();
  check('二次导入幂等不覆盖', again.ok, false);

  console.log('\n5. 账号密码与控制台 API Key 渠道');
  pwdMode = 'bad';
  const badPwd = await login.loginWithPassword({ username: 'passuser', password: 'wrong' });
  check('错误密码拒绝', badPwd.ok, false);
  check('中文错误', badPwd.error, '账号或密码不正确');
  pwdMode = 'ok';
  const goodPwd = await login.loginWithPassword({ username: 'passuser', password: 'secret', setAsPreferred: true });
  check('密码登录成功', goodPwd.ok, true);
  check('换到活动 key', login.currentKey(), 'sk-password-derived-99999');
  check('via=password', goodPwd.via, 'password');
  check('API Key 保存', (await login.setApiKey('sk-console-12345')).ok, true);
  check('账号池 key 仍优先', login.currentKey(), 'sk-password-derived-99999');
  check('手工 API Key 已保存', login.apiKeyInfo()?.key, 'sk-console-12345');
  check('清除 API Key', (await login.clearApiKey()).apiKeyConfigured, false);

  console.log('\n6. 设置页侧边栏 UI 分支');
  const client = fs.readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8');
  check('卡片标题为 SCNet Connect Plus', client.includes("h('h3', { style: styles.title }, 'SCNet Connect Plus')"), true);
  check('设置菜单标签为 SCNet Connect Plus', /SETTINGS_LABEL = 'SCNet Connect Plus'/.test(client), true);
  check('设置菜单 id 独立', /SECTION_ID = 'scnet-connect-plus'/.test(client), true);
  check('账号+密码表单分支存在', /mode === 'password'/.test(client) && client.includes("'password-form'"), true);
  check('API Key 表单分支存在', /mode === 'apiKey'/.test(client) && client.includes("'api-key-form'"), true);
  check('三渠道标签按钮存在', client.includes("['sms', '手机号 + 短信']") && client.includes("['password', '账号 + 密码']") && client.includes("['apiKey', 'API Key']"), true);
  check('API Key 来源徽标', client.includes('控制台 API Key'), true);

  console.log('\n7. Token 用量监听（DSH 0.4 全局 waterfall）');
  const entrySource = fs.readFileSync(new URL('../lib/index.js', import.meta.url), 'utf8');
  check('llm/stream 监听带 global:true', /ctx\.on\?\.\(\s*'llm\/stream'[\s\S]{0,1800}?\{ global: true \}/.test(entrySource), true);
} finally {
  globalThis.fetch = realFetch;
  for (const dir of dirs) fs.rmSync(dir, { recursive: true, force: true });
}
console.log(failed === 0 ? '\n结论：全部通过' : `\n结论：${failed} 项失败`);
process.exitCode = failed === 0 ? 0 : 1;
