#!/usr/bin/env node
// 回归：模型白名单勾选（会话模型选择器只显示勾选项）
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const entry = fs.readFileSync(path.join(root, 'lib/index.js'), 'utf8');
const catalog = fs.readFileSync(path.join(root, 'lib/scnet-catalog.js'), 'utf8');
const client = fs.readFileSync(path.join(root, 'lib/client.js'), 'utf8');
const { createModelCatalog } = await import('../lib/scnet-catalog.js');

let failed = 0;
function check(label, actual, expected) {
  const ok = Object.is(actual, expected);
  console.log(`  ${ok ? '✓' : '✗'} ${label}`);
  if (!ok) { failed += 1; console.log(`    expected ${expected}, got ${actual}`); }
}

console.log('1. 后端白名单 API 与持久化');
check('route /catalog/selected-models', entry.includes("route('/catalog/selected-models'"), true);
check('偏好 selectedModels 持久化', entry.includes('writePreferences({ selectedModels: selected })'), true);
check('status 暴露 selectedModels', entry.includes('selectedModels: catalog.selectedIds'), true);
check('status 暴露 availableModels', entry.includes('availableModels: catalog.availableModels()'), true);
check('catalog 提供 setSelectedIds', catalog.includes('setSelectedIds(ids)'), true);

console.log('\n2. 目录白名单过滤行为');
const cat = createModelCatalog({
  baseUrl: 'https://api.scnet.cn/api/llm/v1',
  resolveApiKey: () => '',
  verifyWithGateway: false,
  freeOnly: false,
  selectedIds: ['SCNet-Max', 'GLM-5.3-Flash'],
});
const snap = cat.snapshot();
const ids = snap.models.map((m) => m.id);
check('只保留勾选项', ids.length, 2);
check('含 GLM-5.3-Flash', ids.includes('GLM-5.3-Flash'), true);
check('含 SCNet-Max 兜底', ids.includes('SCNet-Max'), true);
cat.setSelectedIds([]);
check('取消全部勾选恢复全部模型', cat.models().length > 2, true);

console.log('\n3. 设置页勾选 UI');
check('勾选框渲染', client.includes("type: 'checkbox'"), true);
check('勾选接口调用', client.includes('LOGIN_PATHS.selectedModels'), true);
check('提示文案说明会话只显示勾选项', client.includes('会话模型选择器只展示已勾选项'), true);

console.log(failed === 0 ? '\n结论：全部通过' : `\n结论：${failed} 项失败`);
process.exitCode = failed === 0 ? 0 : 1;
