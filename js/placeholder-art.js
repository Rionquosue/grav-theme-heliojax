// Procedural placeholder art: a fictional world's elevation field, its Mercator
// topographic texture, and per-landmark carousel plates. Replace with real
// images by pointing TOPO_TEXTURE_URL (main.js) and landmark `images` at files.

const TAU = Math.PI * 2;
const SEED = 0x4e1105;

function mulberry32(a) {
	return () => {
		a |= 0;
		a = (a + 0x6d2b79f5) | 0;
		let t = Math.imul(a ^ (a >>> 15), 1 | a);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

const perm = (() => {
	const rand = mulberry32(SEED);
	const p = Array.from({ length: 256 }, (_, i) => i);
	for (let i = 255; i > 0; i--) {
		const j = Math.floor(rand() * (i + 1));
		[p[i], p[j]] = [p[j], p[i]];
	}
	const out = new Uint8Array(512);
	for (let i = 0; i < 512; i++) out[i] = p[i & 255];
	return out;
})();

const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
const lerp = (t, a, b) => a + t * (b - a);

function grad(hash, x, y, z) {
	const h = hash & 15;
	const u = h < 8 ? x : y;
	const v = h < 4 ? y : h === 12 || h === 14 ? x : z;
	return ((h & 1) === 0 ? u : -u) + ((h & 2) === 0 ? v : -v);
}

function noise3(x, y, z) {
	let X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z);
	x -= X; y -= Y; z -= Z;
	X &= 255; Y &= 255; Z &= 255;
	const u = fade(x), v = fade(y), w = fade(z);
	const A = perm[X] + Y, AA = perm[A] + Z, AB = perm[A + 1] + Z;
	const B = perm[X + 1] + Y, BA = perm[B] + Z, BB = perm[B + 1] + Z;
	return lerp(w,
		lerp(v,
			lerp(u, grad(perm[AA], x, y, z), grad(perm[BA], x - 1, y, z)),
			lerp(u, grad(perm[AB], x, y - 1, z), grad(perm[BB], x - 1, y - 1, z))),
		lerp(v,
			lerp(u, grad(perm[AA + 1], x, y, z - 1), grad(perm[BA + 1], x - 1, y, z - 1)),
			lerp(u, grad(perm[AB + 1], x, y - 1, z - 1), grad(perm[BB + 1], x - 1, y - 1, z - 1))));
}

// Elevation on the unit sphere. > 0 is land, < 0 is sea. Roughly -0.6 .. 0.9.
export function elevationXYZ(x, y, z) {
	const wx = noise3(x * 1.3 + 5.2, y * 1.3 + 1.3, z * 1.3 + 9.1) * 0.45;
	const wy = noise3(x * 1.3 + 8.7, y * 1.3 + 2.8, z * 1.3 + 4.4) * 0.45;
	const wz = noise3(x * 1.3 + 1.9, y * 1.3 + 7.5, z * 1.3 + 3.6) * 0.45;
	const px = x + wx, py = y + wy, pz = z + wz;
	let h = 0, amp = 0.55, f = 1.25;
	for (let o = 0; o < 6; o++) {
		h += amp * noise3(px * f + o * 17.1, py * f, pz * f);
		f *= 2.07;
		amp *= 0.5;
	}
	const ridge = 1 - Math.abs(noise3(px * 3.4 + 40, py * 3.4, pz * 3.4));
	if (h > 0) h += h * ridge * ridge * 0.9;
	return h - 0.02;
}

// lat/lon in radians; same axis convention as main.js latLonToVec3.
export function elevation(lat, lon) {
	const c = Math.cos(lat);
	return elevationXYZ(c * Math.sin(lon), Math.sin(lat), c * Math.cos(lon));
}

export const METRES_PER_UNIT = 9000;

// ---------- colour helpers (sRGB bytes) ----------
const hex = (s) => [parseInt(s.slice(1, 3), 16), parseInt(s.slice(3, 5), 16), parseInt(s.slice(5, 7), 16)];
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const C = {
	seaDeep: hex('#0a0503'), seaShallow: hex('#1e0f06'),
	landLow: hex('#2a1608'), landHigh: hex('#5c2d0c'),
	contour: hex('#d8691a'), index: hex('#ffb02e'), coast: hex('#ffd84a'),
	bathy: hex('#4a240c'), graticule: hex('#6a3610'),
};

const LAND_STEP = 0.045;
const SEA_STEP = 0.09;
const level = (v) => (v >= 0 ? Math.floor(v / LAND_STEP) : -1 - Math.floor(-v / SEA_STEP));

function baseColour(v) {
	return v >= 0
		? mix(C.landLow, C.landHigh, Math.min(v / 0.6, 1))
		: mix(C.seaShallow, C.seaDeep, Math.min(-v / 0.45, 1));
}

// Paints contours/coast/fill for a height grid into ImageData.
function paintContours(img, h, W, H, wrapX, gratRow, gratCol) {
	const d = img.data;
	const lv = new Int16Array(W * H);
	for (let i = 0; i < W * H; i++) lv[i] = level(h[i]);
	for (let y = 0; y < H; y++) {
		const yd = y < H - 1 ? y + 1 : y;
		for (let x = 0; x < W; x++) {
			const xr = x < W - 1 ? x + 1 : wrapX ? 0 : x;
			const i = y * W + x, r = y * W + xr, dn = yd * W + x;
			const v = h[i];
			const land = v >= 0;
			let col = baseColour(v);
			if ((gratRow && gratRow[y]) || (gratCol && gratCol[x])) col = mix(col, C.graticule, 0.45);
			if (land !== (h[r] >= 0) || land !== (h[dn] >= 0)) col = C.coast;
			else if (lv[i] !== lv[r] || lv[i] !== lv[dn]) {
				if (land) col = Math.max(lv[i], lv[r], lv[dn]) % 5 === 0 ? C.index : C.contour;
				else col = C.bathy;
			}
			const o = i * 4;
			d[o] = col[0]; d[o + 1] = col[1]; d[o + 2] = col[2]; d[o + 3] = 255;
		}
	}
}

// Mercator (Web Mercator, ±85.0511° lat) topographic texture, size x size.
// Row 0 = north. Column 0 = longitude -180°.
export function buildMercatorTexture(size = 2048) {
	const G = size / 2;
	const grid = new Float32Array(G * G);
	for (let gy = 0; gy < G; gy++) {
		const lat = Math.atan(Math.sinh(Math.PI * (1 - (2 * (gy + 0.5)) / G)));
		const c = Math.cos(lat), s = Math.sin(lat);
		for (let gx = 0; gx < G; gx++) {
			const lon = ((gx + 0.5) / G) * TAU - Math.PI;
			grid[gy * G + gx] = elevationXYZ(c * Math.sin(lon), s, c * Math.cos(lon));
		}
	}
	const W = size, H = size;
	const h = new Float32Array(W * H);
	for (let y = 0; y < H; y++) {
		const gyf = Math.min(Math.max((y + 0.5) / 2 - 0.5, 0), G - 1);
		const y0 = Math.floor(gyf), y1 = Math.min(y0 + 1, G - 1), ty = gyf - y0;
		for (let x = 0; x < W; x++) {
			const gxf = (x + 0.5) / 2 - 0.5;
			const xf = Math.floor(gxf), tx = gxf - xf;
			const x0 = (xf + G) % G, x1 = (xf + 1 + G) % G;
			const a = lerp(tx, grid[y0 * G + x0], grid[y0 * G + x1]);
			const b = lerp(tx, grid[y1 * G + x0], grid[y1 * G + x1]);
			h[y * W + x] = lerp(ty, a, b);
		}
	}
	const latDeg = (y) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / H))) * 180) / Math.PI;
	const gratRow = new Uint8Array(H);
	for (let y = 0; y < H; y++) gratRow[y] = Math.floor(latDeg(y) / 15) !== Math.floor(latDeg(y + 1) / 15) ? 1 : 0;
	const gratCol = new Uint8Array(W);
	for (let x = 0; x < W; x++) gratCol[x] = Math.floor((x / W) * 24) !== Math.floor(((x + 1) / W) * 24) ? 1 : 0;

	const canvas = document.createElement('canvas');
	canvas.width = W; canvas.height = H;
	const ctx = canvas.getContext('2d');
	const img = ctx.createImageData(W, H);
	paintContours(img, h, W, H, true, gratRow, gratCol);
	ctx.putImageData(img, 0, 0);
	return canvas;
}

