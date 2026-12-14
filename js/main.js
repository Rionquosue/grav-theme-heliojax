import * as THREE from 'three';
import { load as parseYaml } from 'js-yaml';

// ---------- world data ----------
// The topographic map and landmarks come from a Markdown file with YAML front
// matter (Grav page format), named by <body data-world="...">.
// Paths inside it are resolved relative to that file.
async function loadWorld(url) {
	const text = await (await fetch(url)).text();
	const world = parseYaml(text.match(/^---\r?\n([\s\S]*?)\r?\n---/)[1]);
	const resolve = (p) => new URL(p, url).href;
	return {
		topography: resolve(world.topography.image),
		landmarks: world.landmarks.map((lm) => ({
			...lm,
			summary: String(lm.summary).split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean),
			images: lm.images.map((im) => ({ src: resolve(im.src), caption: im.caption })),
		})),
	};
}
const WORLD = await loadWorld(new URL(document.body.dataset.world, document.baseURI).href);
const LANDMARKS = WORLD.landmarks;

// ---------- configuration ----------

const MAX_CARDS = 8;
const PLANET_RADIUS = 5;
const BASE_SPIN = 0.12; // rad/s, fixed planetary rotation
const AXIAL_TILT = THREE.MathUtils.degToRad(18);
const ORBIT = { a: 60, b: 46, period: 300 }; // ellipse semi-axes and seconds per orbit
const CAM_DIR = new THREE.Vector3(0, 7, 28).normalize();
const COLORS = {
	bg: 0x0b0603, amber: 0xffb02e, orange: 0xff7a1a, yellow: 0xffd84a,
	brown: 0x2b170a, deep: 0x120a05,
};
const SVGNS = 'http://www.w3.org/2000/svg';
const deg = THREE.MathUtils.degToRad;

function latLonToVec3(latDeg, lonDeg, r, out = new THREE.Vector3()) {
	const lat = deg(latDeg), lon = deg(lonDeg), c = Math.cos(lat);
	return out.set(r * c * Math.sin(lon), r * Math.sin(lat), r * c * Math.cos(lon));
}

function fmtLatLon(lat, lon) {
	const f = (v, p, n) => `${Math.abs(v).toFixed(2)}°${v >= 0 ? p : n}`;
	return `${f(lat, 'N', 'S')} ${f(lon, 'E', 'W')}`;
}

