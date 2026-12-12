export type Ball = {
	x: number; y: number;
	vx: number; vy: number;
	r: number; target: number;
};
type Point = { x: number; y: number };
const clamp = (x: number, min: number, max: number) => Math.min(max, Math.max(min, x));

// Allocate area, not diameter, by absolute return. A small base area keeps
// near-flat stocks reachable. Limit outliers on narrow screens.
export function radii(moves: number[], width: number, height: number) {
	const unit = Math.sqrt(width * height / (Math.PI * moves.length));
	const limit = Math.min(unit * 1.65, Math.min(width, height) * .22);
	const mean = moves.reduce((sum, value) => sum + Math.abs(value), 0) / moves.length;
	const weights = moves.map(value => Math.sqrt(.13 + Math.abs(value) / (mean || 1)));
	const fill = Math.min(width, height) < 520 ? .565 : .575;
	const floor = Math.min(18.5, unit * .47);
	const size = (weight: number, scale: number) => clamp(weight * unit * scale, floor, limit);
	let low = 0, high = 3;
	for (let iteration = 0; iteration < 14; iteration++) {
		const scale = (low + high) / 2;
		const area = weights.reduce((sum, w) => sum + size(w, scale) ** 2, 0);
		if (area > fill * unit ** 2 * moves.length) high = scale;
		else low = scale;
	}
	return weights.map(w => size(w, low));
}

export class Field {
	balls: Ball[] = [];
	width = 0;
	height = 0;
	held?: Ball;
	private gap = 0;
	private time = 0;

	resize(width: number, height: number, moves: number[]) {
		const sizes = radii(moves, width, height);
		const oldWidth = this.width, oldHeight = this.height;
		this.width = width;
		this.height = height;
		this.gap = clamp(Math.min(width, height) * .008, 2, 8);
		if (!this.balls.length) {
			this.seed(sizes);
		} else {
			this.balls.forEach((b, i) => {
				b.x *= width / oldWidth;
				b.y *= height / oldHeight;
				b.target = sizes[i];
				if (oldWidth !== width || oldHeight !== height) b.r = b.target;
			});
		}
		if (oldWidth !== width || oldHeight !== height) this.settle();
	}

	// Place large circles first. Sample the available space, leaving no
	// permanent anchors, lanes or force toward the centre.
	private seed(sizes: number[]) {
		let seed = 810;
		const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
		const placed: Ball[] = [];
		for (const i of sizes.map((_, i) => i).sort((a, b) => sizes[b] - sizes[a])) {
			const r = sizes[i];
			let best = -Infinity;
			const b = { x: 0, y: 0, vx: 0, vy: 0, r, target: r };
			for (let k = 0; k < 120; k++) {
				const x = r + random() * (this.width - 2 * r);
				const y = r + random() * (this.height - 2 * r);
				let space = Math.min(x, y, this.width - x, this.height - y) - r;
				for (const p of placed) space = Math.min(space, Math.hypot(p.x - x, p.y - y) - p.r - r);
				if (space > best) { b.x = x; b.y = y; best = space; }
				if (space > r * .28) break;
			}
			this.balls[i] = b;
			placed.push(b);
		}
	}

	settle() {
		for (const b of this.balls) b.r = b.target;
		for (let i = 0; i < 160; i++) if (this.resolve() < .1) break;
	}

