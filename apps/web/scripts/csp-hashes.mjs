// Sau `astro build`: tính SHA-256 của mọi <script> inline trong dist/**/*.html (Astro dùng script inline để khởi động
// island React) và thêm vào `script-src` của CSP trong dist/_headers. Không có bước này CSP chặn script inline và
// các island không chạy trên site thật (`astro preview` không áp _headers nên không thấy lỗi khi chạy cục bộ).
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const dist = fileURLToPath(new URL('../dist', import.meta.url));
const headersPath = join(dist, '_headers');

function htmlFiles(dir) {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return htmlFiles(p);
    return name.endsWith('.html') ? [p] : [];
  });
}

// Script inline = thẻ <script> không có thuộc tính src (kể cả type="module"); bỏ JSON/ld+json vì không thực thi.
const scriptRe = /<script(?![^>]*\bsrc=)([^>]*)>([\s\S]*?)<\/script>/gi;
const hashes = new Set();
for (const file of htmlFiles(dist)) {
  for (const [, attrs, body] of readFileSync(file, 'utf8').matchAll(scriptRe)) {
    if (/type=["']?application\/(ld\+)?json/i.test(attrs) || body.length === 0) continue;
    hashes.add(`'sha256-${createHash('sha256').update(body, 'utf8').digest('base64')}'`);
  }
}

const sorted = [...hashes].sort();
const headers = readFileSync(headersPath, 'utf8');
const marker = "script-src 'self' 'wasm-unsafe-eval'";
if (!headers.includes(marker)) {
  console.error(`csp-hashes: không tìm thấy "${marker}" trong dist/_headers`);
  process.exit(1);
}
writeFileSync(headersPath, headers.replace(marker, [marker, ...sorted].join(' ')));
console.log(`csp-hashes: thêm ${sorted.length} hash script inline vào CSP`);