// ---------- renderer / scene ----------
const canvas = document.getElementById('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.setClearColor(COLORS.bg, 1);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 2000);
let camDist = 30;

// ---------- shared shader chunks ----------
const BODY_VERT = /* glsl */ `
	varying vec3 vWorldN;
	varying vec3 vWorldPos;
	varying vec3 vObjPos;
	void main() {
		vObjPos = position;
		vWorldN = normalize(mat3(modelMatrix) * normal);
		vec4 wp = modelMatrix * vec4(position, 1.0);
		vWorldPos = wp.xyz;
		gl_Position = projectionMatrix * viewMatrix * wp;
	}
`;

function bodyMaterial(fill, rim, rimPower = 2.2) {
	return new THREE.ShaderMaterial({
		uniforms: {
			uFill: { value: new THREE.Color(fill) },
			uRim: { value: new THREE.Color(rim) },
			uStarPos: { value: new THREE.Vector3() },
			uRimPower: { value: rimPower },
		},
		vertexShader: BODY_VERT,
		fragmentShader: /* glsl */ `
			uniform vec3 uFill, uRim, uStarPos;
			uniform float uRimPower;
			varying vec3 vWorldN;
			varying vec3 vWorldPos;
			void main() {
				vec3 N = normalize(vWorldN);
				vec3 L = normalize(uStarPos - vWorldPos);
				vec3 V = normalize(cameraPosition - vWorldPos);
				float light = 0.25 + 0.75 * max(dot(N, L), 0.0);
				float fres = pow(1.0 - max(dot(N, V), 0.0), uRimPower);
				gl_FragColor = vec4(uFill * light + uRim * fres, 1.0);
				#include <tonemapping_fragment>
				#include <colorspace_fragment>
			}
		`,
	});
}

// ---------- star (central body) ----------
const star = new THREE.Mesh(
	new THREE.SphereGeometry(4, 48, 24),
	new THREE.ShaderMaterial({
		uniforms: { uCore: { value: new THREE.Color(0xfff1c2) }, uEdge: { value: new THREE.Color(COLORS.orange) } },
		vertexShader: BODY_VERT,
		fragmentShader: /* glsl */ `
			uniform vec3 uCore, uEdge;
			varying vec3 vWorldN;
			varying vec3 vWorldPos;
			void main() {
				vec3 V = normalize(cameraPosition - vWorldPos);
				float f = pow(1.0 - max(dot(normalize(vWorldN), V), 0.0), 1.6);
				gl_FragColor = vec4(mix(uCore, uEdge, f) * 1.4, 1.0);
				#include <tonemapping_fragment>
				#include <colorspace_fragment>
			}
		`,
	}),
);
scene.add(star);

function glowTexture() {
	const c = document.createElement('canvas');
	c.width = c.height = 256;
	const g = c.getContext('2d');
	const grd = g.createRadialGradient(128, 128, 0, 128, 128, 128);
	grd.addColorStop(0, 'rgba(255,216,74,0.9)');
	grd.addColorStop(0.25, 'rgba(255,122,26,0.45)');
	grd.addColorStop(1, 'rgba(255,122,26,0)');
	g.fillStyle = grd;
	g.fillRect(0, 0, 256, 256);
	const t = new THREE.CanvasTexture(c);
	t.colorSpace = THREE.SRGBColorSpace;
	return t;
}
const starGlow = new THREE.Sprite(new THREE.SpriteMaterial({
	map: glowTexture(), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true,
}));
starGlow.scale.setScalar(36);
scene.add(starGlow);

// ---------- orbital graph ----------
const graph = new THREE.Group();
scene.add(graph);
{
	const faint = new THREE.LineBasicMaterial({ color: COLORS.orange, transparent: true, opacity: 0.16 });
	for (let r = 15; r <= 90; r += 15) {
		const pts = new THREE.EllipseCurve(0, 0, r, r).getPoints(160);
		graph.add(new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(pts.map((p) => new THREE.Vector3(p.x, 0, p.y))), faint));
	}
	const spokes = [];
	for (let a = 0; a < 360; a += 30) {
		const v = new THREE.Vector3(Math.cos(deg(a)), 0, Math.sin(deg(a)));
		spokes.push(v.clone().multiplyScalar(8), v.clone().multiplyScalar(90));
	}
	graph.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(spokes), faint));

	const orbitPts = new THREE.EllipseCurve(0, 0, ORBIT.a, ORBIT.b).getPoints(360).map((p) => new THREE.Vector3(p.x, 0, p.y));
	const orbitLine = new THREE.Line(
		new THREE.BufferGeometry().setFromPoints(orbitPts),
		new THREE.LineDashedMaterial({ color: COLORS.amber, dashSize: 1.6, gapSize: 1.0, transparent: true, opacity: 0.85 }),
	);
	orbitLine.computeLineDistances();
	graph.add(orbitLine);

	const ticks = [];
	for (let a = 0; a < 360; a += 10) {
		const t = deg(a);
		const p = new THREE.Vector3(ORBIT.a * Math.cos(t), 0, ORBIT.b * Math.sin(t));
		const n = new THREE.Vector3(Math.cos(t) / ORBIT.a, 0, Math.sin(t) / ORBIT.b).normalize();
		const len = a % 30 === 0 ? 2.4 : 1.1;
		ticks.push(p.clone().addScaledVector(n, -len), p.clone().addScaledVector(n, len));
	}
	graph.add(new THREE.LineSegments(
		new THREE.BufferGeometry().setFromPoints(ticks),
		new THREE.LineBasicMaterial({ color: COLORS.yellow, transparent: true, opacity: 0.7 }),
	));
}

// ---------- starfield ----------
{
	const n = 1800, pos = new Float32Array(n * 3);
	const v = new THREE.Vector3();
	for (let i = 0; i < n; i++) {
		v.randomDirection().multiplyScalar(500 + Math.random() * 300);
		pos.set([v.x, v.y, v.z], i * 3);
	}
	const g = new THREE.BufferGeometry();
	g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
	scene.add(new THREE.Points(g, new THREE.PointsMaterial({
		color: COLORS.amber, size: 1.6, sizeAttenuation: false, transparent: true, opacity: 0.55,
	})));
}

