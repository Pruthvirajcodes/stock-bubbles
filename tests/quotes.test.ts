import { expect, test } from 'bun:test';
import { combine } from '../src/quotes';

test('a stale previous-close field and null final candle do not shift the day or five-session return', () => {
	const session = 21000;
	const current = { chartPreviousClose: 105, timestamp: [session * 86400], close: [108] };
	const history = {
		chartPreviousClose: 99,
		timestamp: [8, 7, 6, 3, 2, 1, 0].map(d => (session - d) * 86400),
		close: [101, 102, 103, 104, 105, 106, null],
	};
	const { paths } = combine('TEST', current, history, session);
	expect(paths.Day).toEqual([106, 108]);
	expect(paths.Week).toEqual([102, 103, 104, 105, 106, 108]);
	expect(paths.Month.at(-1)).toBe(108);
	expect(paths.Year.at(-1)).toBe(108);
});
