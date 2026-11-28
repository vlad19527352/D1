#!/usr/bin/env node
/**
 * Собирает приложение и раскладывает готовые файлы в корень репозитория,
 * чтобы сайт можно было проверить локально так же, как он публикуется на GitHub Pages.
 *
 * Использование: node .koda/skills/science-writer-app/scripts/build-and-publish.cjs
 * Ничего не коммитит и не пушит.
 */
const { execSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const repoRoot = process.cwd();
const appDir = path.join(repoRoot, 'app');
const distDir = path.join(appDir, 'dist');

function fail(message) {
  console.error(`FAIL: ${message}`);
  process.exit(1);
}

if (!fs.existsSync(path.join(appDir, 'package.json'))) {
  fail(`не найден ${path.join(appDir, 'package.json')} — запускайте из корня репозитория Д1`);
}

try {
  execSync('npm run build:pages', { cwd: appDir, stdio: 'pipe' });
} catch (error) {
  const output = [error.stdout, error.stderr].filter(Boolean).map(String).join('\n');
  console.error(`FAIL: сборка упала\n${output.split('\n').slice(-25).join('\n')}`);
  process.exit(1);
}

if (!fs.existsSync(path.join(distDir, 'index.html'))) {
  fail('после сборки нет app/dist/index.html');
}

const rootAssets = path.join(repoRoot, 'assets');
fs.rmSync(rootAssets, { recursive: true, force: true });
fs.copyFileSync(path.join(distDir, 'index.html'), path.join(repoRoot, 'index.html'));
fs.cpSync(path.join(distDir, 'assets'), rootAssets, { recursive: true });
fs.writeFileSync(path.join(repoRoot, '.nojekyll'), '');

const html = fs.readFileSync(path.join(repoRoot, 'index.html'), 'utf8');
const hasBase = html.includes('/D1/assets/');
const files = fs.readdirSync(rootAssets);

console.log(`OK: сборка разложена в корень (${files.length} файлов в assets/)`);
console.log(`base=/D1/: ${hasBase ? 'да' : 'НЕТ — проверьте vite build --base=/D1/'}`);
console.log('Проверка локально: npx serve . (или любой статик-сервер), затем открыть /D1/');