// ---------- planet ----------
// anchor (orbit position) -> pitch (user drag) -> tilt (axial) -> spin (rotation)
const planetAnchor = new THREE.Group();
const pitchGroup = new THREE.Group();
const tiltGroup = new THREE.Group();
const spinGroup = new THREE.Group();
tiltGroup.rotation.z = AXIAL_TILT;
planetAnchor.add(pitchGroup);
pitchGroup.add(tiltGroup);
tiltGroup.add(spinGroup);
scene.add(planetAnchor);

async function loadTopoTexture() {
	const tex = await new THREE.TextureLoader().loadAsync(WORLD.topography);
	tex.colorSpace = THREE.SRGBColorSpace;
	tex.wrapS = THREE.RepeatWrapping;
	tex.wrapT = THREE.ClampToEdgeWrapping;
	tex.minFilter = THREE.LinearMipmapLinearFilter;
	tex.generateMipmaps = true;
	tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
	return tex;
}

const planetMaterial = new THREE.ShaderMaterial({
	uniforms: {
		uMap: { value: await loadTopoTexture() },
		uStarPos: { value: new THREE.Vector3() },
		uRim: { value: new THREE.Color(COLORS.orange) },
		uPole: { value: new THREE.Color(0x140a04) },
	},
	vertexShader: BODY_VERT,
	fragmentShader: /* glsl */ `
		uniform sampler2D uMap;
		uniform vec3 uStarPos, uRim, uPole;
		varying vec3 vWorldN;
		varying vec3 vWorldPos;
		varying vec3 vObjPos;
		const float PI = 3.141592653589793;
		const float MAX_LAT = 1.4844222297453324; // Web Mercator limit, 85.0511 deg
		void main() {
			// Object-space direction -> lat/lon -> Mercator UV.
			vec3 n = normalize(vObjPos);
			float lat = asin(clamp(n.y, -1.0, 1.0));
			float lon = atan(n.x, n.z);
			float u = lon / (2.0 * PI) + 0.5;
			float latc = clamp(lat, -MAX_LAT, MAX_LAT);
			float v = 0.5 + log(tan(PI * 0.25 + latc * 0.5)) / (2.0 * PI);
			// Seam-safe derivatives so mipmapping does not draw a line at lon = 180.
			float u2 = fract(u + 0.5);
			float dux = abs(dFdx(u)) < abs(dFdx(u2)) ? dFdx(u) : dFdx(u2);
			float duy = abs(dFdy(u)) < abs(dFdy(u2)) ? dFdy(u) : dFdy(u2);
			vec3 tex = textureGrad(uMap, vec2(u, v), vec2(dux, dFdx(v)), vec2(duy, dFdy(v))).rgb;
			tex = mix(tex, uPole, smoothstep(MAX_LAT - 0.01, MAX_LAT, abs(lat)));

			vec3 N = normalize(vWorldN);
			vec3 L = normalize(uStarPos - vWorldPos);
			vec3 V = normalize(cameraPosition - vWorldPos);
			float ndl = dot(N, L);
			vec3 col = tex * (0.5 + 0.5 * smoothstep(-0.12, 0.35, ndl));
			col += uRim * pow(1.0 - max(dot(N, V), 0.0), 4.5) * 0.6;
			gl_FragColor = vec4(col, 1.0);
			#include <tonemapping_fragment>
			#include <colorspace_fragment>
		}
	`,
});
const planet = new THREE.Mesh(new THREE.SphereGeometry(PLANET_RADIUS, 128, 64), planetMaterial);
spinGroup.add(planet);

const atmosphere = new THREE.Mesh(
	new THREE.SphereGeometry(PLANET_RADIUS * 1.07, 96, 48),
	new THREE.ShaderMaterial({
		uniforms: { uColor: { value: new THREE.Color(COLORS.orange) } },
		vertexShader: BODY_VERT,
		fragmentShader: /* glsl */ `
			uniform vec3 uColor;
			varying vec3 vWorldN;
			varying vec3 vWorldPos;
			void main() {
				vec3 V = normalize(cameraPosition - vWorldPos);
				float d = dot(normalize(vWorldN), V);
				float a = 0.7 * pow(smoothstep(0.0, -0.36, d), 3.0);
				gl_FragColor = vec4(uColor * a, a);
				#include <colorspace_fragment>
			}
		`,
		side: THREE.BackSide,
		transparent: true,
		depthWrite: false,
		blending: THREE.AdditiveBlending,
	}),
);
planetAnchor.add(atmosphere);

