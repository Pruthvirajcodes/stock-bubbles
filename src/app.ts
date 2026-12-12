import { gsap } from 'gsap';
import type { createSurface } from './surface';
import snapshot from './snapshot.json';
import { change, logo, NAMES, periods, type Market, type Period } from './companies';
import { Field } from './field';

const $ = <T extends HTMLElement = HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
const main = $('main');
const finder = $<HTMLDialogElement>('#finder');
const details = $<HTMLDialogElement>('#details');
const input = $<HTMLInputElement>('input');
const field = new Field();
let surface: ReturnType<typeof createSurface>;
const money = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const date = new Intl.DateTimeFormat('en-IN', {
	timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit',
});
let market: Market = snapshot;
let period: Period = 'Day';
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
let paused = reduced.matches;
let settling = false;
let selected = 0;
let moves: number[] = [];

function percent(element: HTMLElement, value: number) {
	element.dataset.sign = value > 0 ? 'up' : value < 0 ? 'down' : 'flat';
	element.textContent = (value > 0 ? '+' : '') + value.toFixed(2) + '%';
}

function graph(points: number[], large = false) {
	const min = Math.min(...points), range = Math.max(...points) - min;
	const width = large ? 380 : 100, height = large ? 136 : 22;
	const path = points.map((price, i) => {
		const x = i * width / (points.length - 1);
		const y = height * (range ? 1 - (price - min) / range : .5);
		return x.toFixed(1) + ',' + y.toFixed(1);
	}).join(' ');
	const area = large ? '<defs><linearGradient id="shade" x2="0" y2="1"><stop stop-color="currentColor" stop-opacity=".24"/><stop offset="1" stop-color="currentColor" stop-opacity="0"/></linearGradient></defs><polygon fill="url(#shade)" stroke="none" points="0,136 ' + path + ' 380,136"/>' : '';
	return '<svg aria-hidden="true" viewBox="-2 -2 ' + (width+4) + ' ' + (height+4) + '" preserveAspectRatio="none">' + area + '<polyline stroke-width="2" points="' + path + '"/></svg>';
}

function readout(i?: number) {
	const panel = $('#readout');
	panel.hidden = i === undefined;
	$('.summary').hidden = i !== undefined;
	if (i === undefined) return;
	const stock = market.stocks[i];
	panel.querySelector('span')!.textContent = stock.symbol + '  ·  ₹' + money.format(stock.price);
	percent(panel.querySelector('strong')!, moves[i]);
}

const buttons = market.stocks.map(({ symbol }, i) => {
	const button = document.createElement('button');
	button.className = 'ball';
	button.innerHTML = '<span class="rim"></span><img alt="" draggable="false"><b></b><strong></strong>';
	button.querySelector('img')!.src = logo(symbol);
	button.querySelector('b')!.textContent = symbol;
	button.onpointerenter = () => { if (!pointer) readout(i); };
	button.onpointerleave = () => { if (!pointer) readout(); };
	button.addEventListener('pointerdown', event => grab(event, i));
	button.addEventListener('click', event => {
		if (!event.detail || !moved) inspect(i);
	});
	main.appendChild(button);
	return button;
});

const rims = buttons.map(button => button.querySelector<HTMLElement>('.rim')!);

const compact: Record<string, string> = {
	TATASTEEL: 'Steel', TATACONSUM: 'Tata Con', ADANIENT: 'Adani Ent', ADANIPORTS: 'Ports',
	BAJAJFINSV: 'Finserv', BAJFINANCE: 'Bajaj Fin', HINDUNILVR: 'HUL', BHARTIARTL: 'Airtel',
	HDFCBANK: 'HDFC', ICICIBANK: 'ICICI', KOTAKBANK: 'Kotak', APOLLOHOSP: 'Apollo',
	ASIANPAINT: 'Asian', MAXHEALTH: 'Max', JSWSTEEL: 'JSW', SHRIRAMFIN: 'Shriram',
};

