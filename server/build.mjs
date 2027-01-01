// Copies only the app's own files to server/public. Nothing else in this folder can end up online by accident.
import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const out = `${root}server/public/`;
rmSync(out, { recursive: true, force: true });
mkdirSync(`${out}js`, { recursive: true });
for (const name of ['index.html', 'app.css', 'img', 'fonts', 'js/vendor']) cpSync(root + name, out + name, { recursive: true, filter: (from) => !from.endsWith('.DS_Store') });
const isServerOnly = (name) => /^(demo|actions|shapes)/.test(name);
for (const name of readdirSync(`${root}js`).filter((file) => file.endsWith('.js') && !isServerOnly(file))) cpSync(`${root}js/${name}`, `${out}js/${name}`);
writeFileSync(`${out}js/demo.js`, '// The real site has no sample parish.\nexport const demoEnabled = () => false;\nexport const demoApi = () => Promise.reject(new Error(\'no sample here\'));\n');
// All files are asked for at once. Otherwise each one is only found after the one before it, which takes seconds on a slow phone line.
const preload = readdirSync(`${out}js`).filter((name) => name.endsWith('.js') && name !== 'check.js').map((name) => `<link rel="modulepreload" href="./js/${name}">`).join('\n');
writeFileSync(`${out}index.html`, readFileSync(`${out}index.html`, 'utf8').replace('</head>', () => `${preload}\n</head>`));
writeFileSync(`${out}robots.txt`, 'User-agent: *\nDisallow: /\n');
writeFileSync(`${out}_headers`, `/*
  Content-Security-Policy: default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; media-src 'self' blob:; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'
  X-Content-Type-Options: nosniff
  Referrer-Policy: no-referrer
  Permissions-Policy: camera=(self), microphone=(), geolocation=()
  Strict-Transport-Security: max-age=31536000
  X-Robots-Tag: noindex
`);
