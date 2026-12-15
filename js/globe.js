// The globe scene (templates/partials/globe.html.twig). Reads the system from #hj-globe-data
// (heliojax.php globeJson): a sun, each body on its orbit at its AU, each body's satellites, and the cards
// of the body the page is about. Rebuilds after the After Dark switch swaps that data.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { fillDossier, formatLatLon } from './dossier.js';

// ---------- configuration ----------
const MAX_CARDS = 8;
const PLANET_RADIUS = 5;
const BASE_SPIN = 0.12; // rad/s, fixed planetary rotation
const AXIAL_TILT = THREE.MathUtils.degToRad(18);
const AU = 60; // scene units per AU (orbit semi-major axis)
const ORBIT_RATIO = 46 / 60; // semi-minor / semi-major axis of the drawn orbits
const ORBIT_PERIOD = 300; // seconds per orbit at 1 AU; longer with distance (Kepler: AU^1.5)
const CAM_DIR = new THREE.Vector3(0, 7, 28).normalize();
const SATELLITE = {
	distance: (i) => PLANET_RADIUS * (1.9 + 0.7 * i), // orbit radius, nearest first
	period: (i) => 22 + 14 * i,
	inclination: (i) => [24, -12, 8, -20][i % 4],
	radius: { model: PLANET_RADIUS * 0.19, sphere: PLANET_RADIUS * 0.124 },
};
const SVGNS = 'http://www.w3.org/2000/svg';
const deg = THREE.MathUtils.degToRad;

const css = getComputedStyle(document.documentElement);
const cssColor = (name, fallback) => new THREE.Color().setStyle((css.getPropertyValue(name) || fallback).trim());
const COLORS = {
	bg: new THREE.Color(0x0b0603),
	primary: cssColor('--hj-primary', '#FFB02E'),
	active: cssColor('--hj-active', '#FFD84A'),
	inactive: cssColor('--hj-inactive', '#7A4410'),
	hull: new THREE.Color(0x2b170a),
	pole: new THREE.Color(0x140a04),
};

function latLonToVec3(latDeg, lonDeg, r, out = new THREE.Vector3()) {
	const lat = deg(latDeg), lon = deg(lonDeg), c = Math.cos(lat);
	return out.set(r * c * Math.sin(lon), r * Math.sin(lat), r * c * Math.cos(lon));
}

function readData() {
	return JSON.parse(document.getElementById('hj-globe-data')?.textContent || '{"focus":0,"bodies":[]}');
}