function layout() {
	const w = main.clientWidth, h = main.clientHeight;
	if (!w || !h) return;
	field.resize(w, h, moves);
	surface?.resize();
	const measure = document.createElement('canvas').getContext('2d')!;
	measure.font = '720 100px "DM Sans Variable", sans-serif';
	buttons.forEach((button, i) => {
		const stock = market.stocks[i];
		const diameter = field.balls[i].target * 2;
		const width = (name: string) => measure.measureText(name).width / 100;
		const ticker = stock.symbol;
		const name = width(ticker) * 9 < diameter * .84 ? ticker : compact[ticker] ?? NAMES[ticker];
		const label = Math.min(.20, Math.max(.144, 10 / diameter), .82 / width(name));
		button.querySelector('b')!.textContent = name;
		button.style.fontSize = diameter + 'px';
		button.style.setProperty('--label', label + 'em');
		button.classList.toggle('short', diameter < 46 && !!compact[ticker] && label * diameter >= 8);
		button.classList.toggle('tiny', diameter < 36);
		button.classList.toggle('small', diameter < 46 || label * diameter < 8.6);
		button.querySelector('svg')?.remove();
		if (diameter >= Math.max(103, Math.min(148, w * .14))) button.insertAdjacentHTML('beforeend', graph(stock.paths[period]));
	});
	if (paused) field.settle();
	draw();
	wake();
}

function refresh() {
	moves = market.stocks.map(stock => change(stock, period));
	$('#price').textContent = money.format(market.index.price);
	percent($('#move'), change(market.index, period));
	const up = moves.filter(n => n > 0).length;
	$('.breadth').textContent = up + ' up, ' + moves.filter(n => n < 0).length + ' down';
	$('time').textContent = date.format(market.asOf) + ' IST';
	document.querySelectorAll('nav button').forEach(btn => btn.setAttribute('aria-pressed', String(btn.textContent === period)));
	buttons.forEach((btn, i) => {
		const label = btn.querySelector('strong')!;
		percent(label, moves[i]);
		btn.dataset.sign = label.dataset.sign;
		const stock = market.stocks[i];
		btn.setAttribute('aria-label', NAMES[stock.symbol] + ', ' + label.textContent);
		btn.setAttribute('aria-description', '₹' + money.format(stock.price));
	});
	layout();
	if (details.open) inspect(selected);
	if (finder.open) search();
}

function draw() {
	surface?.draw(field, moves, !paused);
	field.balls.forEach((ball, i) => {
		// Only the rim stretches. Keep logos, text and sparklines sharp.
		const { u, v } = ball;
		if (!surface && !paused && Math.abs(u) + Math.abs(v) > .001) {
			rims[i].style.transform = 'matrix(' + [1+u, v, v, 1-u, 0, 0].join(',') + ')';
		} else if (rims[i].style.transform) rims[i].style.transform = '';
		buttons[i].style.transform = 'translate3d(' + (ball.x - ball.target) + 'px,' + (ball.y - ball.target) + 'px,0) scale(' + ball.r / ball.target + ')';
	});
}

let frame = 0, last = 0;
function wake() {
	if (!frame && !document.hidden && !details.open && !finder.open) {
		last = performance.now();
		frame = requestAnimationFrame(tick);
	}
}
function tick(now: number) {
	frame = 0;
	if (document.hidden || details.open || finder.open) return;
	const dt = Math.max(0, Math.min(.05, (now - last) / 1000));
	field.step(dt, pointer, !paused || settling);
	last = now;
	if (settling && !field.balls.some(b => Math.hypot(b.vx, b.vy) > 3)) {
		settling = false;
		field.freeze();
	}
	draw();
	if (!paused || pointer || settling) frame = requestAnimationFrame(tick);
}

let pointer: { id: number; x: number; y: number; dx: number; dy: number; startX: number; startY: number; time: number; vx: number; vy: number } | undefined;
let moved = false;
function grab(e: PointerEvent, index: number) {
	if (e.button !== 0 || pointer) return;
	if (settling) {
		settling = false;
		field.freeze();
	}
	buttons[index].setPointerCapture(e.pointerId);
	buttons[index].classList.add('held');
	document.body.classList.add('dragging');
	readout(index);
	const b = field.held = field.balls[index];
	b.vx = b.vy = 0;
	moved = false;
	pointer = {
		id: e.pointerId, x: b.x, y: b.y, dx: b.x - e.clientX, dy: b.y - e.clientY,
		startX: e.clientX, startY: e.clientY, time: e.timeStamp, vx: 0, vy: 0,
	};
	wake();
}

