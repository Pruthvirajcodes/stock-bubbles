// All coordinates are in top-left CSS pixels. The backdrop and refracted
// image share the same grid, even when the rendering resolution is capped.
const optics = /* glsl */ `
uniform vec2 viewport, cursor;
float grid(vec2 point) {
	vec2 cell = mod(point + 11., 22.) - 11.;
	return 1. - smoothstep(.4, 1.15, length(cell));
}
float grain(vec2 pixel) {
	return fract(52.982 * fract(dot(pixel, vec2(.06711056, .00583715)))) - .5;
}
`;

export const background = /* glsl */ `
${optics}
uniform float pixelRatio;
void main() {
	vec2 point = gl_FragCoord.xy / pixelRatio;
	point.y = viewport.y - point.y;
	vec2 st = point / viewport;
	vec2 d = point - cursor;
	float proximity = exp(-dot(d,d) / 38000.);
	vec2 p = st - vec2(.38,.28);
	vec3 slate = mix(vec3(.045,.067,.117), vec3(.092,.149,.212), exp(-3.*dot(p,p)));
	// Thin, irregular depth contours in the same space as the dot field.
	vec2 q = (point + d * .12 * proximity) / viewport.y;
	float height = q.y + .16*sin(q.x*4. + q.y*2.) + .075*sin(q.y*5. - q.x*6.);
	float bands = abs(fract(height * 24.) - .5);
	float lines = (1.-smoothstep(.0, .035, bands)) * smoothstep(.1,.53,abs(st.y-.45));
	slate += vec3(.035,.055,.069) * lines;
	slate += vec3(.009,.018,.023)*proximity;
	float dots = grid(point + d * .048 * proximity);
	slate += vec3(.055,.076,.09) * dots * (.94 + .7*proximity);
	slate += grain(gl_FragCoord.xy) * .012;
	gl_FragColor = vec4(slate,1.);
}
`;

const varying = /* glsl */ `
varying vec2 local;
varying vec4 lens, deformation, state;
`;

export const vertex = /* glsl */ `
uniform vec2 viewport;
attribute vec4 circle, distortion, response;
${varying}
void main() {
	lens = circle;
	deformation = distortion;
	state = response;
	local = vec2(position.x, -position.y) * 1.44;
	vec2 screen = (circle.xy + local * circle.z) / viewport;
	gl_Position = vec4(screen * vec2(2., -2.) + vec2(-1.,1.), 0., 1.);
}
`;

export const bubble = /* glsl */ `
${optics}
${varying}
float sq(float x) { return x*x; }
void main() {
	float radius = lens.z;
	vec2 offset = cursor - lens.xy;
	float nearHand = 1. - smoothstep(.8, 2.6, length(offset) / radius);
	float lift = max(state.x, .3 * nearHand);
	vec2 strain = deformation.xy;
	vec2 p = mat2(1.-strain.x, -strain.y, -strain.y, 1.+strain.x) * local;
	float r = length(p);
	vec2 radial = p / max(r,.0001);
	// A local flat spot faces the collider, independent of the global wobble.
	float hit = pow(max(0., dot(radial, state.yz)), 14.) * state.w;
	r += hit * .065 * smoothstep(.55,1.,r);
	float aa = max(.001, fwidth(r) * .65);
	float mask = 1.-smoothstep(1.-aa, 1.+aa, r);
	float shadow = (1.-smoothstep(.78,1.34,length(p-vec2(.035,.075+.078*lift))))*.56;
	if (mask <= 0.) {
		gl_FragColor = vec4(.008,.015,.031,shadow);
		return;
	}

	float power = abs(lens.w);
	vec3 dye = lens.w > 0. ? vec3(.045,.89,.565) : vec3(1.,.255,.31);
	dye = mix(vec3(.47,.58,.71),dye, smoothstep(.06,.9,power));
	vec3 accent = mix(dye, vec3(1.),.19);
	float z = sqrt(max(0.,1.-r*r));
	vec2 motion = deformation.zw / (600. + length(deformation.zw));
	vec2 hand = offset / (length(offset)+radius) * nearHand;
	vec2 key = normalize(vec2(-.55,-.84) + motion*.24 + hand*.58 + (lens.xy/viewport-.5)*.34);
	float side = dot(radial,key);
	float lit = max(0.,side);
	float back = max(0.,-side);

	// Keep the middle absorptive so even a white logo has a quiet surround.
	vec3 tint = mix(vec3(.065,.098,.164),vec3(.026,.04,.072),power);
	float absorption = .15 + .075*power + .12*(1.-z) + .064*dot(p,key);
	vec3 color = tint + dye * absorption;
	vec2 refracted = lens.xy + local * radius * (.73 + .27*(1.-z)) + motion*4.;
	color += grid(refracted) * (.013+.032*r) * accent;
	color += vec3(.075,.087,.105) * smoothstep(.18,.96,dot(p,key));

	// A broad curved reflection and narrow glints share the same light
	// direction. The transmitted light concentrates on the opposite edge.
	float width = max(.012,1.05/radius);
	float film = exp(-sq((1.-r)/(.062+width)));
	float rim = exp(-sq((.988-r)/(width*.8)));
	float window = exp(-sq((r-.897)/.028)) * pow(lit,14.);
	float glint = exp(-sq((r-.845)/.022)) * pow(max(0.,dot(radial,mat2(.96,.28,-.28,.96)*key)),88.);
	color += vec3(.18,.22,.25) * glint;
	float edge = pow(1.-z, 2.2);
	float caustic = exp(-sq((r-.871)/.086)) * pow(back,4.);
	color += dye * (.105*film + .16*edge + .29*caustic + .14*hit);
	color += accent * rim * (.135 + .24*lit + .19*power + .24*lift);
	color += vec3(.93,.98,1.) * (.37*window + .23*rim*pow(lit,6.) + .11*hit);
	color += accent * exp(-sq((r-.942)/.021)) * (.27*pow(back,10.) + .13*lift);
	color += grain(gl_FragCoord.xy) * .01;
	gl_FragColor = vec4(color,mask);
}
`;
