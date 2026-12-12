import { NAMES, type Market, type Quote } from './companies';

type Spark = {
	timestamp: number[];
	close: (number | null)[];
	chartPreviousClose: number;
};
type Feed = Record<string, Spark>;

const symbols = ['^NSEI', ...Object.keys(NAMES).map(symbol => symbol + '.NS')];
const valid = (value: number | null): value is number => value !== null && Number.isFinite(value) && value > 0;

async function fetchSeries(query: string): Promise<Feed> {
	// Spark accepts at most 20 symbols per request.
	const batches: Promise<Feed>[] = [];
	for (let i = 0; i < symbols.length; i += 20) {
		const list = symbols.slice(i, i + 20).map(encodeURIComponent).join(',');
		batches.push(fetch('https://query1.finance.yahoo.com/v8/finance/spark?symbols=' + list + '&' + query, {
			headers: { Accept: 'application/json', 'User-Agent': 'Mozilla/5.0' },
			signal: AbortSignal.timeout(9000),
		}).then(response => {
			if (!response.ok) throw new Error('Quotes unavailable (' + response.status + ')');
			return response.json() as Promise<Feed>;
		}));
	}
	return Object.assign({}, ...await Promise.all(batches));
}

const day = (seconds: number) => Math.floor((seconds + 19800) / 86400); // Exchange day in IST

export function combine(symbol: string, intraday: Spark, history: Spark, session: number): Quote {
	const prices = intraday.close.filter(valid);
	const price = prices.at(-1);
	if (!price || day(intraday.timestamp[0]) !== session) {
		throw new Error('Missing current quote for ' + symbol);
	}

	// Spark's intraday chartPreviousClose can lag by a session. Read the
	// last completed daily bar, excluding today's null or provisional bar.
	const dates: number[] = [];
	const closes: number[] = [];
	history.close.forEach((close, i) => {
		const date = day(history.timestamp[i]);
		if (valid(close) && date < session) {
			dates.push(date);
			closes.push(close);
		}
	});
	if (closes.length < 6 || !valid(history.chartPreviousClose)) throw new Error('Short history for ' + symbol);
	const previous = closes[closes.length - 1];
	const monthAgo = new Date(session * 86400000);
	monthAgo.setUTCMonth(monthAgo.getUTCMonth() - 1);
	if (monthAgo.getUTCDate() !== new Date(session * 86400000).getUTCDate()) monthAgo.setUTCDate(0);
	const start = dates.findLastIndex(d => d <= monthAgo.getTime() / 86400000);
	return {
		symbol, price,
		paths: {
			Day: [previous, ...prices],
			Week: [...closes.slice(-5), price],
			Month: [...closes.slice(Math.max(0, start)), price],
			Year: [history.chartPreviousClose, ...closes, price],
		},
	};
}

export async function fetchMarket(): Promise<Market> {
	const [current, history] = await Promise.all([
		fetchSeries('range=1d&interval=5m'),
		fetchSeries('range=1y&interval=1d'),
	]);
	const index = current['^NSEI'];
	const asOf = index.timestamp[index.close.findLastIndex(valid)];
	if (!asOf) throw new Error('Index timestamp missing');
	const quote = (key: string) => combine(key.replace(/\.NS$/, ''), current[key], history[key], day(asOf));
	return { asOf: asOf * 1000, index: quote('^NSEI'), stocks: symbols.slice(1).map(quote) };
}
