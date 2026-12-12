import { fetchMarket } from '../src/quotes';

const market = await fetchMarket();
await Bun.write(new URL('../src/snapshot.json', import.meta.url), JSON.stringify(market) + '\n');
console.log(market.stocks.length, new Date(market.asOf).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }));
