(() => {
    const stats = document.querySelector('[data-home-stats]');
    const list = document.querySelector('[data-specialties]');
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const format = value => new Intl.NumberFormat(document.documentElement.lang.startsWith('ar') ? 'ar' : 'en').format(value);

    if (stats) {
        let started = false;
        const values = new Map();
        const animate = async () => {
            if (started) return;
            started = true;
            try {
                const response = await fetch('/api/home/statistics', { headers: { Accept: 'application/json' } });
                if (!response.ok) throw new Error('Statistics unavailable');
                const data = await response.json();
                stats.querySelectorAll('[data-stat]').forEach(node => {
                    const value = data[node.dataset.stat];
                    if (Number.isSafeInteger(value) && value >= 0) values.set(node, value);
                });
                const start = performance.now();
                const tick = now => {
                    const progress = reducedMotion.matches ? 1 : Math.min(1, (now - start) / 1000);
                    const eased = 1 - Math.pow(1 - progress, 3);
                    values.forEach((value, node) => { node.textContent = format(Math.round(value * eased)); });
                    if (progress < 1) requestAnimationFrame(tick);
                };
                requestAnimationFrame(tick);
            } catch {
                const error = stats.querySelector('.nabda-stats-error');
                if (error) error.hidden = false;
            }
        };
        if ('IntersectionObserver' in window) {
            const observer = new IntersectionObserver(entries => {
                if (entries.some(entry => entry.isIntersecting)) { observer.disconnect(); animate(); }
            }, { rootMargin: '100px' });
            observer.observe(stats);
        } else animate();
        new MutationObserver(() => values.forEach((value, node) => { node.textContent = format(value); }))
            .observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
    }

    if (!list) return;
    const cards = [...list.querySelectorAll('.nabda-specialty-card')];
    function activate(selected) {
        cards.forEach(card => {
            const active = card === selected;
            card.classList.toggle('is-active', active);
            card.querySelector('.nabda-specialty-toggle').setAttribute('aria-expanded', String(active));
            card.querySelector('.nabda-specialty-details').inert = !active;
        });
    }
    cards.forEach(card => {
        card.addEventListener('pointerenter', event => {
            if (event.pointerType === 'mouse' && window.matchMedia('(hover: hover)').matches) activate(card);
        });
        card.querySelector('.nabda-specialty-toggle').addEventListener('click', () => activate(card));
        card.querySelector('.nabda-specialty-toggle').addEventListener('focus', () => activate(card));
    });
})();
