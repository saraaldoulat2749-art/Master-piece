(() => {
    const background = document.querySelector('[data-brain-scroll]');
    const hero = background?.closest('.hero');
    const track = hero?.closest('[data-hero-track]');
    const image = background?.querySelector('img');
    if (!hero || !track || !image || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    const count = 150;
    const cache = new Map();
    const pending = new Set();
    const failed = new Set();
    const canvas = document.createElement('canvas');
    canvas.className = 'hero-brain-canvas';
    canvas.setAttribute('aria-hidden', 'true');
    const context = canvas.getContext('2d', { alpha: false });
    if (!context) return;
    background.appendChild(canvas);
    let current = 0, target = 0, animation = 0, previousTime = 0;
    let lastPaint = -1, canvasWidth = 0, canvasHeight = 0;
    track.classList.add('is-brain-scroll');

    function url(index) {
        return '/images/home/brain-scroll/' + String(index + 1).padStart(3, '0') + '.webp';
    }

    function load(index) {
        if (index < 0 || index >= count || cache.has(index) || pending.has(index) || failed.has(index)) return;
        pending.add(index);
        const frame = new Image();
        frame.onload = async () => {
            // Keep the previous frame visible until the next one is decoded.
            try { if (frame.decode) await frame.decode(); }
            catch { pending.delete(index); failed.add(index); return; }
            pending.delete(index);
            cache.set(index, frame);
            if (Math.abs(index - Math.round(current)) <= 1) schedule();
            if (cache.size > 24) {
                const farthest = [...cache.keys()].sort((a, b) => Math.abs(b - current) - Math.abs(a - current))[0];
                cache.delete(farthest);
            }
        };
        frame.onerror = () => { pending.delete(index); failed.add(index); };
        frame.src = url(index);
    }

    function schedule() {
        if (!animation) animation = requestAnimationFrame(render);
    }

    function paint(position) {
        const width = background.clientWidth;
        const height = background.clientHeight;
        if (!width || !height) return;
        const scale = Math.min(window.devicePixelRatio || 1, 2);
        const pixelWidth = Math.round(width * scale);
        const pixelHeight = Math.round(height * scale);
        const resized = pixelWidth !== canvasWidth || pixelHeight !== canvasHeight;
        const lower = Math.floor(position);
        const upper = Math.min(count - 1, lower + 1);
        const first = cache.get(lower);
        const second = cache.get(upper);
        if (!first || (!resized && position === lastPaint)) return;
        if (resized) {
            canvas.width = canvasWidth = pixelWidth;
            canvas.height = canvasHeight = pixelHeight;
        }
        function draw(frame) {
            const ratio = Math.max(pixelWidth / frame.naturalWidth, pixelHeight / frame.naturalHeight);
            const w = frame.naturalWidth * ratio, h = frame.naturalHeight * ratio;
            context.drawImage(frame, (pixelWidth - w) / 2, (pixelHeight - h) / 2, w, h);
        }
        context.globalAlpha = 1;
        draw(first);
        if (second && upper !== lower) {
            context.globalAlpha = position - lower;
            draw(second);
            context.globalAlpha = 1;
        }
        background.classList.add('is-canvas-ready');
        lastPaint = second ? position : -1;
    }

    function render(time) {
        animation = 0;
        const elapsed = previousTime ? Math.min(64, time - previousTime) : 16;
        previousTime = time;
        current += (target - current) * (1 - Math.exp(-elapsed / 90));
        if (Math.abs(target - current) < .06) current = target;
        const position = Math.max(0, Math.min(count - 1, current));
        const index = Math.floor(position);
        for (const offset of [0, 1, -1, 2, -2, 3]) load(index + offset);
        paint(position);
        if (current !== target) schedule();
        else previousTime = 0;
    }

    function measure() {
        const rect = track.getBoundingClientRect();
        const scrollDistance = Math.max(1, track.offsetHeight - hero.offsetHeight);
        // Finish just before the sticky hero releases the next section.
        target = Math.max(0, Math.min(1, -rect.top / (scrollDistance * .9))) * (count - 1);
        if (-rect.top >= scrollDistance * .98) current = target;
        schedule();
    }

    function measureHero() {
        track.style.setProperty('--hero-height', hero.offsetHeight + 'px');
        lastPaint = -1;
        measure();
    }

    window.addEventListener('scroll', measure, { passive: true });
    window.addEventListener('resize', measureHero, { passive: true });
    if ('ResizeObserver' in window) new ResizeObserver(measureHero).observe(hero);
    measureHero();
})();
