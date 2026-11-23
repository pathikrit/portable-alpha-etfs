// The ETFs that are listed on US exchanges, for the ticker field of the page: [[ticker, name], ...] in order by ticker.
// The source is the Nasdaq Trader symbol directory. Its two files cover all US exchanges, are replaced each day
// and need no key. The fields are described at https://www.nasdaqtrader.com/trader.aspx?id=symboldirdefs
const SOURCE = 'https://www.nasdaqtrader.com/dynamic/SymDir/';
const FILES = ['nasdaqlisted.txt', 'otherlisted.txt'];

// One file: a header line, then one line for each security with "|" between the fields,
// then a "File Creation Time" line. Returns the ETFs that are not test issues.
export function parseSymbolDirectory(text) {
  const [header, ...lines] = text.trim().split(/\r?\n/);
  const columns = header.split('|');
  // The ticker column is "Symbol" in nasdaqlisted.txt and "ACT Symbol" in otherlisted.txt.
  const ticker = Math.max(columns.indexOf('Symbol'), columns.indexOf('ACT Symbol'));
  const [name, etf, test] = ['Security Name', 'ETF', 'Test Issue'].map((column) => columns.indexOf(column));
  if ([ticker, name, etf, test].includes(-1)) throw new Error(`columns are not as expected: ${header}`);
  return lines
    .map((line) => line.split('|'))
    .filter((fields) => fields[etf] === 'Y' && fields[test] === 'N')
    .map((fields) => [fields[ticker], fields[name].trim()]);
}

export async function downloadTickers() {
  const lists = await Promise.all(FILES.map(async (file) => {
    const response = await fetch(SOURCE + file, { signal: AbortSignal.timeout(30000) });
    if (!response.ok) throw new Error(`${file}: HTTP ${response.status}`);
    return parseSymbolDirectory(await response.text());
  }));
  const tickers = [...new Map(lists.flat())].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  // There are about 5,800. A much smaller number means that the files are not what they were.
  if (tickers.length < 1000) throw new Error(`only ${tickers.length} ETFs in the symbol directory`);
  return tickers;
}