// ---------- carousel plates ----------
const PLATE_W = 960, PLATE_H = 600;
const FONT = '"VT323", monospace';
const AMBER = '#ffb02e', ORANGE = '#ff7a1a', YELLOW = '#ffd84a', DIM = 'rgba(255,176,46,0.35)';

function plateCanvas() {
	const c = document.createElement('canvas');
	c.width = PLATE_W; c.height = PLATE_H;
	return c;
}

function frameAndLabel(ctx, title, sub) {
	ctx.strokeStyle = AMBER;
	ctx.lineWidth = 2;
	ctx.strokeRect(14, 14, PLATE_W - 28, PLATE_H - 28);
	ctx.fillStyle = 'rgba(14,7,4,0.82)';
	ctx.fillRect(14, 14, PLATE_W - 28, 40);
	ctx.fillStyle = AMBER;
	ctx.font = `28px ${FONT}`;
	ctx.textBaseline = 'middle';
	ctx.fillText(title, 28, 35);
	ctx.textAlign = 'right';
	ctx.fillStyle = YELLOW;
	ctx.fillText(sub, PLATE_W - 28, 35);
	ctx.textAlign = 'left';
	// corner ticks
	ctx.strokeStyle = YELLOW;
	const t = 18;
	for (const [x, y, sx, sy] of [[14, 14, 1, 1], [PLATE_W - 14, 14, -1, 1], [14, PLATE_H - 14, 1, -1], [PLATE_W - 14, PLATE_H - 14, -1, -1]]) {
		ctx.beginPath();
		ctx.moveTo(x, y + sy * t); ctx.lineTo(x, y); ctx.lineTo(x + sx * t, y);
		ctx.stroke();
	}
}