// Landmark markers on the surface.
function markerTexture() {
	const c = document.createElement('canvas');
	c.width = c.height = 64;
	const g = c.getContext('2d');
	g.strokeStyle = '#ffd84a';
	g.lineWidth = 6;
	g.beginPath(); g.arc(32, 32, 20, 0, Math.PI * 2); g.stroke();
	g.fillStyle = '#ffd84a';
	g.beginPath(); g.arc(32, 32, 7, 0, Math.PI * 2); g.fill();
	const t = new THREE.CanvasTexture(c);
	t.colorSpace = THREE.SRGBColorSpace;
	return t;
}
{
	const pos = new Float32Array(LANDMARKS.length * 3);
	const v = new THREE.Vector3();
	LANDMARKS.forEach((lm, i) => pos.set(latLonToVec3(lm.lat, lm.lon, PLANET_RADIUS * 1.004, v).toArray(), i * 3));
	const g = new THREE.BufferGeometry();
	g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
	spinGroup.add(new THREE.Points(g, new THREE.PointsMaterial({
		map: markerTexture(), size: 14, sizeAttenuation: false, transparent: true, depthWrite: false, alphaTest: 0.1,
	})));
}

// ---------- satellites ----------
function satelliteOrbit(radius, inclX, inclZ, period, mesh) {
	const plane = new THREE.Group();
	plane.rotation.set(deg(inclX), 0, deg(inclZ));
	const pivot = new THREE.Group();
	plane.add(pivot);
	mesh.position.set(radius, 0, 0);
	pivot.add(mesh);
	const path = new THREE.LineLoop(
		new THREE.BufferGeometry().setFromPoints(new THREE.EllipseCurve(0, 0, radius, radius).getPoints(180).map((p) => new THREE.Vector3(p.x, 0, p.y))),
		new THREE.LineDashedMaterial({ color: COLORS.amber, dashSize: 0.5, gapSize: 0.5, transparent: true, opacity: 0.4 }),
	);
	path.computeLineDistances();
	plane.add(path);
	planetAnchor.add(plane);
	return { pivot, mesh, speed: (Math.PI * 2) / period };
}

const octaMat = bodyMaterial(COLORS.brown, COLORS.orange, 1.8);
const octa = new THREE.Mesh(new THREE.OctahedronGeometry(0.95), octaMat);
octa.add(new THREE.LineSegments(
	new THREE.EdgesGeometry(octa.geometry),
	new THREE.LineBasicMaterial({ color: COLORS.yellow }),
));
const moonMat = bodyMaterial(0x3a1f0c, COLORS.amber, 2.0);
const moon = new THREE.Mesh(new THREE.SphereGeometry(0.62, 48, 24), moonMat);

const satellites = [
	satelliteOrbit(9.5, 24, 6, 22, octa),
	satelliteOrbit(13, -12, -14, 36, moon),
];
satellites[1].pivot.rotation.y = 2.2;

// ---------- HUD (SVG) ----------
const reticle = document.getElementById('reticle');
const leaders = document.getElementById('leaders');
{
	const mk = (tag, attrs) => {
		const el = document.createElementNS(SVGNS, tag);
		for (const k in attrs) el.setAttribute(k, attrs[k]);
		reticle.append(el);
		return el;
	};
	mk('circle', { class: 'ring-a', r: 1.12, cx: 0, cy: 0 });
	mk('circle', { class: 'ring-b', r: 1.2, cx: 0, cy: 0 });
	for (let i = 0; i < 72; i++) {
		const a = (i / 72) * Math.PI * 2, major = i % 9 === 0;
		const r0 = 1.2, r1 = major ? 1.27 : 1.23;
		mk('line', {
			class: major ? 'tick major' : 'tick',
			x1: Math.cos(a) * r0, y1: Math.sin(a) * r0, x2: Math.cos(a) * r1, y2: Math.sin(a) * r1,
		});
	}
}

