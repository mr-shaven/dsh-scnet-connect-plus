#!/usr/bin/env node
// 回归：默认放开全部网关模型 + /status 不做串行平台校验
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const entry = fs.readFileSync(path.join(root, 'lib/index.js'), 'utf8');
const catalog = fs.readFileSync(path.join(root, 'lib/scnet-catalog.js'), 'utf8');
const client = fs.readFileSync(path.join(root, 'lib/client.js'), 'utf8');

let failed = 0;
function check(label, actual, expected) {
  const ok = Object.is(actual, expected);
  console.log(`  ${ok ? '✓' : '✗'} ${label}`);
  if (!ok) { failed += 1; console.log(`    expected ${expected}, got ${actual}`); }
}

console.log('1. 默认注册全部网关模型（含 GLM-5.3-Flash）');
check('Config freeOnly 默认 false', /freeOnly: z\s*\.boolean\(\)\s*\.default\(false\)/.test(entry), true);
check('options.freeOnly 默认 false', /freeOnly: config\?\.freeOnly === true/.test(entry), true);
check('catalog freeOnly 默认 false', /let freeOnly = options\.freeOnly === true;/.test(catalog), true);
check('客户端 freeOnly 默认 false', /const freeOnly = catalog\.freeOnly === true;/.test(client), true);
check('启动后台同步不再受 freeOnly 限制', /if \(catalog\.explicitIds\.length === 0 && !suspended && options\.verifyWithGateway\)/.test(entry), true);

console.log('\n2. /status 秒回（不在每次打开设置页时串行校验平台会话）');
const statusIdx = entry.indexOf("route(\n            '/status'");
assert.ok(statusIdx > 0);
const statusBlock = entry.slice(statusIdx, statusIdx + 1200);
check('/status 不调用 login.validate', statusBlock.includes('login.validate('), false);
check('/status 注释说明由 /validate 负责', statusBlock.includes('/validate'), true);

console.log('\n3. 模型目录能用缓存网关列表');
const cached = path.join(os.homedir(), '.dsh/scnet-connect-plus-gateway-models.json');
check('网关模型缓存存在', fs.existsSync(cached), true);

console.log(failed === 0 ? '\n结论：全部通过' : `\n结论：${failed} 项失败`);
process.exitCode = failed === 0 ? 0 : 1;