	step(dt: number, pointer?: Point, drift = true) {
		const held = this.held;
		// Sweep a grabbed ball through its neighbours even on fast pointer moves.
		const travel = pointer && held ? Math.hypot(pointer.x - held.x, pointer.y - held.y) : 0;
		const steps = Math.min(32, Math.max(1, Math.ceil(travel / 12), Math.ceil(dt * 90)));
		const delta = dt / steps;
		const resize = 1 - Math.exp(-delta * 11);
		const drag = 1 - Math.exp(-delta * 2.6);
		const speed = drift ? Math.min(13, this.width * .017) : 0;
		for (let n = steps; n > 0; n--) {
			this.time += delta;
			for (const [i, b] of this.balls.entries()) {
				b.r += (b.target - b.r) * resize;
				if (b === held && pointer) {
					b.x += (pointer.x - b.x) / n;
					b.y += (pointer.y - b.y) / n;
				} else {
					const angle = i * 2.4 + this.time * (i % 2 ? .34 : -.31) + Math.sin(this.time * .6 + i);
					b.vx += (speed * Math.cos(angle) - b.vx) * drag;
					b.vy += (speed * Math.sin(angle) - b.vy) * drag;
					b.x += b.vx * delta;
					b.y += b.vy * delta;
				}
				this.bound(b);
			}
			for (let pass = 0; pass < 5; pass++) if (this.resolve() < .1) break;
		}
	}

	private outside(b: Ball) {
		return b.x < b.r || b.y < b.r || b.x > this.width - b.r || b.y > this.height - b.r;
	}

	private bound(b: Ball) {
		const x = clamp(b.x, b.r, this.width - b.r);
		const y = clamp(b.y, b.r, this.height - b.r);
		if (x !== b.x) b.vx *= -.58;
		if (y !== b.y) b.vy *= -.58;
		b.x = x;
		b.y = y;
	}

	// A radial push into a corner can pin a neighbour behind the cursor.
	// Slide it to the closest intersection of the contact circle and a wall.
	private slide(ball: Ball, fixed: Ball, distance: number) {
		const edge = ball.r, right = this.width - edge, bottom = this.height - edge;
		let best = Infinity, x = ball.x, y = ball.y;
		const candidate = (cx: number, cy: number) => {
			if (cx < edge || cx > right || cy < edge || cy > bottom) return;
			const cost = (ball.x - cx) ** 2 + (ball.y - cy) ** 2;
			if (cost < best) { best = cost; x = cx; y = cy; }
		};
		for (const cx of [edge, right]) {
			const dy = Math.sqrt(distance ** 2 - (cx - fixed.x) ** 2);
			candidate(cx, fixed.y + dy);
			candidate(cx, fixed.y - dy);
		}
		for (const cy of [edge, bottom]) {
			const dx = Math.sqrt(distance ** 2 - (cy - fixed.y) ** 2);
			candidate(fixed.x + dx, cy);
			candidate(fixed.x - dx, cy);
		}
		ball.x = x;
		ball.y = y;
	}

	private resolve() {
		let worst = 0;
		for (let i = 0; i < this.balls.length; i++) {
			const a = this.balls[i];
			for (let j = 0; j < i; j++) {
				const b = this.balls[j];
				const dx = b.x - a.x, dy = b.y - a.y;
				const min = a.r + b.r + this.gap;
				const squared = dx * dx + dy * dy;
				if (squared >= min * min) continue;
				const distance = Math.sqrt(squared);
				const nx = distance ? dx / distance : 1;
				const ny = distance ? dy / distance : 0;
				const overlap = min - distance;
				worst = Math.max(worst, overlap);
				const share = a === this.held ? 0 : b === this.held ? 1 : b.r / (a.r + b.r);
				const impulse = Math.max(0, (a.vx - b.vx) * nx + (a.vy - b.vy) * ny) * 1.6;
				a.x -= nx * overlap * share;
				a.y -= ny * overlap * share;
				b.x += nx * overlap * (1 - share);
				b.y += ny * overlap * (1 - share);
				a.vx -= nx * impulse * share;
				a.vy -= ny * impulse * share;
				b.vx += nx * impulse * (1 - share);
				b.vy += ny * impulse * (1 - share);
				if (this.held === a && this.outside(b)) this.slide(b, a, min);
				if (this.held === b && this.outside(a)) this.slide(a, b, min);
				this.bound(a);
				this.bound(b);
			}
		}
		return worst;
	}
}
