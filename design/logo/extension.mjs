// The icons the extension and the page need, from the chosen logo: the flat drawing up to 32 px, the real icon from 48.
//   node design/logo/extension.mjs <playwright-core folder> <chromium> [bento]
import { createRequire } from 'node:module'; import { mkdirSync, readFileSync } from 'node:fs'; import { fileURLToPath } from 'node:url';
const [core, executablePath, name = 'bento'] = process.argv.slice(2), { chromium } = createRequire(import.meta.url)(core), here = fileURLToPath(new URL('.', import.meta.url)), out = `${here}extension/`; mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath, args: ['--use-mock-keychain', '--password-store=basic'] });
const draw = async (file, type, size, path) => { const page = await browser.newPage({ viewport: { width: size, height: size } }); await page.setContent(`<style>*{margin:0}body{background:none}img{display:block;width:${size}px;height:${size}px}</style><img src="data:${type};base64,${readFileSync(`${here}${name}/${file}`).toString('base64')}">`); await page.locator('img').screenshot({ path, omitBackground: true }); await page.close(); };
for (const size of [16, 32]) await draw('small.svg', 'image/svg+xml', size, `${out}icon${size}.png`);
for (const size of [48, 128]) await draw('icon.png', 'image/png', size, `${out}icon${size}.png`);
await draw('small.svg', 'image/svg+xml', 32, `${here}../../web/logo/icon-32.png`); await browser.close();