// ---------- renderer / scene ----------
const canvas = document.getElementById('hj-scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.setClearColor(COLORS.bg, 1);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 4000);
let camDist = 30;

// ---------- textures and models ----------
const textureCache = new Map();
const textureLoader = new THREE.TextureLoader();
const gltfLoader = new GLTFLoader();
const blankTexture = new THREE.DataTexture(new Uint8Array([0x1e, 0x0f, 0x06, 0xff]), 1, 1);
blankTexture.colorSpace = THREE.SRGBColorSpace;
blankTexture.needsUpdate = true;

function loadTexture(url, wrapS = THREE.RepeatWrapping) {
	if (!url) return Promise.resolve(null);
	if (!textureCache.has(url)) {
		textureCache.set(url, textureLoader.loadAsync(url).then((tex) => {
			tex.colorSpace = THREE.SRGBColorSpace;
			tex.wrapS = wrapS;
			tex.wrapT = THREE.ClampToEdgeWrapping;
			tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
			return tex;
		}).catch(() => null));
	}
	return textureCache.get(url);
}

// ---------- shaders ----------
const BODY_VERT = /* glsl */ `
	varying vec3 vWorldN;
	varying vec3 vWorldPos;
	varying vec3 vObjPos;
	varying vec2 vUv;
	void main() {
		vObjPos = position;
		vUv = uv;
		vWorldN = normalize(mat3(modelMatrix) * normal);
		vec4 wp = modelMatrix * vec4(position, 1.0);
		vWorldPos = wp.xyz;
		gl_Position = projectionMatrix * viewMatrix * wp;
	}
`;

// Planet: Web Mercator map from object-space direction, lit by the sun, primary-coloured rim.
function planetMaterial() {
	return new THREE.ShaderMaterial({
		uniforms: {
			uMap: { value: blankTexture },
			uRim: { value: COLORS.primary },
			uPole: { value: COLORS.pole },
		},
		vertexShader: BODY_VERT,
		fragmentShader: /* glsl */ `
			uniform sampler2D uMap;
			uniform vec3 uRim, uPole;
			varying vec3 vWorldN;
			varying vec3 vWorldPos;
			varying vec3 vObjPos;
			const float PI = 3.141592653589793;
			const float MAX_LAT = 1.4844222297453324; // Web Mercator limit, 85.0511 deg
			void main() {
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
				vec3 L = normalize(-vWorldPos); // the sun is at the origin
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
}

// Satellites: hull colour or texture (by UV), lit by the sun, rim in the primary colour.
function satelliteMaterial(map) {
	return new THREE.ShaderMaterial({
		uniforms: {
			uMap: { value: map ?? blankTexture },
			uHasMap: { value: map ? 1 : 0 },
			uFill: { value: COLORS.hull },
			uRim: { value: COLORS.primary },
		},
		vertexShader: BODY_VERT,
		fragmentShader: /* glsl */ `
			uniform sampler2D uMap;
			uniform float uHasMap;
			uniform vec3 uFill, uRim;
			varying vec3 vWorldN;
			varying vec3 vWorldPos;
			varying vec2 vUv;
			void main() {
				vec3 N = normalize(vWorldN);
				vec3 L = normalize(-vWorldPos);
				vec3 V = normalize(cameraPosition - vWorldPos);
				vec3 base = mix(uFill, texture2D(uMap, vUv).rgb, uHasMap);
				float light = 0.3 + 0.7 * max(dot(N, L), 0.0);
				float fres = pow(1.0 - max(dot(N, V), 0.0), 2.0);
				gl_FragColor = vec4(base * light + uRim * fres, 1.0);
				#include <tonemapping_fragment>
				#include <colorspace_fragment>
			}
		`,
	});
}

function atmosphereMesh() {
	return new THREE.Mesh(
		new THREE.SphereGeometry(PLANET_RADIUS * 1.07, 96, 48),
		new THREE.ShaderMaterial({
			uniforms: { uColor: { value: COLORS.primary } },
			vertexShader: BODY_VERT,
			fragmentShader: /* glsl */ `
				uniform vec3 uColor;
				varying vec3 vWorldN;
				varying vec3 vWorldPos;
				void main() {
					vec3 V = normalize(cameraPosition - vWorldPos);
					float d = dot(normalize(vWorldN), V);
					float a = 0.55 * pow(smoothstep(0.0, -0.36, d), 3.0);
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
}

// ---------- static scene: sun and starfield ----------
function glowTexture() {
	const c = document.createElement('canvas');
	c.width = c.height = 256;
	const g = c.getContext('2d');
	const grd = g.createRadialGradient(128, 128, 0, 128, 128, 128);
	grd.addColorStop(0, 'rgba(255,255,255,0.9)');
	grd.addColorStop(0.25, 'rgba(255,255,255,0.4)');
	grd.addColorStop(1, 'rgba(255,255,255,0)');
	g.fillStyle = grd;
	g.fillRect(0, 0, 256, 256);
	const t = new THREE.CanvasTexture(c);
	t.colorSpace = THREE.SRGBColorSpace;
	return t;
}
{
	const sun = new THREE.Mesh(
		new THREE.SphereGeometry(4, 48, 24),
		new THREE.ShaderMaterial({
			uniforms: { uCore: { value: new THREE.Color(0xfff1c2) }, uEdge: { value: COLORS.primary } },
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
	scene.add(sun);
	const glow = new THREE.Sprite(new THREE.SpriteMaterial({
		map: glowTexture(), color: COLORS.primary, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true,
	}));
	glow.scale.setScalar(36);
	scene.add(glow);

	const n = 1800, pos = new Float32Array(n * 3);
	const v = new THREE.Vector3();
	for (let i = 0; i < n; i++) {
		v.randomDirection().multiplyScalar(900 + Math.random() * 400);
		pos.set([v.x, v.y, v.z], i * 3);
	}
	const g = new THREE.BufferGeometry();
	g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
	scene.add(new THREE.Points(g, new THREE.PointsMaterial({
		color: COLORS.primary, size: 1.6, sizeAttenuation: false, transparent: true, opacity: 0.55,
	})));
}

function markerTexture() {
	const c = document.createElement('canvas');
	c.width = c.height = 64;
	const g = c.getContext('2d');
	g.strokeStyle = g.fillStyle = '#ffffff';
	g.lineWidth = 6;
	g.beginPath(); g.arc(32, 32, 20, 0, Math.PI * 2); g.stroke();
	g.beginPath(); g.arc(32, 32, 7, 0, Math.PI * 2); g.fill();
	const t = new THREE.CanvasTexture(c);
	t.colorSpace = THREE.SRGBColorSpace;
	return t;
}
const MARKER_TEXTURE = markerTexture();

// ---------- system (rebuilt from the data) ----------
let system = null; // { group, bodies: [...], focus }

function orbitPoints(a, segments = 360) {
	return new THREE.EllipseCurve(0, 0, a, a * ORBIT_RATIO).getPoints(segments).map((p) => new THREE.Vector3(p.x, 0, p.y));
}

function buildGraph(group, maxA) {
	const faint = new THREE.LineBasicMaterial({ color: COLORS.inactive, transparent: true, opacity: 0.45 });
	for (let r = 15; r <= maxA + 30; r += 15) {
		const pts = new THREE.EllipseCurve(0, 0, r, r).getPoints(160).map((p) => new THREE.Vector3(p.x, 0, p.y));
		group.add(new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(pts), faint));
	}
	const spokes = [];
	for (let a = 0; a < 360; a += 30) {
		const v = new THREE.Vector3(Math.cos(deg(a)), 0, Math.sin(deg(a)));
		spokes.push(v.clone().multiplyScalar(8), v.clone().multiplyScalar(maxA + 30));
	}
	group.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(spokes), faint));
}

function buildOrbit(group, a) {
	const line = new THREE.Line(
		new THREE.BufferGeometry().setFromPoints(orbitPoints(a)),
		new THREE.LineDashedMaterial({ color: COLORS.primary, dashSize: 1.6, gapSize: 1.0, transparent: true, opacity: 0.85 }),
	);
	line.computeLineDistances();
	group.add(line);
	const ticks = [];
	const b = a * ORBIT_RATIO;
	for (let d = 0; d < 360; d += 10) {
		const t = deg(d);
		const p = new THREE.Vector3(a * Math.cos(t), 0, b * Math.sin(t));
		const n = new THREE.Vector3(Math.cos(t) / a, 0, Math.sin(t) / b).normalize();
		const len = d % 30 === 0 ? 2.4 : 1.1;
		ticks.push(p.clone().addScaledVector(n, -len), p.clone().addScaledVector(n, len));
	}
	group.add(new THREE.LineSegments(
		new THREE.BufferGeometry().setFromPoints(ticks),
		new THREE.LineBasicMaterial({ color: COLORS.active, transparent: true, opacity: 0.7 }),
	));
}

// A satellite: a sphere, or a model scaled so its bounding sphere has the satellite's radius.
// `surface` is a group whose unit sphere is the satellite's surface: cards on it are placed there.
function buildSatellite(anchor, sat, i) {
	const plane = new THREE.Group();
	plane.rotation.set(deg(SATELLITE.inclination(i)), 0, 0);
	const pivot = new THREE.Group();
	pivot.rotation.y = i * 2.2;
	plane.add(pivot);
	const surface = new THREE.Group();
	const distance = SATELLITE.distance(i);
	surface.position.set(distance, 0, 0);
	pivot.add(surface);
	const path = new THREE.LineLoop(
		new THREE.BufferGeometry().setFromPoints(new THREE.EllipseCurve(0, 0, distance, distance).getPoints(180).map((p) => new THREE.Vector3(p.x, 0, p.y))),
		new THREE.LineDashedMaterial({ color: COLORS.inactive, dashSize: 0.5, gapSize: 0.5, transparent: true, opacity: 0.9 }),
	);
	path.computeLineDistances();
	plane.add(path);
	anchor.add(plane);

	const radius = sat.model ? SATELLITE.radius.model : SATELLITE.radius.sphere;
	surface.scale.setScalar(radius);
	const texture = loadTexture(sat.texture);
	if (sat.model) {
		Promise.all([gltfLoader.loadAsync(sat.model), texture]).then(([gltf, map]) => {
			const model = gltf.scene;
			const box = new THREE.Box3().setFromObject(model);
			const sphere = box.getBoundingSphere(new THREE.Sphere());
			model.position.sub(sphere.center);
			const holder = new THREE.Group();
			holder.scale.setScalar(1 / (sphere.radius || 1));
			holder.add(model);
			model.traverse((o) => {
				if (!o.isMesh) return;
				o.material = satelliteMaterial(map);
				o.add(new THREE.LineSegments(new THREE.EdgesGeometry(o.geometry, 30), new THREE.LineBasicMaterial({ color: COLORS.active })));
			});
			surface.add(holder);
		}).catch(() => surface.add(new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), satelliteMaterial(null))));
	} else {
		const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), satelliteMaterial(null));
		texture.then((map) => { if (map) { mesh.material.uniforms.uMap.value = map; mesh.material.uniforms.uHasMap.value = 1; } });
		surface.add(mesh);
	}
	return { id: sat.id, pivot, surface, radius, speed: (Math.PI * 2) / SATELLITE.period(i) };
}