function track(e: PointerEvent) {
	const p = pointer;
	if (!p || e.pointerId !== p.id) return;
	moved ||= Math.hypot(e.clientX - p.startX, e.clientY - p.startY) > 5;
	const dt = Math.max(1, e.timeStamp - p.time);
	const blend = 1 - Math.exp(-dt / 32);
	p.vx += ((e.clientX + p.dx - p.x) * 1000 / dt - p.vx) * blend;
	p.vy += ((e.clientY + p.dy - p.y) * 1000 / dt - p.vy) * blend;
	p.x = e.clientX + p.dx;
	p.y = e.clientY + p.dy;
	p.time = e.timeStamp;
}

main.addEventListener('pointermove', e => {
	if (!pointer) return;
	const samples = e.getCoalescedEvents?.();
	if (samples?.length) samples.forEach(track);
	else track(e);
});

function release(e: PointerEvent) {
	if (!pointer || pointer.id !== e.pointerId || !field.held) return;
	// A quick flick can start and finish between two animation frames.
	if (moved && pointer.time > last) {
		field.step(Math.min(.024, (pointer.time - last) / 1000), pointer, !paused);
		last = pointer.time;
	}
	const held = field.held;
	// Reduced motion suppresses automatic drift. A deliberate flick can
	// still coast briefly, without stretching the rim or starting the field.
	settling = paused && reduced.matches && moved && e.type === 'pointerup';
	if ((!paused || settling) && moved && e.type === 'pointerup') {
		const size = field.size(held);
		const cap = settling ? 400 : Math.min(830, field.width * 1.6) / Math.sqrt(size);
		// A blocked hand can be moving much faster than the glass. Blend
		// in its recent samples only to the extent the bubble kept up.
		const handSpeed = Math.hypot(pointer.vx, pointer.vy);
		const speed = Math.hypot(held.vx, held.vy);
		const scale = Math.min(.76 / Math.sqrt(size), cap / (handSpeed || 1))
			* Math.exp((pointer.time - e.timeStamp) / 75);
		const follow = Math.min(1, (speed + 60) / (handSpeed || 1));
		held.vx = pointer.vx * scale * follow;
		held.vy = pointer.vy * scale * follow;
	} else {
		held.vx = held.vy = 0;
	}
	field.held = pointer = undefined;
	readout();
	document.body.classList.remove('dragging');
	$('.held').classList.remove('held');
	if (paused) field.settle();
	draw();
	if (settling) wake();
}
main.addEventListener('pointerup', release);
main.addEventListener('pointercancel', release);
main.addEventListener('lostpointercapture', release);

function inspect(i: number) {
	selected = i;
	readout();
	const stock = market.stocks[i];
	$<HTMLImageElement>('.company img').src = logo(stock.symbol);
	$('#name').textContent = NAMES[stock.symbol];
	$('#symbol').textContent = stock.symbol + ' · NSE';
	$('.quote b').textContent = '₹' + money.format(stock.price);
	percent($('.quote strong'), moves[i]);
	$('#chart').dataset.sign = buttons[i].dataset.sign;
	const points = stock.paths[period];
	$('#chart').innerHTML = graph(points, true);
	$('#range').textContent = '₹' + money.format(Math.min(...points)) + ' – ₹' + money.format(Math.max(...points));
	$('#period').textContent = period + ' range';
	document.querySelectorAll('#returns button').forEach((btn, j) => {
		percent(btn.querySelector('strong')!, change(stock, periods[j]));
		btn.setAttribute('aria-pressed', String(period === periods[j]));
	});
	if (!details.open) {
		details.showModal();
		if (!reduced.matches) gsap.fromTo(details, { opacity: 0, y: 8 }, { opacity: 1, y: 0, duration: .2, ease: 'power2.out' });
	}
	if (!reduced.matches) {
		const path = $('#chart polyline');
		path.setAttribute('pathLength', '1');
		gsap.fromTo(path, { strokeDasharray: 1, strokeDashoffset: 1 }, { strokeDashoffset: 0, duration: .45, ease: 'power2.out' });
	}
}

