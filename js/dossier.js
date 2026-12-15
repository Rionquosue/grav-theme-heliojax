// The expanded card (templates/partials/dossier.html.twig): its carousel, and filling it from a card's
// data for the globe. A dossier rendered filled in (the Card page) sets up its carousel on load.

const state = new WeakMap();

export function formatLatLon(lat, lon) {
	const f = (v, p, n) => `${Math.abs(v).toFixed(2)}°${v >= 0 ? p : n}`;
	return `${f(lat, 'N', 'S')} ${f(lon, 'E', 'W')}`;
}

function show(root, n) {
	const s = state.get(root);
	const slides = [...s.track.children];
	if (!slides.length) return;
	s.index = (n + slides.length) % slides.length;
	s.track.style.transform = `translateX(${-s.index * 100}%)`;
	slides.forEach((el, i) => { if (i !== s.index && el.tagName === 'VIDEO') el.pause(); });
	const caption = slides[s.index].dataset.caption || '';
	const count = `${String(s.index + 1).padStart(2, '0')}/${String(slides.length).padStart(2, '0')}`;
	s.caption.textContent = caption ? `${count} — ${caption}` : count;
	[...s.dots.children].forEach((b, i) => b.setAttribute('aria-current', i === s.index ? 'true' : 'false'));
}

/** Builds the dots for the slides in the track and shows the first. */
export function setupCarousel(root) {
	let s = state.get(root);
	if (!s) {
		s = {
			track: root.querySelector('.hj-carousel__track'),
			caption: root.querySelector('.hj-carousel__caption'),
			dots: root.querySelector('.hj-carousel__dots'),
			prev: root.querySelector('.hj-carousel__prev'),
			next: root.querySelector('.hj-carousel__next'),
			index: 0,
		};
		state.set(root, s);
		s.prev.addEventListener('click', () => show(root, s.index - 1));
		s.next.addEventListener('click', () => show(root, s.index + 1));
	}
	const slides = [...s.track.children];
	root.querySelector('.hj-carousel').hidden = slides.length === 0;
	s.prev.hidden = s.next.hidden = slides.length < 2;
	s.dots.replaceChildren(...slides.map((_, n) => {
		const b = document.createElement('button');
		b.type = 'button';
		b.setAttribute('aria-label', `Item ${n + 1}`);
		b.addEventListener('click', () => show(root, n));
		return b;
	}));
	s.track.style.transition = 'none';
	show(root, 0);
	void s.track.offsetWidth;
	s.track.style.transition = '';
}

/** Fills the dossier with a card's data (heliojax.php card()). */
export function fillDossier(root, card) {
	root.querySelector('.hj-dossier__code').textContent = card.code;
	root.querySelector('.hj-dossier__title').textContent = card.title;
	root.querySelector('.hj-dossier__coords').textContent = formatLatLon(card.lat, card.lon);
	root.querySelector('.hj-dossier__type').textContent = `${card.subtitle ? `${card.subtitle.toUpperCase()} // ` : ''}SUMMARY`;
	// Page content rendered by Grav from the site's own pages.
	root.querySelector('.hj-dossier__text').innerHTML = card.html;
	root.querySelector('.hj-carousel__track').replaceChildren(...card.carousel.map((m) => {
		const el = document.createElement(m.type === 'video' ? 'video' : 'img');
		el.src = m.url;
		el.dataset.caption = m.caption || '';
		if (m.type === 'video') {
			el.controls = true;
			el.preload = 'metadata';
		} else {
			el.alt = m.alt || '';
			el.draggable = false;
		}
		return el;
	}));
	setupCarousel(root);
}

function initStatic() {
	document.querySelectorAll('.hj-dossier.is-static').forEach(setupCarousel);
}
initStatic();
document.addEventListener('afterdark:change', initStatic);
