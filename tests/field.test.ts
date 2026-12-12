import { expect, test } from 'bun:test';
import { Field, radii } from '../src/field';
import { change, periods } from '../src/companies';
import market from '../src/snapshot.json';

test('a 2% move is visibly larger than a 0.2% move, even on a phone', () => {
	const [small, big, loss] = radii([.2, 2, -2, ...Array(47).fill(1)], 370, 699);
	expect(big).toBeGreaterThan(2 * small);
	expect(loss).toBe(big);
});

for (const [width, height] of [[370, 699], [1382, 767]]) {
	test('drag across all four corners without burying a neighbour at ' + width, () => {
		const field = new Field();
		for (const period of periods) {
			field.resize(width, height, market.stocks.map(stock => change(stock, period)));
			field.settle();
			const held = field.held = field.balls.reduce((a, b) => a.r > b.r ? a : b);
			for (const x of [0, width]) for (const y of [0, height]) {
				field.step(1/60, { x, y }, false);
				field.settle();
				expect(held.x).toBeCloseTo(x ? width - held.r : held.r);
				expect(held.y).toBeCloseTo(y ? height - held.r : held.r);
				for (const b of field.balls) {
					if (b !== held) expect(Math.hypot(b.x - held.x, b.y - held.y)).toBeGreaterThanOrEqual(b.r + held.r - 1);
				}
			}
			field.held = undefined;
			field.settle();
		}
	});
}
