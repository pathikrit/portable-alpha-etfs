// Builds _site/index.html: index.html with etf.json and the list of US ETFs written into its
// <script id="etfs"> and <script id="tickers"> blocks.
//   node build.mjs               build once
//   node build.mjs --offline     build once and download nothing (the tests use this)
//   node build.mjs --dev [port]  build, serve _site, and rebuild when index.html or etf.json changes
import { existsSync, mkdirSync, readFileSync, statSync, watch, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { downloadTickers } from './tickers.mjs';

const root = new URL('./', import.meta.url);
const out = new URL('_site/', root);

function fill(page, id, value) {
  const slot = new RegExp(`(<script id="${id}" type="application/json">)[\\s\\S]*?(</script>)`);
  if (!slot.test(page)) throw new Error(`index.html has no <script id="${id}" type="application/json"> block`);
  // "<" is escaped so that no name can end the script block.
  return page.replace(slot, (_, open, close) => open + JSON.stringify(value).replace(/</g, '\\u003c') + close);
}

// The list of US ETFs (see tickers.mjs) is downloaded at most once a day and kept in _site/tickers.json.
// A new checkout has no copy, so each CI build downloads it. If the download fails, the build uses the old copy,
// or no list: the ticker field then offers the funds of etf.json only.
const DAY = 24 * 60 * 60 * 1000;
async function loadTickers(offline) {
  const file = new URL('tickers.json', out);
  const saved = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
  if (offline || (saved && Date.now() - statSync(file).mtimeMs < DAY)) return saved || [];
  try {
    const tickers = await downloadTickers();
    mkdirSync(out, { recursive: true });
    writeFileSync(file, JSON.stringify(tickers));
    return tickers;
  } catch (error) {
    const message = `ETF tickers: the download failed (${error.message}). ${saved ? 'The build uses the old list.' : 'The build has no list.'}`;
    console.error(process.env.GITHUB_ACTIONS ? `::warning::${message}` : message);
    return saved || [];
  }
}

let last;

// Returns the number of funds, or null when the sources have not changed since the last build.
function build(tickers) {
  const page = readFileSync(new URL('index.html', root), 'utf8');
  const json = readFileSync(new URL('etf.json', root), 'utf8');
  if (page + json === last) return null;
  const etfs = JSON.parse(json);
  mkdirSync(out, { recursive: true });
  writeFileSync(new URL('index.html', out), fill(fill(page, 'etfs', etfs), 'tickers', tickers));
  writeFileSync(new URL('etf.json', out), json);
  last = page + json;
  return etfs.length;
}

const tickers = await loadTickers(process.argv.includes('--offline'));
const dev = process.argv.indexOf('--dev');
if (dev === -1) {
  console.log(`_site/index.html: ${build(tickers)} funds, ${tickers.length} tickers`);
} else {
  const port = Number(process.argv[dev + 1]) || 8000;
  const rebuild = () => {
    try {
      const funds = build(tickers);
      if (funds !== null) console.log(`${new Date().toLocaleTimeString()} built, ${funds} funds, ${tickers.length} tickers`);
    } catch (error) {
      console.error(`build failed: ${error.message}`);
    }
  };
  rebuild();
  let timer;
  // Watch the folder, not the two files: an editor that saves by rename would end a watch on the file.
  watch(root, (event, file) => {
    if (file !== 'index.html' && file !== 'etf.json') return;
    clearTimeout(timer);
    timer = setTimeout(rebuild, 50);
  });
  const types = { '/index.html': 'text/html; charset=utf-8', '/etf.json': 'application/json' };
  createServer((request, response) => {
    const path = new URL(request.url, 'http://localhost').pathname.replace(/\/$/, '/index.html');
    if (!types[path]) return response.writeHead(404).end('Not found');
    response.writeHead(200, { 'Content-Type': types[path], 'Cache-Control': 'no-store' });
    response.end(readFileSync(new URL(path.slice(1), out)));
  }).listen(port, () => console.log(`http://localhost:${port}/`));
}