function buildBody(group, data, index, isFocus) {
	const a = data.au * AU;
	buildOrbit(group, a);
	const anchor = new THREE.Group();
	const pitch = new THREE.Group();
	const tilt = new THREE.Group();
	const spin = new THREE.Group();
	tilt.rotation.z = AXIAL_TILT;
	anchor.add(pitch);
	pitch.add(tilt);
	tilt.add(spin);
	group.add(anchor);

	const material = planetMaterial();
	loadTexture(data.texture).then((map) => {
		if (!map) return;
		map.minFilter = THREE.LinearMipmapLinearFilter;
		map.generateMipmaps = true;
		material.uniforms.uMap.value = map;
	});
	spin.add(new THREE.Mesh(new THREE.SphereGeometry(PLANET_RADIUS, 128, 64), material));
	anchor.add(atmosphereMesh());

	const satellites = data.satellites.map((sat, i) => buildSatellite(anchor, sat, i));

	if (isFocus) {
		const pos = [];
		const v = new THREE.Vector3();
		for (const card of data.cards) {
			if (!card.target || !satellites.some((s) => s.id === card.target)) pos.push(...latLonToVec3(card.lat, card.lon, PLANET_RADIUS * 1.004, v).toArray());
		}
		const g = new THREE.BufferGeometry();
		g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
		spin.add(new THREE.Points(g, new THREE.PointsMaterial({
			map: MARKER_TEXTURE, color: COLORS.active, size: 14, sizeAttenuation: false, transparent: true, depthWrite: false, alphaTest: 0.1,
		})));
	}

	return {
		data, anchor, pitch, spin, satellites, a,
		angle: deg(50) + index * 2.39996, // golden-angle spacing between bodies
		speed: (Math.PI * 2) / (ORBIT_PERIOD * Math.pow(data.au, 1.5)),
	};
}

