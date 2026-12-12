import {
	Camera, DynamicDrawUsage, InstancedBufferAttribute, InstancedBufferGeometry,
	Mesh, PlaneGeometry, Scene, ShaderMaterial, Vector2, WebGLRenderer,
} from 'three';
import type { Field } from './field';
import { background, bubble, vertex } from './shaders';

function attribute(count: number) {
	return new InstancedBufferAttribute(new Float32Array(count * 4), 4).setUsage(DynamicDrawUsage);
}

// The canvas sits below the stock buttons. Positions stay in CSS pixels, so
// hit testing, labels and the simulation all use exactly the same coordinates.
export function createSurface(main: HTMLElement, count: number, redraw: () => void) {
	const canvas = document.createElement('canvas');
	const context = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false });
	if (!context) return;
	const renderer = new WebGLRenderer({ canvas, context, alpha: false });
	const scene = new Scene();
	const camera = new Camera();
	const viewport = new Vector2();
	const origin = new Vector2();
	const cursor = new Vector2(-2000, -2000);
	const pixelRatio = { value: 1 };
	const uniforms = { pixelRatio, viewport: { value: viewport }, cursor: { value: cursor } };
	const quad = new PlaneGeometry(2, 2);
	const geometry = new InstancedBufferGeometry();
	geometry.setIndex(quad.index);
	geometry.setAttribute('position', quad.attributes.position);
	const circles = attribute(count);
	const distortions = attribute(count);
	const response = attribute(count);
	geometry.setAttribute('circle', circles);
	geometry.setAttribute('distortion', distortions);
	geometry.setAttribute('response', response);
	geometry.instanceCount = count;
	const backdrop = new Mesh(quad, new ShaderMaterial({
		uniforms, depthTest: false, depthWrite: false,
		vertexShader: 'void main(){ gl_Position = vec4(position.xy, 0., 1.); }',
		fragmentShader: background,
	}));
	const spheres = new Mesh(geometry, new ShaderMaterial({
		uniforms, depthTest: false, depthWrite: false, transparent: true,
		vertexShader: vertex, fragmentShader: bubble,
	}));
	backdrop.frustumCulled = spheres.frustumCulled = false;
	scene.add(backdrop, spheres);
	canvas.className = 'surface';
	canvas.setAttribute('aria-hidden', 'true');
	document.body.insertBefore(canvas, document.body.firstChild);
	const fallback = () => {
		canvas.hidden = true;
		main.classList.remove('shaded');
	};
	canvas.addEventListener('webglcontextlost', fallback);
	canvas.addEventListener('webglcontextrestored', () => {
		canvas.hidden = false;
		redraw();
	});
	renderer.debug.onShaderError = (gl, program, vs, fs) => {
		console.error(gl.getProgramInfoLog(program), gl.getShaderInfoLog(vs), gl.getShaderInfoLog(fs));
		fallback();
	};
	function resize() {
		const rect = main.getBoundingClientRect();
		origin.set(rect.left, rect.top);
		const width = canvas.clientWidth, height = canvas.clientHeight;
		if (!width || !height) return;
		viewport.set(width, height);
		const dpr = Math.min(devicePixelRatio, 2, Math.sqrt(3_200_000 / (width * height)));
		pixelRatio.value = dpr;
		renderer.setDrawingBufferSize(width, height, dpr);
	}
	resize();

	function draw(field: Field, moves: number[], animate: boolean) {
		if (canvas.hidden || !viewport.x) return;
		const balls = field.balls;
		const mean = moves.reduce((sum, v) => sum + Math.abs(v), 0) / count || 1;
		// Draw the grabbed bubble last so it stays above its neighbours.
		let slot = 0;
		for (const [i, ball] of balls.entries()) {
			const held = ball === field.held;
			const j = held ? count - 1 : slot++;
			const { x, y, r, u, v, vx, vy } = ball;
			circles.setXYZW(j, x + origin.x, y + origin.y, r, Math.sign(moves[i]) * Math.min(1, .22 + .55 * Math.sqrt(Math.abs(moves[i]) / mean)));
			distortions.setXYZW(j, animate ? u : 0, animate ? v : 0, animate ? vx : 0, animate ? vy : 0);
			response.setXYZW(j, held ? 1 : 0, ball.nx, ball.ny, animate ? ball.hit : 0);
		}
		circles.needsUpdate = distortions.needsUpdate = response.needsUpdate = true;
		renderer.render(scene, camera);
		if (!canvas.hidden) main.classList.add('shaded');
	}
	return { draw, resize, cursor };
}
