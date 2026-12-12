export const NAMES: Record<string, string> = {
	ADANIENT: 'Adani Enterprises',
	ADANIPORTS: 'Adani Ports',
	APOLLOHOSP: 'Apollo Hospitals',
	ASIANPAINT: 'Asian Paints',
	AXISBANK: 'Axis Bank',
	'BAJAJ-AUTO': 'Bajaj Auto',
	BAJAJFINSV: 'Bajaj Finserv',
	BAJFINANCE: 'Bajaj Finance',
	BEL: 'Bharat Electronics',
	BHARTIARTL: 'Bharti Airtel',
	BSE: 'BSE',
	CIPLA: 'Cipla',
	COALINDIA: 'Coal India',
	DRREDDY: "Dr Reddy's",
	EICHERMOT: 'Eicher Motors',
	ETERNAL: 'Eternal',
	GRASIM: 'Grasim',
	HCLTECH: 'HCL Tech',
	HDFCBANK: 'HDFC Bank',
	HDFCLIFE: 'HDFC Life',
	HINDALCO: 'Hindalco',
	HINDUNILVR: 'Hindustan Unilever',
	ICICIBANK: 'ICICI Bank',
	INDIGO: 'IndiGo',
	INFY: 'Infosys',
	ITC: 'ITC',
	JIOFIN: 'Jio Financial',
	JSWSTEEL: 'JSW Steel',
	KOTAKBANK: 'Kotak Bank',
	LT: 'Larsen & Toubro',
	'M&M': 'Mahindra & Mahindra',
	MARUTI: 'Maruti Suzuki',
	MAXHEALTH: 'Max Healthcare',
	NESTLEIND: 'Nestle India',
	NTPC: 'NTPC',
	ONGC: 'ONGC',
	POWERGRID: 'Power Grid',
	RELIANCE: 'Reliance',
	SBILIFE: 'SBI Life',
	SBIN: 'SBI',
	SHRIRAMFIN: 'Shriram Finance',
	SUNPHARMA: 'Sun Pharma',
	TATACONSUM: 'Tata Consumer',
	TATASTEEL: 'Tata Steel',
	TCS: 'TCS',
	TECHM: 'Tech Mahindra',
	TITAN: 'Titan',
	TMPV: 'Tata Motors PV',
	TRENT: 'Trent',
	ULTRACEMCO: 'UltraTech Cement',
};

export const periods = ['Day', 'Week', 'Month', 'Year'] as const;
export type Period = typeof periods[number];
export type Quote = {
	symbol: string;
	price: number;
	paths: Record<Period, number[]>;
};
export type Market = { asOf: number; index: Quote; stocks: Quote[]; stale?: boolean };

export function change(quote: Quote, period: Period) {
	return Math.round(10000 * (quote.price / quote.paths[period][0] - 1)) / 100;
}

export function logo(symbol: string) {
	return './logos/' + symbol.replace(/[^A-Z0-9]/g, '_') + '.svg';
}