function disposeTree(obj) {
	obj.traverse((o) => {
		o.geometry?.dispose();
		if (o.material) for (const m of [].concat(o.material)) m.dispose();
	});
}

function buildSystem(data) {
	if (system) {
		scene.remove(system.group);
		disposeTree(system.group);
	}
	const group = new THREE.Group();
	scene.add(group);
	const bodies = data.bodies.map((b, i) => buildBody(group, b, i, i === data.focus));
	buildGraph(group, Math.max(AU, ...bodies.map((b) => b.a)));
	system = { group, bodies, focus: bodies[data.focus] ?? null };
	if (system.focus) {
		// Keep the angle, spin and drag of the focused body across rebuilds.
		system.focus.angle = focusState.angle ?? system.focus.angle;
		focusState.angle = system.focus.angle;
	}
	buildCards(system.focus);
}

// ---------- HUD (SVG) ----------
const reticle = document.querySelector('.hj-reticle');
const leaders = document.querySelector('.hj-leaders');
{
	const mk = (tag, attrs) => {
		const el = document.createElementNS(SVGNS, tag);
		for (const k in attrs) el.setAttribute(k, attrs[k]);
		reticle.append(el);
	};
	mk('circle', { class: 'ring-a', r: 1.12, cx: 0, cy: 0 });
	mk('circle', { class: 'ring-b', r: 1.2, cx: 0, cy: 0 });
	for (let i = 0; i < 72; i++) {
		const a = (i / 72) * Math.PI * 2, major = i % 9 === 0;
		const r0 = 1.2, r1 = major ? 1.27 : 1.23;
		mk('line', { class: major ? 'tick major' : 'tick', x1: Math.cos(a) * r0, y1: Math.sin(a) * r0, x2: Math.cos(a) * r1, y2: Math.sin(a) * r1 });
	}
}

