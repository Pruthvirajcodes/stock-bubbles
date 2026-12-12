export type Ball = {
	x: number; y: number;
	vx: number; vy: number;
	r: number; target: number; growth: number;
	u: number; v: number; du: number; dv: number;
	nx: number; ny: number; hit: number;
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

// A damped spring couples the centre to the point under the finger. Limit
// extension so even a fast sweep keeps the grabbed bubble under the pointer.
function pull(b: Ball, x: number, y: number, dt: number) {
	const frequency = 85;
	b.vx += ((x - b.x) * frequency - 1.6 * b.vx) * frequency * dt;
	b.vy += ((y - b.y) * frequency - 1.6 * b.vy) * frequency * dt;
	const lagX = x - b.x - b.vx * dt, lagY = y - b.y - b.vy * dt;
	const length = Math.hypot(lagX, lagY);
	const limit = Math.min(32, b.r * .6);
	const factor = length > limit ? limit / length : 1;
	b.x = x - lagX * factor;
	b.y = y - lagY * factor;
}

// u and v describe the same oval at 0° and 45°. Combining them lets two
// impacts ring through the rim independently without rotating the label.
function dent(b: Ball, nx: number, ny: number, speed: number) {
	if (speed < 55) return;
	if (speed / 450 > b.hit) {
		b.hit = Math.min(1, speed / 450);
		b.nx = nx;
		b.ny = ny;
	}
	const kick = Math.min(3.4, (speed - 45) * .007);
	b.du -= kick * (nx * nx - ny * ny);
	b.dv -= kick * (2 * nx * ny);
}

function wobble(b: Ball, dt: number, held: boolean) {
	b.hit *= Math.exp(-dt * 10);
	const frequency = clamp(32 - b.r * .1, 20, 30);
	const stretch = held ? .09 / (350 ** 2 + b.vx ** 2 + b.vy ** 2) : 0;
	const u = stretch * (b.vx ** 2 - b.vy ** 2);
	const v = stretch * 2 * b.vx * b.vy;
	b.du += ((u - b.u) * frequency - .65 * b.du) * frequency * dt;
	b.dv += ((v - b.v) * frequency - .65 * b.dv) * frequency * dt;
	b.u += b.du * dt;
	b.v += b.dv * dt;
	const amount = Math.hypot(b.u, b.v);
	if (amount > .12) { b.u *= .12 / amount; b.v *= .12 / amount; }
}

export class Field {
	balls: Ball[] = [];
	width = 0;
	height = 0;
	held?: Ball;
	private gap = 0;
	private time = 0;
	private lastTarget?: Point & { ball: Ball };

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
			const b = { x: 0, y: 0, vx: 0, vy: 0, r, target: r, growth: 0, u: 0, v: 0, du: 0, dv: 0, nx: 0, ny: 0, hit: 0 };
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
		for (const b of this.balls) { b.r = b.target; b.growth = 0; }
		for (let i = 0; i < 160; i++) if (this.resolve() < .1) break;
	}

	// Slow currents maintain a little motion after a throw has dissipated.
	// The direction comes from the last collision, never from a home position.
	driftEnabled = true;

	private drift(b: Ball, i: number, dt: number) {
		const speed = Math.hypot(b.vx, b.vy);
		const cruise = this.driftEnabled ? clamp(this.width * .035, 19, 37) * (1 + .23 * Math.sin(i * 17)) : 0;
		const angle = speed < .001 ? i * 2.4 : Math.atan2(b.vy, b.vx);
		// Curl of two travelling waves. Nearby bubbles turn together,
		// and a moving bubble keeps its inertia through the current.
		const k = 5 / Math.min(this.width, this.height);
		const a = (b.x + .7 * b.y) * k + this.time * .56;
		const c = (b.y - .6 * b.x) * k - this.time * .43;
		const flowX = .7 * Math.cos(a) + Math.cos(c);
		const flowY = -Math.cos(a) + .6 * Math.cos(c);
		const turn = (Math.cos(angle)*flowY - Math.sin(angle)*flowX) *
			dt * .85 * Math.min(1, cruise / (speed || 1));
		const damping = this.driftEnabled ? (speed > cruise ? 1.52 : 2.4) : 6;
		const next = cruise + (speed - cruise) * Math.exp(-dt * damping);
		b.vx = Math.cos(angle + turn) * next;
		b.vy = Math.sin(angle + turn) * next;
		b.x += b.vx * dt;
		b.y += b.vy * dt;
	}

	// A moving disc displaces fluid ahead and draws it back along the sides.
	// Taper the dipole to zero outside the immediate neighbourhood.
	private wake(b: Ball, held: Ball, dt: number) {
		const x = b.x - held.x, y = b.y - held.y;
		const d2 = x*x + y*y;
		const reach = 3 * held.r + b.r;
		if (d2 >= reach * reach || d2 < 1) return;
		const dot = (x * held.vx + y * held.vy) / d2;
		const fade = (reach - Math.sqrt(d2)) / (2 * held.r);
		const strength = dt * Math.min(1, 800 / (Math.hypot(held.vx, held.vy) || 1))
			* Math.min(1, 8 * held.r ** 2 / d2) * Math.min(1, fade ** 2);
		b.vx += (2 * x * dot - held.vx) * strength;
		b.vy += (2 * y * dot - held.vy) * strength;
	}

	step(dt: number, pointer?: Point, moving = true) {
		const held = this.held;
		// Interpolate the hand from its previous sample. Starting each frame
		// at the lagging bubble would inject extra speed on slower displays.
		const from = this.lastTarget?.ball === held ? this.lastTarget : held;
		const startX = from?.x ?? 0, startY = from?.y ?? 0;
		let dx = 0, dy = 0;
		if (held && pointer) {
			const x = clamp(pointer.x, held.r, this.width - held.r);
			const y = clamp(pointer.y, held.r, this.height - held.r);
			dx = x - startX;
			dy = y - startY;
			this.lastTarget = { ball: held, x, y };
		} else this.lastTarget = undefined;
		// Short steps keep the smallest bubbles from passing through one another.
		const steps = Math.min(100, Math.max(1, Math.ceil(Math.hypot(dx, dy) / 12), Math.ceil(dt * 180)));
		const delta = dt / steps;

		for (let n = 1; n <= steps; n++) {
			this.time += delta;
			for (const [i, b] of this.balls.entries()) {
				// Spring the radius as well as the rim. Expansion transfers
				// momentum through the contact normal below.
				b.growth += ((b.target - b.r) * 225 - 23 * b.growth) * delta;
				b.r += b.growth * delta;
				if (b === held && pointer) {
					const x = startX + dx * n / steps, y = startY + dy * n / steps;
					if (moving && delta) pull(b, x, y, delta);
					else { b.x = x; b.y = y; }
				} else if (moving) {
					if (held) this.wake(b, held, delta);
					this.drift(b, i, delta);
				}
				this.bound(b);
				if (moving) wobble(b, delta, b === held);
			}
			for (let pass = 0; pass < 5; pass++) if (this.resolve() < .1) break;
		}
	}

	freeze() {
		for (const b of this.balls) {
			b.vx = b.vy = b.u = b.v = b.du = b.dv = b.hit = 0;
		}
		this.settle();
	}

	private outside(b: Ball) {
		return b.x < b.r || b.y < b.r || b.x > this.width - b.r || b.y > this.height - b.r;
	}

	private bound(b: Ball) {
		const x = clamp(b.x, b.r, this.width - b.r);
		const y = clamp(b.y, b.r, this.height - b.r);
		if ((b.x - x) * b.vx > 0) {
			dent(b, Math.sign(b.vx), 0, Math.abs(b.vx));
			b.vx *= -.82;
		}
		if ((b.y - y) * b.vy > 0) {
			dent(b, 0, Math.sign(b.vy), Math.abs(b.vy));
			b.vy *= -.82;
		}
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
				// Mass follows area. A held bubble is driven by the hand, with
				// a speed limit on its push so a skipped frame can't launch the field.
				const driven = a === this.held || b === this.held;
				const share = a === this.held ? 0 : b === this.held ? 1 : b.r ** 2 / (a.r ** 2 + b.r ** 2);
				let va = a.vx * nx + a.vy * ny, vb = b.vx * nx + b.vy * ny;
				const cap = Math.min(700, this.width * 1.1);
				if (a === this.held) va = clamp(va, -cap, cap);
				if (b === this.held) vb = clamp(vb, -cap, cap);
				const expansion = Math.min(150, Math.max(0, a.growth + b.growth));
				const impact = Math.max(0, va - vb + expansion * .65);
				const impulse = impact * (driven ? 1.06 : 1.68);
				dent(a, nx, ny, impact * (driven ? 1 : .5 + share));
				dent(b, -nx, -ny, impact * (driven ? 1 : 1.5 - share));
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