function scanlines(ctx) {
	ctx.fillStyle = 'rgba(0,0,0,0.22)';
	for (let y = 0; y < PLATE_H; y += 3) ctx.fillRect(0, y, PLATE_W, 1);
}

function crosshair(ctx, x, y, r) {
	ctx.strokeStyle = YELLOW;
	ctx.lineWidth = 2;
	ctx.beginPath();
	ctx.arc(x, y, r, 0, TAU);
	ctx.moveTo(x - r * 2, y); ctx.lineTo(x - r * 0.5, y);
	ctx.moveTo(x + r * 0.5, y); ctx.lineTo(x + r * 2, y);
	ctx.moveTo(x, y - r * 2); ctx.lineTo(x, y - r * 0.5);
	ctx.moveTo(x, y + r * 0.5); ctx.lineTo(x, y + r * 2);
	ctx.stroke();
}

// Local equirectangular region around (lat, lon), spanLat degrees tall.
function regionHeights(lat, lon, spanLatDeg, W, H) {
	const spanLat = (spanLatDeg * Math.PI) / 180;
	const spanLon = (spanLat * (W / H)) / Math.max(Math.cos(lat), 0.25);
	const h = new Float32Array(W * H);
	for (let y = 0; y < H; y++) {
		const la = Math.max(Math.min(lat + (0.5 - (y + 0.5) / H) * spanLat, Math.PI / 2), -Math.PI / 2);
		for (let x = 0; x < W; x++) h[y * W + x] = elevation(la, lon + ((x + 0.5) / W - 0.5) * spanLon);
	}
	return h;
}

function surveyPlate(lat, lon, code) {
	const c = plateCanvas();
	const ctx = c.getContext('2d');
	const W = PLATE_W, H = PLATE_H;
	const h = regionHeights(lat, lon, 14, W, H);
	const img = ctx.createImageData(W, H);
	paintContours(img, h, W, H, false, null, null);
	ctx.putImageData(img, 0, 0);
	scanlines(ctx);
	crosshair(ctx, W / 2, H / 2, 16);
	frameAndLabel(ctx, `SURVEY // LOCAL TOPOGRAPHY`, code);
	ctx.fillStyle = AMBER;
	ctx.font = `24px ${FONT}`;
	ctx.fillText(`CONTOUR ${Math.round(LAND_STEP * METRES_PER_UNIT)} M  ·  SPAN 14° LAT`, 28, H - 34);
	return c.toDataURL('image/png');
}

