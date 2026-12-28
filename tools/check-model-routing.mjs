#!/usr/bin/env node
// 回归：多账号下按模型额度自动选号
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const entry = fs.readFileSync(path.join(root, 'lib/index.js'), 'utf8');
const benefits = fs.readFileSync(path.join(root, 'lib/scnet-benefits.js'), 'utf8');
const client = fs.readFileSync(path.join(root, 'lib/client.js'), 'utf8');

let failed = 0;
function check(label, actual, expected) {
  const ok = Object.is(actual, expected);
  console.log(`  ${ok ? '✓' : '✗'} ${label}`);
  if (!ok) { failed += 1; console.log(`    expected ${expected}, got ${actual}`); }
}

console.log('1. 按模型额度选号实现');
check('benefits 导出 resolveRouteForModel', benefits.includes('resolveRouteForModel,'), true);
check('按 activeList 模型余额过滤', benefits.includes('item.model.toLowerCase() === model.toLowerCase()'), true);
check('按最早到期优先选号', benefits.includes('a.modelExpiryMs - b.modelExpiryMs'), true);
check('无专属额度时回退常规路由', benefits.includes("reason: 'no-model-credit-fallback'"), true);
check('index 使用 resolveRouteForModel', entry.includes('benefits.resolveRouteForModel({'), true);
check('status 暴露 modelAccounts', entry.includes('modelAccounts: (() => {'), true);
check('guardModelStream 不对非 SCNet-Max 提前返回', /const guardModelStream = \(rawStream, modelId\) => \{\s*if \(typeof modelId !== 'string'\) return rawStream;/.test(entry), true);
check('GLM-5.3-Flash 不再使用提醒重试 hack', entry.includes('GLM_RETRY_NUDGE'), false);
const modelsSrc = fs.readFileSync(path.join(root, 'lib/scnet-models.js'), 'utf8');
check('GLM-5.3-Flash 上下文上限 200k', modelsSrc.includes("'glm-5.3-flash': 200_000"), true);

console.log('\n2. 设置页展示账号可用额度');
check('客户端读取 modelAccounts', client.includes('const modelAccounts = (data && data.modelAccounts) || {};'), true);
check('模型行显示「几个账号有额度」', client.includes('个账号有额度'), true);

console.log('\n3. 真实快照兼容性（离线读盘）');
const statusPath = path.join(process.env.HOME, '.dsh/scnet-connect-plus-status.desktop.json');
if (fs.existsSync(statusPath)) {
  const d = JSON.parse(fs.readFileSync(statusPath, 'utf8'));
  const accounts = d.benefits?.accounts || [];
  const glmAccounts = accounts.filter((a) =>
    (a.credits?.activeList || []).some((i) => i.model === 'GLM-5.3-Flash' && i.balance > 0),
  );
  console.log(`   快照账号数 ${accounts.length}，GLM-5.3-Flash 有额度账号 ${glmAccounts.length} 个`);
  check('快照中 GLM-5.3-Flash 至少有一个账号可用', glmAccounts.length > 0, true);
} else {
  console.log('   (无状态文件，跳过)');
}

console.log(failed === 0 ? '\n结论：全部通过' : `\n结论：${failed} 项失败`);
process.exitCode = failed === 0 ? 0 : 1;
