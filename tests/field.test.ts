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

test('sweeping a grabbed bubble gives the next bubble momentum before release', () => {
	const field = new Field();
	field.resize(800, 400, [1, 1]);
	const [a, b] = field.balls;
	Object.assign(a, { x: 120, y: 200, vx: 0, vy: 0 });
	Object.assign(b, { x: 350, y: 200, vx: 0, vy: 0 });
	field.held = a;
	for (let i = 1; i <= 12; i++) field.step(1 / 60, { x: 120 + i * 10, y: 200 });
	expect(b.vx).toBeGreaterThan(240);
	expect(Math.abs(b.vy)).toBeLessThan(10);
	expect(a.x).toBeGreaterThan(215);
	expect(a.x).toBeLessThan(240);
});

test('a glancing wall hit bounces, preserving lateral momentum', () => {
	const field = new Field();
	field.resize(800, 400, [1]);
	const ball = field.balls[0];
	Object.assign(ball, { x: ball.r + 1, y: 200, vx: -400, vy: 120 });
	field.step(1 / 60);
	expect(ball.vx).toBeGreaterThan(260);
	expect(ball.vy).toBeCloseTo(120, -1);
});

test('the same hand speed drives the same impact on standard and high-refresh displays', () => {
	for (const hz of [30, 60, 120, 144]) {
		const field = new Field();
		field.resize(1200, 600, [1]);
		const held = field.held = field.balls[0];
		held.x = 200;
		held.y = 250;
		for (let i = 1; i <= hz; i++) field.step(1 / hz, { x: 200 + 720 * i / hz, y: 250 });
		expect(Math.abs(held.vx - 720)).toBeLessThan(5);
	}
});

test('with drift off, a flick coasts to rest and does not restart the field', () => {
	const field = new Field();
	field.resize(800, 400, [1]);
	field.driftEnabled = false;
	const b = field.balls[0];
	b.x = 300;
	b.vx = 400;
	for (let i = 0; i < 60; i++) field.step(1 / 60);
	expect(b.x).toBeGreaterThan(340);
	expect(b.vx).toBeLessThan(2);
});

test('a fast near miss moves a neighbour without requiring an overlap', () => {
	const field = new Field();
	field.resize(800, 400, [1, 1]);
	field.driftEnabled = false;
	const [a, b] = field.balls;
	Object.assign(a, { x: 110, y: 200 });
	Object.assign(b, { x: 380, y: 200 });
	field.held = a;
	for (let i = 1; i <= 6; i++) field.step(1 / 60, { x: 110 + i * 10, y: 200 });
	expect(b.x - a.x).toBeGreaterThan(a.r + b.r + 20);
	expect(b.vx).toBeGreaterThan(10);
});

test('growth during a period change pushes the neighbour away', () => {
	const field = new Field();
	field.resize(1000, 500, Array(50).fill(1));
	field.balls = field.balls.slice(0, 2);
	field.driftEnabled = false;
	const [a, b] = field.balls;
	Object.assign(a, { x: 300, y: 200, target: a.r * 1.6 });
	Object.assign(b, { x: 300 + a.r + b.r + 6, y: 200 });
	for (let i = 0; i < 8; i++) field.step(1 / 60);
	expect(b.vx).toBeGreaterThan(10);
	expect(a.vx).toBeLessThan(0);
});

function pair(r: number, s: number) {
	const field = new Field();
	field.resize(1200, 770, Array(50).fill(1));
	field.balls.length = 2;
	const [a, b] = field.balls;
	Object.assign(a, { r, target: r, x: 230, y: 230 });
	Object.assign(b, { r: s, target: s, x: s, y: s });
	return field;
}

test('a slow squeeze rolls the neighbour out of the corner without jumping either centre', () => {
	for (const [heldRadius, freeRadius] of [[95, 26], [26, 95]]) {
		const field = pair(heldRadius, freeRadius);
		field.driftEnabled = false;
		const [held, neighbour] = field.balls;
		field.held = held;
		let largestStep = 0, clearance = Infinity;
		for (let i = 1; i <= 180; i++) {
			const target = Math.max(heldRadius, 230 - i * 1.65);
			const before = field.balls.map(b => ({ x: b.x, y: b.y }));
			field.step(1 / 60, { x: target, y: target });
			field.balls.forEach((b, j) => {
				largestStep = Math.max(largestStep, Math.hypot(b.x - before[j].x, b.y - before[j].y));
			});
			clearance = Math.min(clearance, Math.hypot(held.x - neighbour.x, held.y - neighbour.y) - heldRadius - freeRadius);
		}
		expect(largestStep).toBeLessThan(12);
		expect(clearance).toBeGreaterThanOrEqual(0);
		expect(Math.hypot(held.x - heldRadius, held.y - heldRadius)).toBeLessThan(1);
	}
});

test('larger bubbles cruise slower, trail the same drag and carry momentum longer', () => {
	const measure = (radius: number) => {
		const field = pair(radius, 26);
		const b = field.balls[0];
		for (let i = 0; i < 120; i++) field.step(1 / 60);
		const cruise = Math.hypot(b.vx, b.vy);
		Object.assign(b, { x: 230, y: 230, vx: 0, vy: 0 });
		field.held = b;
		for (let i = 1; i <= 20; i++) field.step(1 / 60, { x: 230 + i * 5, y: 230 });
		const lag = 330 - b.x;
		field.held = undefined;
		b.vx = 300;
		for (let i = 0; i < 30; i++) field.step(1 / 60);
		return { cruise, lag, speed: Math.hypot(b.vx, b.vy) };
	};
	const big = measure(95), small = measure(26);
	expect(big.cruise).toBeLessThan(.65 * small.cruise);
	expect(big.lag).toBeGreaterThan(small.lag * 2);
	expect(big.speed).toBeGreaterThan(small.speed * 1.1);
});

test('a flick keeps the speed earned during the pull, with a softer launch for heavy stocks', () => {
	const launch = (radius: number) => {
		const field = pair(radius, 26);
		const held = field.held = field.balls[0];
		for (let i = 1; i <= 12; i++) field.step(.01, { x: 230 + 11.81 * i, y: 230 });
		const speed = held.vx;
		field.fling(held, { vx: 1181, vy: 0 }, 0, false);
		expect(held.vx).toBeGreaterThanOrEqual(speed);
		const start = held.x, initial = held.vx;
		field.held = undefined;
		for (let i = 0; i < 45; i++) field.step(1 / 60);
		expect(held.x - start).toBeGreaterThan(400);
		return initial;
	};
	expect(launch(115)).toBeLessThan(launch(26) * .8);
});

test('a released bubble moves nearby water and stretches before making contact', () => {
	const field = pair(95, 26);
	const [mover, small] = field.balls;
	field.driftEnabled = false;
	mover.vx = 650;
	Object.assign(small, { x: mover.x + 200, y: mover.y });
	for (let i = 0; i < 5; i++) field.step(1 / 60);
	expect(small.x - mover.x).toBeGreaterThan(small.r + mover.r + 20);
	expect(small.vx).toBeGreaterThan(10);
	expect(mover.u).toBeGreaterThan(.01);
});
