/* Wiki sidebar, ported from Grava the HUD's js/wiki.js: collapsible branches with remembered state, a table of
   contents from the article's headings, and the drawer on narrow screens. Without JavaScript the tree renders
   expanded and stacked. Re-runs on the After Dark plugin's afterdark:change, which replaces the content region. */
(function () {
	'use strict';
	document.documentElement.classList.add('wiki-js');

	var STORE_KEY = 'hj-wiki-branches';
	var stored = {};
	try { stored = JSON.parse(localStorage.getItem(STORE_KEY)) || {}; } catch (e) { stored = {}; }
	var unmark = null;

	function setOpen(btn, box, open) {
		box.classList.toggle('is-open', open);
		btn.setAttribute('aria-expanded', open ? 'true' : 'false');
	}

	function init() {
		/* --- Collapsible branches --- */
		document.querySelectorAll('.wiki-twist').forEach(function (btn) {
			var id = btn.getAttribute('data-twist');
			var box = document.getElementById(id);
			if (!box) return;
			setOpen(btn, box, id in stored ? stored[id] : box.classList.contains('is-open'));
			btn.addEventListener('click', function () {
				var next = !box.classList.contains('is-open');
				setOpen(btn, box, next);
				stored[id] = next;
				try { localStorage.setItem(STORE_KEY, JSON.stringify(stored)); } catch (e) {}
			});
		});

		/* --- Table of contents from the article's headings --- */
		if (unmark) { window.removeEventListener('scroll', unmark); unmark = null; }
		var tocList = document.querySelector('.wiki-toc-list');
		var tocNav = document.querySelector('.wiki-toc');
		var article = document.querySelector('.wiki-article .wiki-main .hj-prose');
		if (tocList && tocNav && article) {
			var items = [];
			article.querySelectorAll('h2, h3').forEach(function (h, i) {
				if (!h.id) h.id = 'sec-' + i;
				var li = document.createElement('li');
				li.className = 'wiki-toc-item' + (h.tagName === 'H3' ? ' wiki-toc-h3' : '');
				var a = document.createElement('a');
				a.href = '#' + h.id;
				a.textContent = h.textContent;
				li.appendChild(a);
				tocList.appendChild(li);
				items.push({ h: h, a: a });
			});
			if (items.length) {
				tocNav.hidden = false;
				var current = items[0].a;
				unmark = function () {
					current.classList.remove('is-current');
					current = items[0].a;
					for (var i = 0; i < items.length; i++) {
						if (items[i].h.getBoundingClientRect().top <= 110) current = items[i].a;
					}
					current.classList.add('is-current');
				};
				unmark();
				window.addEventListener('scroll', unmark, { passive: true });
			}
		}

		/* --- Drawer on narrow screens --- */
		var drawerBtn = document.querySelector('.wiki-drawer-toggle');
		var layout = document.querySelector('.wiki-layout');
		if (drawerBtn && layout) {
			drawerBtn.addEventListener('click', function () {
				var open = layout.classList.toggle('is-sidebar-open');
				drawerBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
			});
		}
	}

	init();
	document.addEventListener('afterdark:change', init);
})();
