#!/usr/bin/env node
// 生成 DSH Discover 可用的 format-1 索引（site/index.json）
// 用法：node tools/build-market-index.mjs <40位commit SHA>
import fs from 'node:fs';
import path from 'node:path';

const commit = process.argv[2];
if (!/^[0-9a-f]{40}$/.test(commit || '')) {
  console.error('用法: node tools/build-market-index.mjs <40位 commit SHA>');
  process.exit(2);
}
const root = path.resolve(new URL('..', import.meta.url).pathname);
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const index = {
  format: 1,
  title: { en: 'SCNet Connect Plus', zh: 'SCNet Connect Plus 插件源' },
  description: { en: 'Personal DSH plugin index for dsh-scnet-connect-plus', zh: 'dsh-scnet-connect-plus 的个人插件索引源' },
  metadata: {
    categories: { 'developer-tools': { title: { en: 'Developer Tools', zh: '开发者工具' } } },
    labels: { scnet: { title: { en: 'SCNet', zh: '超算互联网' } } },
  },
  plugins: [{
    name: pkg.name,
    title: { en: 'SCNet Connect Plus', zh: '超算互联网 Connect Plus' },
    description: {
      en: 'SCNet provider for DSH with SMS/password/API Key login, pi-ai 1.11 compat fix, connectivity diagnostics and upstream session import.',
      zh: '把超算互联网 SCNet 接入 DSH：短信/账号密码/API Key 三渠道登录，修复工具调用兼容问题，含连通性诊断与上游会话导入。',
    },
    icon: 'icons/dsh-scnet-connect-plus.svg',
    author: 'mr-shaven (based on Phoeky/dsh-scnet-connect)',
    homepage: 'https://github.com/mr-shaven/dsh-scnet-connect-plus#readme',
    repository: { url: 'https://github.com/mr-shaven/dsh-scnet-connect-plus' },
    metadata: { category: 'developer-tools', labels: ['scnet'] },
    versions: [{
      version: pkg.version,
      publishTimestamp: Math.floor(Date.now() / 1000),
      source: { type: 'git', url: 'https://github.com/mr-shaven/dsh-scnet-connect-plus', commit },
      engines: pkg.engines,
    }],
  }],
};
const out = path.join(root, 'site', 'index.json');
fs.writeFileSync(out, JSON.stringify(index, null, 2) + '\n', 'utf8');
console.log('已生成', out, 'commit=', commit);