// ---------- cards ----------
const cardLayer = document.getElementById('cards');
const cards = LANDMARKS.map((lm, i) => {
	const el = document.createElement('button');
	el.type = 'button';
	el.className = 'card';
	el.tabIndex = -1;
	for (const [cls, text] of [['card-code', lm.code], ['card-name', lm.name], ['card-meta', `${fmtLatLon(lm.lat, lm.lon)} · ${lm.type.toUpperCase()}`]]) {
		const s = document.createElement('span');
		s.className = cls;
		s.textContent = text;
		el.append(s);
	}
	el.addEventListener('click', () => openDossier(i));
	cardLayer.append(el);

	const line = document.createElementNS(SVGNS, 'polyline');
	line.setAttribute('class', 'leader');
	const ring = document.createElementNS(SVGNS, 'circle');
	ring.setAttribute('class', 'pin-ring');
	ring.setAttribute('r', 8);
	const pin = document.createElementNS(SVGNS, 'circle');
	pin.setAttribute('class', 'pin');
	pin.setAttribute('r', 2.5);
	leaders.append(line, ring, pin);

	return {
		i, lm, el, line, ring, pin,
		local: latLonToVec3(lm.lat, lm.lon, PLANET_RADIUS * 1.004),
		world: new THREE.Vector3(),
		sx: 0, sy: 0, dist: 0,
		x: 0, y: 0, w: 212, h: 64,
		active: false, side: 1,
	};
});

function measureCards() {
	for (const c of cards) {
		c.w = c.el.offsetWidth;
		c.h = c.el.offsetHeight;
	}
}

// ---------- interaction ----------
const cursor = { x: window.innerWidth / 2, y: window.innerHeight / 2 };
window.addEventListener('pointermove', (e) => { cursor.x = e.clientX; cursor.y = e.clientY; });

let yaw = 0, pitch = 0, spinVel = BASE_SPIN;
const drag = { on: false, id: 0, x: 0, y: 0, t: 0, vel: 0 };
canvas.addEventListener('pointerdown', (e) => {
	drag.on = true;
	drag.id = e.pointerId;
	drag.x = e.clientX;
	drag.y = e.clientY;
	drag.t = performance.now();
	drag.vel = 0;
	canvas.setPointerCapture(e.pointerId);
	canvas.classList.add('dragging');
});
canvas.addEventListener('pointermove', (e) => {
	if (!drag.on || e.pointerId !== drag.id) return;
	const now = performance.now();
	const dt = Math.max((now - drag.t) / 1000, 1 / 240);
	const k = 1.4 / Math.max(window.innerHeight, 1) * Math.PI;
	const dYaw = (e.clientX - drag.x) * k;
	yaw += dYaw;
	pitch = THREE.MathUtils.clamp(pitch + (e.clientY - drag.y) * k, -1.1, 1.1);
	drag.vel = THREE.MathUtils.lerp(drag.vel, dYaw / dt, 0.5);
	drag.x = e.clientX;
	drag.y = e.clientY;
	drag.t = now;
});
function endDrag(e) {
	if (!drag.on || e.pointerId !== drag.id) return;
	drag.on = false;
	// Momentum from the flick if the pointer was still moving on release.
	spinVel = performance.now() - drag.t < 80 ? THREE.MathUtils.clamp(drag.vel, -8, 8) : 0;
	canvas.classList.remove('dragging');
}
canvas.addEventListener('pointerup', endDrag);
canvas.addEventListener('pointercancel', endDrag);

// ---------- dossier ----------
const dossier = document.getElementById('dossier');
const dEls = {
	code: dossier.querySelector('.dossier-code'),
	title: dossier.querySelector('#dossier-title'),
	coords: dossier.querySelector('.dossier-coords'),
	type: dossier.querySelector('.dossier-type'),
	text: dossier.querySelector('.dossier-text'),
	track: dossier.querySelector('.carousel-track'),
	caption: dossier.querySelector('.carousel-caption'),
	dots: dossier.querySelector('.carousel-dots'),
	close: dossier.querySelector('.dossier-close'),
	prev: dossier.querySelector('.carousel-prev'),
	next: dossier.querySelector('.carousel-next'),
};
let openIndex = -1, slide = 0, slides = [];

function insetFromRect(r) {
	const W = window.innerWidth, H = window.innerHeight;
	return `inset(${r.top}px ${W - r.right}px ${H - r.bottom}px ${r.left}px)`;
}

function setSlide(n) {
	slide = (n + slides.length) % slides.length;
	dEls.track.style.transform = `translateX(${-slide * 100}%)`;
	dEls.caption.textContent = `${String(slide + 1).padStart(2, '0')}/${String(slides.length).padStart(2, '0')} — ${slides[slide].caption}`;
	[...dEls.dots.children].forEach((b, i) => b.setAttribute('aria-current', i === slide ? 'true' : 'false'));
}