// ---------- cards ----------
const cardLayer = document.getElementById('hj-cards');
let cards = [];

function buildCards(body) {
	for (const c of cards) { c.el.remove(); c.line.remove(); c.ring.remove(); c.pin.remove(); }
	cards = [];
	if (!body) return;
	cards = body.data.cards.map((card) => {
		const sat = body.satellites.find((s) => s.id === card.target) ?? null;
		const el = document.createElement('button');
		el.type = 'button';
		el.className = 'hj-card';
		el.tabIndex = -1;
		if (card.preview) {
			const img = document.createElement('img');
			img.className = 'hj-card__preview';
			img.src = card.preview;
			img.alt = '';
			img.addEventListener('load', measureCards);
			el.append(img);
		}
		const meta = [formatLatLon(card.lat, card.lon), card.subtitle.toUpperCase()].filter(Boolean).join(' · ');
		for (const [cls, text] of [['hj-card__code', card.code], ['hj-card__name', card.title], ['hj-card__meta', meta]]) {
			if (!text) continue;
			const s = document.createElement('span');
			s.className = cls;
			s.textContent = text;
			el.append(s);
		}
		cardLayer.append(el);
		const line = document.createElementNS(SVGNS, 'polyline');
		line.setAttribute('class', 'hj-leader');
		const ring = document.createElementNS(SVGNS, 'circle');
		ring.setAttribute('class', 'hj-pin-ring');
		ring.setAttribute('r', 8);
		const pin = document.createElementNS(SVGNS, 'circle');
		pin.setAttribute('class', 'hj-pin');
		pin.setAttribute('r', 2.5);
		leaders.append(line, ring, pin);
		const c = {
			card, el, line, ring, pin,
			frame: sat ? sat.surface : body.spin,
			centre: sat ? sat.surface : body.anchor,
			local: latLonToVec3(card.lat, card.lon, sat ? 1.02 : PLANET_RADIUS * 1.004),
			onSatellite: !!sat,
			world: new THREE.Vector3(), centreWorld: new THREE.Vector3(),
			sx: 0, sy: 0, dist: 0, x: 0, y: 0, w: 212, h: 64, ty: 0,
			active: false, side: 1,
		};
		el.addEventListener('click', () => openDossier(c));
		return c;
	});
	measureCards();
}

function measureCards() {
	for (const c of cards) {
		c.w = c.el.offsetWidth;
		c.h = c.el.offsetHeight;
	}
}

// ---------- interaction ----------
const cursor = { x: window.innerWidth / 2, y: window.innerHeight / 2 };
window.addEventListener('pointermove', (e) => { cursor.x = e.clientX; cursor.y = e.clientY; });

const focusState = { yaw: 0, pitch: 0, spinVel: BASE_SPIN, angle: null };
const drag = { on: false, id: 0, x: 0, y: 0, t: 0, vel: 0, x0: 0, y0: 0, t0: 0 };

// Tapping the focused planet shows or hides its cards. A tap is a press and release that moves under
// TAP_SLOP pixels within TAP_TIME ms; anything else is a drag. The choice is kept per body (by page URL)
// until the page is left, across After Dark rebuilds.
const TAP_SLOP = 6, TAP_TIME = 350;
const cardsHidden = new Set();
const planetDisc = { x: 0, y: 0, r: 0 };
const cardsOff = () => !!system?.focus && cardsHidden.has(system.focus.data.url);

