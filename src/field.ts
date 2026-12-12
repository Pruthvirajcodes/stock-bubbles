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

// The hand pulls through a damped spring. Let a heavy or blocked bubble
// trail the pointer instead of forcing it through the intervening space.
function pull(b: Ball, x: number, y: number, dt: number, size: number, handSpeed: number) {
	const frequency = 28 / size;
	b.vx += ((x - b.x) * frequency - 1.52 * b.vx) * frequency * dt;
	b.vy += ((y - b.y) * frequency - 1.52 * b.vy) * frequency * dt;
	const limit = Math.max(Math.min(handSpeed * 1.08, 1250), 530 / Math.sqrt(size));
	const speed = Math.hypot(b.vx, b.vy);
	if (speed > limit) {
		b.vx *= limit / speed;
		b.vy *= limit / speed;
	}
	b.x += b.vx * dt;
	b.y += b.vy * dt;
}

// u and v describe the same oval at 0° and 45°. Combining them lets two
// impacts ring through the rim independently without rotating the label.
function dent(b: Ball, nx: number, ny: number, speed: number) {
	if (speed <= 18) return;
	if (speed / 450 > b.hit) {
		b.hit = Math.min(1, speed / 450);
		b.nx = nx;
		b.ny = ny;
	}
	const kick = Math.min(3.8, ((speed - 18) / 140) ** 1.25 * 1.1);
	b.du -= kick * (nx * nx - ny * ny);
	b.dv -= kick * (2 * nx * ny);
}

function wobble(b: Ball, dt: number, held: boolean, size: number) {
	b.hit *= Math.exp(-dt * 5.2);
	const frequency = clamp(31 - b.r * .15, 14, 28);
	const stretch = (held ? .09 : .055 / Math.sqrt(size)) / (320 ** 2 + b.vx ** 2 + b.vy ** 2);
	const u = stretch * (b.vx ** 2 - b.vy ** 2);
	const v = stretch * 2 * b.vx * b.vy;
	b.du += ((u - b.u) * frequency - .32 * b.du) * frequency * dt;
	b.dv += ((v - b.v) * frequency - .32 * b.dv) * frequency * dt;
	b.u += b.du * dt;
	b.v += b.dv * dt;
	const amount = Math.hypot(b.u, b.v);
	if (amount > .15) { b.u *= .15 / amount; b.v *= .15 / amount; }
}

export class Field {
	balls: Ball[] = [];
	width = 0;
	height = 0;
	held?: Ball;
	private gap = 0;
	private unit = 1;
	private movers: Ball[] = [];
	private time = 0;
	private lastTarget?: Point & { ball: Ball };

	// Relative to the available area per stock, so the same stock feels
	// equally heavy on a phone and a desktop.
	private size(b: Ball) {
		return clamp(b.r / this.unit, .42, 1.4);
	}

	// Keep the velocity already built up in the spring. A blocked drag
	// contributes little extra momentum, even when the pointer moves fast.
	fling(b: Ball, hand: { vx: number; vy: number }, delay: number, reduced: boolean) {
		const weight = this.size(b) ** .35;
		const cap = reduced ? 400 : Math.min(1350, this.width * 2.1) / weight;
		const speed = Math.hypot(b.vx, b.vy);
		const handSpeed = Math.hypot(hand.vx, hand.vy);
		const scale = Math.min(.95 / weight, cap / (handSpeed || 1)) * Math.exp(-Math.max(0, delay) / 95);
		const follow = Math.min(1, (speed + 60) / (handSpeed || 1));
		const vx = b.vx + (hand.vx * scale - b.vx) * follow;
		const vy = b.vy + (hand.vy * scale - b.vy) * follow;
		const blended = Math.hypot(vx, vy);
		if (blended > speed) { b.vx = vx; b.vy = vy; }
		const limit = Math.min(1, cap / (Math.max(speed, blended) || 1));
		b.vx *= limit;
		b.vy *= limit;
	}

	resize(width: number, height: number, moves: number[]) {
		const sizes = radii(moves, width, height);
		const oldWidth = this.width, oldHeight = this.height;
		this.unit = Math.sqrt(width * height / (Math.PI * moves.length));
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
		if (this.held && this.lastTarget?.ball === this.held) {
			this.held.x = this.lastTarget.x;
			this.held.y = this.lastTarget.y;
		}
		for (const b of this.balls) { b.r = b.target; b.growth = 0; }
		for (let i = 0; i < 160; i++) if (this.resolve() < .1) break;
	}