function openDossier(i) {
	const c = cards[i], lm = c.lm;
	openIndex = i;
	dEls.code.textContent = lm.code;
	dEls.title.textContent = lm.name;
	dEls.coords.textContent = fmtLatLon(lm.lat, lm.lon);
	dEls.type.textContent = `${lm.type.toUpperCase()} // SUMMARY`;
	dEls.text.replaceChildren(...lm.summary.map((t) => Object.assign(document.createElement('p'), { textContent: t })));

	slides = lm.images;
	dEls.track.replaceChildren(...slides.map((s) => Object.assign(document.createElement('img'), { src: s.src, alt: s.caption, draggable: false })));
	dEls.dots.replaceChildren(...slides.map((s, n) => {
		const b = document.createElement('button');
		b.type = 'button';
		b.setAttribute('aria-label', `Image ${n + 1}`);
		b.addEventListener('click', () => setSlide(n));
		return b;
	}));
	dEls.track.style.transition = 'none';
	setSlide(0);
	void dEls.track.offsetWidth;
	dEls.track.style.transition = '';

	dossier.classList.add('no-anim');
	dossier.hidden = false;
	dossier.style.clipPath = insetFromRect(c.el.getBoundingClientRect());
	void dossier.offsetWidth;
	dossier.classList.remove('no-anim');
	dossier.style.clipPath = 'inset(0px 0px 0px 0px)';
	dEls.close.focus({ preventScroll: true });
}

function closeDossier() {
	if (openIndex < 0) return;
	const c = cards[openIndex];
	const r = c.active
		? c.el.getBoundingClientRect()
		: { top: window.innerHeight / 2, bottom: window.innerHeight / 2, left: window.innerWidth / 2, right: window.innerWidth / 2 };
	dossier.style.clipPath = insetFromRect(r);
	openIndex = -1;
	dossier.addEventListener('transitionend', function done(e) {
		if (e.propertyName !== 'clip-path') return;
		dossier.removeEventListener('transitionend', done);
		if (openIndex < 0) dossier.hidden = true;
	});
}

dEls.close.addEventListener('click', closeDossier);
dEls.prev.addEventListener('click', () => setSlide(slide - 1));
dEls.next.addEventListener('click', () => setSlide(slide + 1));

// ---------- layout ----------
const vTmp = new THREE.Vector3(), nTmp = new THREE.Vector3(), cTmp = new THREE.Vector3();
const planetCenter = new THREE.Vector3();

function resize() {
	const w = window.innerWidth, h = window.innerHeight;
	renderer.setSize(w, h, false);
	camera.aspect = w / h;
	const vHalf = deg(camera.fov) / 2;
	const hHalf = Math.atan(Math.tan(vHalf) * camera.aspect);
	camDist = PLANET_RADIUS / Math.sin(Math.min(vHalf * 0.52, hHalf * 0.4));
	camera.updateProjectionMatrix();
	measureCards();
}
window.addEventListener('resize', resize);

function toScreen(v, W, H) {
	cTmp.copy(v).project(camera);
	return [(cTmp.x + 1) * 0.5 * W, (1 - cTmp.y) * 0.5 * H];
}

function layoutColumn(items, top, bottom, gap) {
	items.sort((a, b) => a.ty - b.ty);
	let prev = top - gap;
	for (const c of items) {
		c.ty = Math.max(c.ty - c.h / 2, prev + gap);
		prev = c.ty + c.h;
	}
	let next = bottom + gap;
	for (let k = items.length - 1; k >= 0; k--) {
		const c = items[k];
		c.ty = Math.min(c.ty, next - gap - c.h);
		next = c.ty;
	}
	for (const c of items) c.ty = Math.max(c.ty, top);
}