canvas.addEventListener('pointerdown', (e) => {
	const now = performance.now();
	Object.assign(drag, { on: true, id: e.pointerId, x: e.clientX, y: e.clientY, t: now, vel: 0, x0: e.clientX, y0: e.clientY, t0: now });
	canvas.setPointerCapture(e.pointerId);
	canvas.classList.add('is-dragging');
});
canvas.addEventListener('pointermove', (e) => {
	if (!drag.on || e.pointerId !== drag.id) return;
	const now = performance.now();
	const dt = Math.max((now - drag.t) / 1000, 1 / 240);
	const k = (1.4 / Math.max(window.innerHeight, 1)) * Math.PI;
	const dYaw = (e.clientX - drag.x) * k;
	focusState.yaw += dYaw;
	focusState.pitch = THREE.MathUtils.clamp(focusState.pitch + (e.clientY - drag.y) * k, -1.1, 1.1);
	drag.vel = THREE.MathUtils.lerp(drag.vel, dYaw / dt, 0.5);
	Object.assign(drag, { x: e.clientX, y: e.clientY, t: now });
});
function endDrag(e) {
	if (!drag.on || e.pointerId !== drag.id) return;
	drag.on = false;
	canvas.classList.remove('is-dragging');
	const tap = e.type === 'pointerup'
		&& Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) < TAP_SLOP
		&& performance.now() - drag.t0 < TAP_TIME;
	if (tap) {
		if (system?.focus && Math.hypot(e.clientX - planetDisc.x, e.clientY - planetDisc.y) <= planetDisc.r) {
			const key = system.focus.data.url;
			if (cardsHidden.has(key)) cardsHidden.delete(key); else cardsHidden.add(key);
		}
		return; // a tap keeps the current spin
	}
	// Momentum from the flick if the pointer was still moving on release.
	focusState.spinVel = performance.now() - drag.t < 80 ? THREE.MathUtils.clamp(drag.vel, -8, 8) : 0;
}
canvas.addEventListener('pointerup', endDrag);
canvas.addEventListener('pointercancel', endDrag);

// ---------- dossier ----------
const dossier = document.getElementById('hj-dossier');
let openCard = null;

function insetFromRect(r) {
	const W = window.innerWidth, H = window.innerHeight;
	return `inset(${r.top}px ${W - r.right}px ${H - r.bottom}px ${r.left}px)`;
}

function openDossier(c) {
	openCard = c;
	fillDossier(dossier, c.card);
	dossier.classList.add('no-anim');
	dossier.hidden = false;
	dossier.style.clipPath = insetFromRect(c.el.getBoundingClientRect());
	void dossier.offsetWidth;
	dossier.classList.remove('no-anim');
	dossier.style.clipPath = 'inset(0px 0px 0px 0px)';
	dossier.querySelector('.hj-dossier__close').focus({ preventScroll: true });
}

function closeDossier() {
	if (!openCard) return;
	const W = window.innerWidth, H = window.innerHeight;
	const r = openCard.active && openCard.el.isConnected
		? openCard.el.getBoundingClientRect()
		: { top: H / 2, bottom: H / 2, left: W / 2, right: W / 2 };
	dossier.style.clipPath = insetFromRect(r);
	openCard = null;
	dossier.querySelectorAll('video').forEach((v) => v.pause());
	dossier.addEventListener('transitionend', function done(e) {
		if (e.propertyName !== 'clip-path') return;
		dossier.removeEventListener('transitionend', done);
		if (!openCard) dossier.hidden = true;
	});
}
dossier.querySelector('.hj-dossier__close').addEventListener('click', closeDossier);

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

