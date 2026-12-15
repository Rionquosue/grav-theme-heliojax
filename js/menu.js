// Top-right menu button: shows and hides the menu panel (templates/partials/base.html.twig).
const button = document.querySelector('.hj-menu-btn');
const menu = document.getElementById('hj-menu');

button?.addEventListener('click', () => {
	const open = menu.hidden;
	menu.hidden = !open;
	button.setAttribute('aria-expanded', String(open));
});