	// Slow currents maintain a little motion after a throw has dissipated.
	// The direction comes from the last collision, never from a home position.
	driftEnabled = true;

	private drift(b: Ball, i: number, dt: number) {
		const speed = Math.hypot(b.vx, b.vy);
		const size = this.size(b);
		const cruise = this.driftEnabled ? clamp(this.width * .028, 15, 30) / (.38 + size) : 0;
		const angle = speed < .001 ? i * 2.4 : Math.atan2(b.vy, b.vx);
		// Curl of two travelling waves. Nearby bubbles turn together,
		// and a moving bubble keeps its inertia through the current.
		const k = 5 / Math.min(this.width, this.height);
		const a = (b.x + .7 * b.y) * k + this.time * .56;
		const c = (b.y - .6 * b.x) * k - this.time * .43;
		const flowX = .7 * Math.cos(a) + Math.cos(c);
		const flowY = -Math.cos(a) + .6 * Math.cos(c);
		const along = Math.cos(angle) * flowX + Math.sin(angle) * flowY;
		const swell = Math.sin(this.time * (.45 + .1 * (i % 5)) + i * 1.7);
		const localCruise = cruise * (1 + .38 * along + .16 * swell);
		const turn = (Math.cos(angle) * flowY - Math.sin(angle) * flowX) *
			dt * .95 / Math.sqrt(size) * Math.min(1, cruise / (speed || 1));
		// Large bubbles take more effort to start but coast longer. Extra
		// resistance at high speed keeps a hard throw under control.
		const drag = .35 + .32 / size + .00045 * Math.max(0, speed - localCruise);
		const damping = this.driftEnabled ? (speed > localCruise ? drag : 1.5) : 6;
		const next = localCruise + (speed - localCruise) * Math.exp(-dt * damping);
		b.vx = Math.cos(angle + turn) * next;
		b.vy = Math.sin(angle + turn) * next;
		b.x += b.vx * dt;
		b.y += b.vy * dt;
	}

	// A moving disc displaces fluid ahead and draws it back along the sides.
	// Taper the dipole to zero outside the immediate neighbourhood.
	private wake(b: Ball, source: Ball, dt: number) {
		const x = b.x - source.x, y = b.y - source.y;
		const d2 = x*x + y*y;
		const reach = 3 * source.r + b.r;
		if (d2 >= reach * reach || d2 < 1) return;
		const dot = (x * source.vx + y * source.vy) / d2;
		const fade = (reach - Math.sqrt(d2)) / (2 * source.r);
		const strength = dt * Math.min(2.2, source.r / b.r) * Math.min(1, 800 / (Math.hypot(source.vx, source.vy) || 1))
			* Math.min(1, 8 * source.r ** 2 / d2) * Math.min(1, fade ** 2);
		b.vx += (2 * x * dot - source.vx) * strength;
		b.vy += (2 * y * dot - source.vy) * strength;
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
		const handSpeed = dt ? Math.hypot(dx, dy) / dt : 0;

		for (let n = 1; n <= steps; n++) {
			this.time += delta;
			// A fast bubble continues displacing its neighbours after release.
			this.movers.length = 0;
			if (moving) {
				for (const b of this.balls) {
					if (b === held || b.vx ** 2 + b.vy ** 2 > 95 ** 2) this.movers.push(b);
				}
			}
			for (const [i, b] of this.balls.entries()) {
				// Spring the radius as well as the rim. Expansion transfers
				// momentum through the contact normal below.
				b.growth += ((b.target - b.r) * 225 - 23 * b.growth) * delta;
				b.r += b.growth * delta;
				if (b === held && pointer) {
					const x = startX + dx * n / steps, y = startY + dy * n / steps;
					if (delta) pull(b, x, y, delta, this.size(b), handSpeed);
				} else if (moving) {
					for (const source of this.movers) if (source !== b) this.wake(b, source, delta);
					this.drift(b, i, delta);
				}
				this.bound(b);
				if (moving) wobble(b, delta, b === held, this.size(b));
			}
			for (let pass = 0; pass < 5; pass++) if (this.resolve(pass === 0 ? delta : 0) < .1) break;
		}
	}

	freeze() {
		for (const b of this.balls) {
			b.vx = b.vy = b.u = b.v = b.du = b.dv = b.hit = 0;
		}
		this.settle();
	}

	private bound(b: Ball) {
		const x = clamp(b.x, b.r, this.width - b.r);
		const y = clamp(b.y, b.r, this.height - b.r);
		if ((b.x - x) * b.vx > 0) {
			dent(b, Math.sign(b.vx), 0, Math.abs(b.vx));
			b.vx *= -.88;
		}
		if ((b.y - y) * b.vy > 0) {
			dent(b, 0, Math.sign(b.vy), Math.abs(b.vy));
			b.vy *= -.88;
		}
		b.x = x;
		b.y = y;
	}

