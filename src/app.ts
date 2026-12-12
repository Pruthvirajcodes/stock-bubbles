import snapshot from './snapshot.json';
import { change, logo, NAMES, periods, type Market, type Period } from './companies';
import { Field } from './field';

const $ = <T extends HTMLElement = HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
const main = $('main');
const finder = $<HTMLDialogElement>('#finder');
const details = $<HTMLDialogElement>('#details');
const input = $<HTMLInputElement>('input');
const field = new Field();
const money = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const date = new Intl.DateTimeFormat('en-IN', {
	timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit',
});
let market: Market = snapshot;
let period: Period = 'Day';
let paused = matchMedia('(prefers-reduced-motion: reduce)').matches;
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
	$('.date').hidden = i !== undefined;
	if (i === undefined) return;
	const stock = market.stocks[i];
	panel.querySelector('span')!.textContent = stock.symbol + '  ·  ₹' + money.format(stock.price);
	percent(panel.querySelector('strong')!, moves[i]);
}

const buttons = market.stocks.map(({ symbol }, i) => {
	const button = document.createElement('button');
	button.className = 'ball';
	button.innerHTML = '<img alt="" draggable="false"><b></b><strong></strong>';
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
	$('#up').textContent = up + ' up';
	$('#down').textContent = moves.filter(n => n < 0).length + ' down';
	$('.bar i').style.width = up / moves.length * 100 + '%';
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
	field.balls.forEach((ball, i) => {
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
	field.step(Math.min(.05, (now - last) / 1000), pointer, !paused);
	last = now;
	draw();
	if (!paused || pointer) frame = requestAnimationFrame(tick);
}

let pointer: { id: number; x: number; y: number; dx: number; dy: number; startX: number; startY: number; time: number; vx: number; vy: number } | undefined;
let moved = false;
function grab(e: PointerEvent, index: number) {
	if (e.button !== 0 || pointer) return;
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

main.addEventListener('pointermove', e => {
	const p = pointer;
	if (!p || e.pointerId !== p.id) return;
	moved ||= Math.hypot(e.clientX - p.startX, e.clientY - p.startY) > 5;
	const dt = Math.max(8, e.timeStamp - p.time);
	p.vx = .55 * p.vx + .45 * (e.clientX + p.dx - p.x) * 1000 / dt;
	p.vy = .55 * p.vy + .45 * (e.clientY + p.dy - p.y) * 1000 / dt;
	p.x = e.clientX + p.dx;
	p.y = e.clientY + p.dy;
	p.time = e.timeStamp;
});

function release(e: PointerEvent) {
	if (!pointer || pointer.id !== e.pointerId || !field.held) return;
	field.step(0, pointer);
	if (!paused && moved && e.type === 'pointerup') {
		const scale = Math.min(.65, 850 / Math.hypot(pointer.vx, pointer.vy)) * Math.exp((pointer.time - e.timeStamp) / 65);
		field.held.vx = pointer.vx * scale;
		field.held.vy = pointer.vy * scale;
	}
	field.held = pointer = undefined;
	readout();
	document.body.classList.remove('dragging');
	$('.held').classList.remove('held');
	if (paused) field.settle();
	draw();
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
	if (!details.open) details.showModal();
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
		btn.addEventListener('click', () => { period = periods[i]; refresh(); });
	});
}

function icon(selector: string, name: string, label: string) {
	const button = $(selector);
	button.setAttribute('aria-label', label);
	button.title = label;
	button.querySelector('use')!.setAttribute('href', '#' + name);
}
function motion() {
	icon('#motion', paused ? 'play' : 'pause', paused ? 'Resume motion' : 'Pause motion');
	if (!paused) wake();
	else { field.settle(); draw(); }
}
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
document.addEventListener('visibilitychange', () => {
	if (document.hidden) socket?.close();
	else { wake(); connect(); }
});
connect();