function updateHudAndCards(dt) {
	const W = window.innerWidth, H = window.innerHeight;
	const [cx, cy] = toScreen(planetCenter, W, H);
	const vHalf = deg(camera.fov) / 2;
	const Rs = (H / 2) * (PLANET_RADIUS / Math.sqrt(camDist * camDist - PLANET_RADIUS * PLANET_RADIUS)) / Math.tan(vHalf);

	reticle.setAttribute('transform', `translate(${cx} ${cy}) scale(${Rs}) rotate(${(performance.now() / 1000) * 4})`);

	// Visible landmarks, ranked by screen distance to the cursor.
	const visible = [];
	for (const c of cards) {
		c.world.copy(c.local).applyMatrix4(spinGroup.matrixWorld);
		nTmp.copy(c.world).sub(planetCenter).normalize();
		vTmp.copy(camera.position).sub(c.world).normalize();
		[c.sx, c.sy] = toScreen(c.world, W, H);
		if (nTmp.dot(vTmp) > 0.12) {
			c.dist = Math.hypot(c.sx - cursor.x, c.sy - cursor.y);
			visible.push(c);
		}
	}
	visible.sort((a, b) => a.dist - b.dist);
	const chosen = new Set(visible.slice(0, MAX_CARDS));

	const left = [], right = [];
	for (const c of chosen) {
		c.side = c.sx >= cx ? 1 : -1;
		c.ty = cy + (c.sy - cy) * 1.15;
		(c.side > 0 ? right : left).push(c);
	}
	const top = 78, bottom = H - 16, gap = 8;
	layoutColumn(left, top, bottom, gap);
	layoutColumn(right, top, bottom, gap);

	const ease = 1 - Math.exp(-dt * 10);
	for (const c of cards) {
		const on = chosen.has(c);
		if (on) {
			const tx = c.side > 0
				? Math.min(cx + Rs * 1.3 + 40, W - c.w - 12)
				: Math.max(cx - Rs * 1.3 - 40 - c.w, 12);
			if (!c.active) { c.x = tx; c.y = c.ty; }
			else { c.x += (tx - c.x) * ease; c.y += (c.ty - c.y) * ease; }
			c.el.style.transform = `translate(${c.x.toFixed(1)}px, ${c.y.toFixed(1)}px)`;
			const edgeX = c.side > 0 ? c.x : c.x + c.w;
			const midY = c.y + c.h / 2;
			const elbowX = edgeX - c.side * 26;
			c.line.setAttribute('points', `${c.sx.toFixed(1)},${c.sy.toFixed(1)} ${elbowX.toFixed(1)},${midY.toFixed(1)} ${edgeX.toFixed(1)},${midY.toFixed(1)}`);
			c.pin.setAttribute('cx', c.sx.toFixed(1)); c.pin.setAttribute('cy', c.sy.toFixed(1));
			c.ring.setAttribute('cx', c.sx.toFixed(1)); c.ring.setAttribute('cy', c.sy.toFixed(1));
		}
		if (on !== c.active) {
			c.active = on;
			c.el.classList.toggle('on', on);
			c.el.tabIndex = on ? 0 : -1;
			for (const el of [c.line, c.pin, c.ring]) el.classList.toggle('on', on);
		}
	}
}

// ---------- loop ----------
const timer = new THREE.Timer();
timer.connect(document);
let orbitAngle = deg(50);

function frame(ts) {
	requestAnimationFrame(frame);
	timer.update(ts);
	const dt = Math.min(timer.getDelta(), 0.05);

	orbitAngle += dt * (Math.PI * 2) / ORBIT.period;
	planetAnchor.position.set(ORBIT.a * Math.cos(orbitAngle), 0, ORBIT.b * Math.sin(orbitAngle));

	if (!drag.on) {
		spinVel += (BASE_SPIN - spinVel) * (1 - Math.exp(-dt * 1.2));
		yaw += spinVel * dt;
	}
	spinGroup.rotation.y = yaw;
	pitchGroup.rotation.x = pitch;

	for (const s of satellites) {
		s.pivot.rotation.y += s.speed * dt;
		s.mesh.rotation.x += dt * 0.6;
		s.mesh.rotation.y += dt * 0.9;
	}

	planetAnchor.getWorldPosition(planetCenter);
	camera.position.copy(planetCenter).addScaledVector(CAM_DIR, camDist);
	camera.lookAt(planetCenter);

	scene.updateMatrixWorld();
	updateHudAndCards(dt);
	renderer.render(scene, camera);
}

// Star is at the origin; all lit bodies read its position from here.
for (const m of [planetMaterial, octaMat, moonMat]) m.uniforms.uStarPos.value.set(0, 0, 0);

await document.fonts.ready;
resize();
requestAnimationFrame(frame);
document.getElementById('boot').classList.add('done');