// Whether the segment from the camera to p passes through the focused planet.
function hiddenByPlanet(p) {
	const d = vTmp.copy(p).sub(camera.position);
	const len = d.length();
	d.divideScalar(len);
	const oc = nTmp.copy(camera.position).sub(planetCenter);
	const b = oc.dot(d);
	const disc = b * b - (oc.lengthSq() - PLANET_RADIUS * PLANET_RADIUS);
	if (disc < 0) return false;
	const t = -b - Math.sqrt(disc);
	return t > 0 && t < len - 0.01;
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
	const Rs = ((H / 2) * (PLANET_RADIUS / Math.sqrt(camDist * camDist - PLANET_RADIUS * PLANET_RADIUS))) / Math.tan(vHalf);
	Object.assign(planetDisc, { x: cx, y: cy, r: Rs });
	reticle.setAttribute('transform', `translate(${cx} ${cy}) scale(${Rs}) rotate(${(performance.now() / 1000) * 4})`);

	// Visible landmarks, ranked by screen distance to the cursor.
	const visible = [];
	for (const c of cards) {
		c.world.copy(c.local).applyMatrix4(c.frame.matrixWorld);
		c.centre.getWorldPosition(c.centreWorld);
		nTmp.copy(c.world).sub(c.centreWorld).normalize();
		vTmp.copy(camera.position).sub(c.world).normalize();
		const facing = nTmp.dot(vTmp);
		[c.sx, c.sy] = toScreen(c.world, W, H);
		if (facing > 0.12 && !(c.onSatellite && hiddenByPlanet(c.world))) {
			c.dist = Math.hypot(c.sx - cursor.x, c.sy - cursor.y);
			visible.push(c);
		}
	}
	visible.sort((a, b) => a.dist - b.dist);
	const chosen = new Set(cardsOff() ? [] : visible.slice(0, MAX_CARDS));

	const left = [], right = [];
	for (const c of chosen) {
		c.side = c.sx >= cx ? 1 : -1;
		c.ty = cy + (c.sy - cy) * 1.15;
		(c.side > 0 ? right : left).push(c);
	}
	layoutColumn(left, 78, H - 16, 8);
	layoutColumn(right, 78, H - 16, 8);

	const ease = 1 - Math.exp(-dt * 10);
	for (const c of cards) {
		const on = chosen.has(c);
		if (on) {
			const tx = c.side > 0 ? Math.min(cx + Rs * 1.3 + 40, W - c.w - 12) : Math.max(cx - Rs * 1.3 - 40 - c.w, 12);
			if (!c.active) { c.x = tx; c.y = c.ty; } else { c.x += (tx - c.x) * ease; c.y += (c.ty - c.y) * ease; }
			c.el.style.transform = `translate(${c.x.toFixed(1)}px, ${c.y.toFixed(1)}px)`;
			const edgeX = c.side > 0 ? c.x : c.x + c.w;
			const midY = c.y + c.h / 2;
			const elbowX = edgeX - c.side * 26;
			c.line.setAttribute('points', `${c.sx.toFixed(1)},${c.sy.toFixed(1)} ${elbowX.toFixed(1)},${midY.toFixed(1)} ${edgeX.toFixed(1)},${midY.toFixed(1)}`);
			for (const dot of [c.pin, c.ring]) { dot.setAttribute('cx', c.sx.toFixed(1)); dot.setAttribute('cy', c.sy.toFixed(1)); }
		}
		if (on !== c.active) {
			c.active = on;
			c.el.classList.toggle('is-on', on);
			c.el.tabIndex = on ? 0 : -1;
			for (const el of [c.line, c.pin, c.ring]) el.classList.toggle('is-on', on);
		}
	}
}

// ---------- loop ----------
const timer = new THREE.Timer();
timer.connect(document);

function frame(ts) {
	requestAnimationFrame(frame);
	timer.update(ts);
	const dt = Math.min(timer.getDelta(), 0.05);
	if (!system) return;

	for (const body of system.bodies) {
		body.angle += dt * body.speed;
		body.anchor.position.set(body.a * Math.cos(body.angle), 0, body.a * ORBIT_RATIO * Math.sin(body.angle));
		if (body === system.focus) {
			if (!drag.on) {
				focusState.spinVel += (BASE_SPIN - focusState.spinVel) * (1 - Math.exp(-dt * 1.2));
				focusState.yaw += focusState.spinVel * dt;
			}
			body.spin.rotation.y = focusState.yaw;
			body.pitch.rotation.x = focusState.pitch;
			focusState.angle = body.angle;
		} else {
			body.spin.rotation.y += BASE_SPIN * dt;
		}
		for (const s of body.satellites) {
			s.pivot.rotation.y += s.speed * dt;
			s.surface.rotation.x += dt * 0.6;
			s.surface.rotation.y += dt * 0.9;
		}
	}

	if (system.focus) system.focus.anchor.getWorldPosition(planetCenter);
	camera.position.copy(planetCenter).addScaledVector(CAM_DIR, camDist);
	camera.lookAt(planetCenter);

	scene.updateMatrixWorld();
	updateHudAndCards(dt);
	renderer.render(scene, camera);
}

document.addEventListener('afterdark:change', () => {
	if (openCard) closeDossier();
	buildSystem(readData());
});

await document.fonts.ready;
buildSystem(readData());
resize();
requestAnimationFrame(frame);
document.getElementById('hj-boot').classList.add('is-done');