function profilePlate(lat, lon, code) {
	const c = plateCanvas();
	const ctx = c.getContext('2d');
	const W = PLATE_W, H = PLATE_H;
	ctx.fillStyle = '#120904';
	ctx.fillRect(0, 0, W, H);
	const left = 70, right = W - 40, top = 90, bottom = H - 70;
	ctx.strokeStyle = 'rgba(255,176,46,0.15)';
	ctx.lineWidth = 1;
	for (let i = 0; i <= 10; i++) {
		const x = left + ((right - left) * i) / 10;
		ctx.beginPath(); ctx.moveTo(x, top); ctx.lineTo(x, bottom); ctx.stroke();
	}
	for (let i = 0; i <= 6; i++) {
		const y = top + ((bottom - top) * i) / 6;
		ctx.beginPath(); ctx.moveTo(left, y); ctx.lineTo(right, y); ctx.stroke();
	}
	const N = 480, span = (80 * Math.PI) / 180;
	const samples = [];
	for (let i = 0; i < N; i++) samples.push(elevation(lat, lon + (i / (N - 1) - 0.5) * span));
	const lo = -0.6, hi = 1.0;
	const yOf = (v) => bottom - ((v - lo) / (hi - lo)) * (bottom - top);
	const xOf = (i) => left + (i / (N - 1)) * (right - left);
	ctx.beginPath();
	ctx.moveTo(xOf(0), bottom);
	samples.forEach((v, i) => ctx.lineTo(xOf(i), yOf(v)));
	ctx.lineTo(xOf(N - 1), bottom);
	ctx.closePath();
	ctx.fillStyle = 'rgba(255,122,26,0.22)';
	ctx.fill();
	ctx.beginPath();
	samples.forEach((v, i) => (i ? ctx.lineTo(xOf(i), yOf(v)) : ctx.moveTo(xOf(i), yOf(v))));
	ctx.strokeStyle = AMBER;
	ctx.lineWidth = 2.5;
	ctx.stroke();
	ctx.setLineDash([8, 6]);
	ctx.strokeStyle = YELLOW;
	ctx.lineWidth = 1.5;
	ctx.beginPath(); ctx.moveTo(left, yOf(0)); ctx.lineTo(right, yOf(0)); ctx.stroke();
	ctx.beginPath(); ctx.moveTo(W / 2, top); ctx.lineTo(W / 2, bottom); ctx.stroke();
	ctx.setLineDash([]);
	const here = samples[Math.floor(N / 2)];
	ctx.fillStyle = YELLOW;
	ctx.beginPath(); ctx.arc(xOf(Math.floor(N / 2)), yOf(here), 6, 0, TAU); ctx.fill();
	ctx.font = `24px ${FONT}`;
	ctx.fillStyle = AMBER;
	ctx.fillText('SEA LEVEL', left + 6, yOf(0) - 12);
	ctx.fillText(`ELEV ${Math.round(here * METRES_PER_UNIT).toLocaleString('en-US')} M`, W / 2 + 12, top + 18);
	ctx.fillText('-40°', left - 10, bottom + 30);
	ctx.textAlign = 'right';
	ctx.fillText('+40°', right + 10, bottom + 30);
	ctx.textAlign = 'left';
	scanlines(ctx);
	frameAndLabel(ctx, 'ELEVATION PROFILE // E–W TRANSECT', code);
	return c.toDataURL('image/png');
}

function scanPlate(lat, lon, code) {
	const c = plateCanvas();
	const ctx = c.getContext('2d');
	const W = PLATE_W / 3, H = PLATE_H / 3;
	const h = regionHeights(lat, lon, 50, W, H);
	const small = document.createElement('canvas');
	small.width = W; small.height = H;
	const sctx = small.getContext('2d');
	const img = sctx.createImageData(W, H);
	const d = img.data;
	const dark = hex('#0d0603'), lit = hex('#ffb02e'), sea = hex('#1a0c05');
	for (let y = 0; y < H; y++) {
		for (let x = 0; x < W; x++) {
			const i = y * W + x;
			const v = h[i];
			const gx = h[y * W + Math.min(x + 1, W - 1)] - h[y * W + Math.max(x - 1, 0)];
			const gy = h[Math.min(y + 1, H - 1) * W + x] - h[Math.max(y - 1, 0) * W + x];
			const shade = Math.min(Math.max(0.5 - (gx - gy) * 6, 0), 1);
			const col = v >= 0 ? mix(dark, lit, 0.15 + 0.75 * shade * Math.min(0.4 + v, 1)) : mix(sea, dark, Math.min(-v * 2, 1));
			const o = i * 4;
			d[o] = col[0]; d[o + 1] = col[1]; d[o + 2] = col[2]; d[o + 3] = 255;
		}
	}
	sctx.putImageData(img, 0, 0);
	ctx.imageSmoothingEnabled = false;
	ctx.drawImage(small, 0, 0, PLATE_W, PLATE_H);
	scanlines(ctx);
	ctx.strokeStyle = YELLOW;
	ctx.lineWidth = 2;
	ctx.strokeRect(PLATE_W / 2 - 70, PLATE_H / 2 - 70, 140, 140);
	crosshair(ctx, PLATE_W / 2, PLATE_H / 2, 8);
	frameAndLabel(ctx, 'ORBITAL SCAN // REGIONAL RELIEF', code);
	ctx.fillStyle = AMBER;
	ctx.font = `24px ${FONT}`;
	ctx.fillText('SPAN 50° LAT  ·  HILLSHADE', 28, PLATE_H - 34);
	return c.toDataURL('image/png');
}

// Returns [{ src, caption }] for a landmark (lat/lon in degrees).
export function renderPlates(lm, code) {
	const lat = (lm.lat * Math.PI) / 180, lon = (lm.lon * Math.PI) / 180;
	return [
		{ src: surveyPlate(lat, lon, code), caption: 'Local topographic survey' },
		{ src: profilePlate(lat, lon, code), caption: 'East–west elevation transect' },
		{ src: scanPlate(lat, lon, code), caption: 'Regional orbital relief scan' },
	];
}