	// A radial push into a corner can pin a neighbour behind the cursor.
	// The wall absorbs the normal impulse while the neighbour rolls free.
	private slide(ball: Ball, held: Ball, distance: number, dt: number) {
		const goal = this.lastTarget?.ball === held ? this.lastTarget : held;
		const edge = ball.r, right = this.width - edge, bottom = this.height - edge;
		// Roll along the wall that blocks the contact normal. Moving away
		// from the hand's destination keeps the choice stable as the two
		// centres pass one another, even in a perfectly symmetric corner.
		const vertical = Math.min(ball.x - edge, right - ball.x) <= Math.min(ball.y - edge, bottom - ball.y);
		const wall = vertical ? (ball.x < this.width / 2 ? edge : right) : (ball.y < this.height / 2 ? edge : bottom);
		const offset = (vertical ? held.x : held.y) - wall;
		const side = vertical ? ball.y : ball.x;
		const centre = vertical ? held.y : held.x;
		const far = vertical ? bottom : right;
		const reach = Math.sqrt(Math.max(0, distance ** 2 - offset ** 2));
		const goalSide = vertical ? goal.y : goal.x;
		const forward = goalSide - distance < edge || (goalSide + distance <= far && side > goalSide);
		const dest = centre + (forward ? 1 : -1) * (reach + this.gap);
		const x = vertical ? wall : clamp(dest, edge, far);
		const y = vertical ? clamp(dest, edge, far) : wall;
		// The intersection can be on the far side of the held bubble.
		// Roll toward it over time and let the hand spring yield the rest.
		const length = Math.max(.001, Math.hypot(x - ball.x, y - ball.y));
		const pressure = Math.min(1, Math.hypot(held.x - goal.x, held.y - goal.y) / (.4 * this.unit));
		// A light touch only starts a slow roll. Sustained pressure clears the corner.
		const slideSpeed = clamp(2.6 * this.unit, 95, 195) * (.3 + .7 * pressure) / Math.sqrt(this.size(ball));
		const step = Math.min(1, dt * slideSpeed / length);
		const moveX = (x - ball.x) * step, moveY = (y - ball.y) * step;
		ball.x += moveX;
		ball.y += moveY;
		// Later constraint passes have zero elapsed time. Preserve the
		// tangent velocity from the first pass until the contact clears.
		if (dt > 0) {
			ball.vx = vertical ? 0 : .75 * moveX / dt;
			ball.vy = vertical ? .75 * moveY / dt : 0;
		}
		const dx = held.x - ball.x, dy = held.y - ball.y;
		const d = Math.hypot(dx, dy) || 1;
		const nx = dx / d, ny = dy / d;
		held.x += nx * Math.max(0, distance - d);
		held.y += ny * Math.max(0, distance - d);
		const speed = Math.min(0, held.vx * nx + held.vy * ny);
		held.vx -= nx * speed;
		held.vy -= ny * speed;
	}

	// Only the first solver pass spends time on sliding. Static layout
	// requests the final position immediately, with the held centre pinned.
	private resolve(dt = Infinity) {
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
				const held = this.held;
				const driven = a === held || b === held;
				const massA = a.r ** 2 * (a === held ? 5 : 1);
				const massB = b.r ** 2 * (b === held ? 5 : 1);
				const share = dt === Infinity && driven ? Number(b === held) : massB / (massA + massB);
				let va = a.vx * nx + a.vy * ny, vb = b.vx * nx + b.vy * ny;
				const cap = Math.min(700, this.width * 1.1);
				if (a === held) va = clamp(va, -cap, cap);
				if (b === held) vb = clamp(vb, -cap, cap);
				const expansion = Math.min(150, Math.max(0, a.growth + b.growth));
				const impact = Math.max(0, va - vb + expansion * .65);
				const impulse = impact * (driven ? 1.25 : 1.84);
				if (held && driven) {
					const free = held === a ? b : a;
					const scale = min / (distance || 1);
					const x = held.x + (free.x - held.x) * scale;
					const y = held.y + (free.y - held.y) * scale;
					if (x < free.r || x > this.width - free.r || y < free.r || y > this.height - free.r) {
						this.slide(free, held, min, dt);
						this.bound(held);
						continue;
					}
				}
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
				this.bound(a);
				this.bound(b);
			}
		}
		return worst;
	}
}