function search() {
	const query = input.value.toLowerCase().trim();
	const results = $('#results');
	results.replaceChildren();
	market.stocks.forEach(({ symbol }, i) => {
		if (!(symbol + ' ' + NAMES[symbol]).toLowerCase().includes(query)) return;
		const button = document.createElement('button');
		const img = new Image();
		img.src = logo(symbol);
		img.alt = '';
		const pct = document.createElement('strong');
		percent(pct, moves[i]);
		button.appendChild(img);
		button.appendChild(document.createTextNode(NAMES[symbol]));
		button.appendChild(pct);
		button.onclick = () => { finder.close(); inspect(i); };
		results.appendChild(button);
	});
	if (!results.childElementCount) results.innerHTML = '<p>No matching stocks</p>';
	results.scrollTop = 0;
}
$('#search').onclick = () => { input.value = ''; search(); finder.showModal(); input.focus(); };
input.oninput = search;
input.onkeydown = e => {
	if (e.key === 'Enter') { e.preventDefault(); $('#results button')?.click(); }
	if (e.key === 'ArrowDown') { e.preventDefault(); $('#results button')?.focus(); }
};
document.addEventListener('keydown', e => {
	if (e.key === '/' && !finder.open && !details.open && !pointer) { e.preventDefault(); $('#search').click(); }
});
for (const dialog of [finder, details]) {
	dialog.querySelector('button')!.onclick = () => dialog.close();
	dialog.onclose = wake;
	dialog.onclick = e => {
		const box = dialog.getBoundingClientRect();
		if (e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom) {
			if (e.detail) dialog.close();
		}
	};
}
for (const selector of ['nav button', '#returns button']) {
	document.querySelectorAll(selector).forEach((btn, i) => {
		btn.addEventListener('click', () => {
			if (period === periods[i]) return;
			period = periods[i];
			refresh();
			if (!reduced.matches) {
				gsap.fromTo('nav [aria-pressed=true]', { opacity: .55 }, { opacity: 1, duration: .24, overwrite: true });
			}
		});
	});
}

function icon(selector: string, name: string, label: string) {
	const button = $(selector);
	button.setAttribute('aria-label', label);
	button.title = label;
	button.querySelector('use')!.setAttribute('href', '#' + name);
}
function motion() {
	settling = false;
	field.driftEnabled = !paused;
	icon('#motion', paused ? 'play' : 'pause', paused ? 'Resume motion' : 'Pause motion');
	if (!paused) wake();
	else { field.freeze(); draw(); }
}
reduced.onchange = () => { paused = reduced.matches; motion(); };
$('#motion').onclick = () => { paused = !paused; motion(); };
$('#screen').hidden = !document.fullscreenEnabled;
$('#screen').onclick = () => document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen();
document.onfullscreenchange = () => {
	const full = !!document.fullscreenElement;
	icon('#screen', full ? 'shrink' : 'expand', full ? 'Exit fullscreen' : 'Enter fullscreen');
};

let socket: WebSocket | undefined;
let retry = 0;
function connect() {
	if (socket || document.hidden) return;
	const url = new URL('./api/stocks/ws', location.href);
	url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
	socket = new WebSocket(url);
	socket.onmessage = e => {
		const data: Market = JSON.parse(e.data);
		if (data.stale || !(data.asOf >= market.asOf)) {
			$('#status').textContent = 'Saved';
			return;
		}
		retry = 0;
		$('#status').textContent = 'As of';
		market = data;
		refresh();
	};
	socket.onclose = () => {
		socket = undefined;
		$('#status').textContent = 'Saved';
		setTimeout(connect, Math.min(60000, 2000 * 2 ** retry++));
	};
}

$('#status').textContent = 'Saved';
refresh();
motion();
new ResizeObserver(layout).observe(main);
document.fonts.ready.then(layout);

// Hydrate the optional GPU layer after the accessible map is usable.
import('./surface').then(({ createSurface }) => {
	surface = createSurface(main, buttons.length, draw);
	draw();
}).catch(error => console.warn('Using CSS stock bubbles', error));
window.addEventListener('pointermove', event => {
	if (!surface) return;
	surface.cursor.set(event.clientX, event.clientY);
	if (paused) wake();
});
function clearLight() {
	surface?.cursor.set(-2000, -2000);
	if (paused) wake();
}
document.documentElement.addEventListener('pointerleave', clearLight);
window.addEventListener('pointerup', e => { if (e.pointerType === 'touch') clearLight(); });
document.addEventListener('visibilitychange', () => {
	if (document.hidden) socket?.close();
	else { wake(); connect(); }
});
connect();
