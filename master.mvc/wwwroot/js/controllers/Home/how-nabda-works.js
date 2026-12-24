(() => {
    const section = document.querySelector('[data-nabda-how]');
    if (!section) return;
    const tabs = [...section.querySelectorAll('[role="tab"]')];
    const panels = tabs.map(tab => document.getElementById(tab.getAttribute('aria-controls')));
    let selected = 0;
    section.dataset.ready = 'true';

    function select(index, focus = false) {
        if (index === selected) { if (focus) tabs[index].focus(); return; }
        selected = index;
        tabs.forEach((tab, i) => {
            const active = i === index;
            tab.setAttribute('aria-selected', String(active));
            tab.tabIndex = active ? 0 : -1;
            panels[i].hidden = !active;
        });
        if (focus) tabs[index].focus();
    }
    tabs.forEach((tab, index) => {
        tab.addEventListener('click', () => select(index));
        tab.addEventListener('keydown', event => {
            const rtl = document.documentElement.dir === 'rtl';
            let next;
            if (event.key === 'ArrowRight') next = index + (rtl ? -1 : 1);
            else if (event.key === 'ArrowLeft') next = index + (rtl ? 1 : -1);
            else if (event.key === 'Home') next = 0;
            else if (event.key === 'End') next = tabs.length - 1;
            else return;
            event.preventDefault();
            select((next + tabs.length) % tabs.length, true);
        });
    });
})();
