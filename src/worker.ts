import astroWorker from '@astrojs/cloudflare/entrypoints/server';
import { fetchMarket } from './quotes';

const ROOM_NAME = 'nifty50';
const WS_PATH = '/api/stocks/ws';
const BASE_PATH = '/stocks';
const CACHE_KEY = 'daily-close-v2';
const INTERVAL = 5 * 60_000;
type AppEnv = Env & { STOCK_ROOM: DurableObjectNamespace };

export class StockTickerRoom {
	constructor(private readonly state: DurableObjectState) {}

	async fetch(request: Request): Promise<Response> {
		if (request.headers.get('Upgrade') !== 'websocket') {
			return new Response('Expected a WebSocket upgrade request.', { status: 426 });
		}
		const [client, socket] = Object.values(new WebSocketPair());
		this.state.acceptWebSocket(socket);
		const cached = await this.state.storage.get<string>(CACHE_KEY);
		if (cached) socket.send(cached);
		if (await this.state.storage.getAlarm() === null) {
			await this.state.storage.setAlarm(Date.now() + 50);
		}
		return new Response(null, { status: 101, webSocket: client });
	}

	async alarm() {
		if (!this.state.getWebSockets().length) return;
		let payload: string;
		try {
			payload = JSON.stringify(await fetchMarket());
			if (payload !== await this.state.storage.get<string>(CACHE_KEY)) {
				await this.state.storage.put(CACHE_KEY, payload);
			}
		} catch (error) {
			console.error(error);
			payload = JSON.stringify({ stale: true });
		}
		for (const socket of this.state.getWebSockets()) {
			try { socket.send(payload); }
			catch { socket.close(1011, 'Broadcast failed'); }
		}
		if (this.state.getWebSockets().length) {
			await this.state.storage.setAlarm(Date.now() + INTERVAL);
		}
	}

	webSocketClose(socket: WebSocket) {
		// A disconnected peer may report 1005 or 1006. Neither is valid on the wire.
		socket.close(1000);
	}
}
export default {
	async fetch(request: Request, env: AppEnv, ctx: ExecutionContext): Promise<Response> {
		const url = new URL(request.url);

		if (url.pathname === WS_PATH || url.pathname === `${BASE_PATH}${WS_PATH}`) {
			if (!env.STOCK_ROOM) {
				return new Response('STOCK_ROOM Durable Object binding is missing.', { status: 500 });
			}

			const id = env.STOCK_ROOM.idFromName(ROOM_NAME);
			return env.STOCK_ROOM.get(id).fetch(request);
		}

		if (url.pathname === BASE_PATH) {
			url.pathname = `${BASE_PATH}/`;
			return Response.redirect(url, 308);
		}

		if (url.pathname.startsWith(`${BASE_PATH}/`)) {
			const rewrittenUrl = new URL(request.url);
			rewrittenUrl.pathname = url.pathname.slice(BASE_PATH.length) || '/';

			const rewrittenRequest = new Request(rewrittenUrl, request);
			const response = await env.ASSETS.fetch(rewrittenRequest);

			if (isHtmlResponse(response)) {
				return prefixRootAssetUrls(response);
			}

			return response;
		}

		return astroWorker.fetch(request, env, ctx);
	},
};

function isHtmlResponse(response: Response): boolean {
	return response.headers.get('content-type')?.includes('text/html') ?? false;
}

async function prefixRootAssetUrls(response: Response): Promise<Response> {
	const html = await response.text();
	const headers = new Headers(response.headers);
	headers.delete('content-length');

	return new Response(
		html
			.replaceAll('href="/_astro/', `href="${BASE_PATH}/_astro/`)
			.replaceAll('src="/_astro/', `src="${BASE_PATH}/_astro/`),
		{
			status: response.status,
			statusText: response.statusText,
			headers,
		},
	);
}
