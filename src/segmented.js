// Wires a .c-segmented radiogroup: click or arrow keys select a segment.
// Only the selected segment is in the Tab order, as for native radio buttons.
// Each button carries its value in data-<valueKey>.
export function initSegmented(group, valueKey, onChange) {
    const buttons = [...group.querySelectorAll('.c-segmented__btn')];

    function select(value) {
        buttons.forEach(btn => {
            const on = btn.dataset[valueKey] === value;
            btn.classList.toggle('is-selected', on);
            btn.setAttribute('aria-checked', String(on));
            btn.tabIndex = on ? 0 : -1;
        });
    }

    function pick(btn) {
        if (btn.classList.contains('is-selected')) {return;}
        select(btn.dataset[valueKey]);
        onChange(btn.dataset[valueKey]);
    }

    buttons.forEach((btn, i) => {
        btn.addEventListener('click', () => pick(btn));
        btn.addEventListener('keydown', e => {
            const step = {ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1}[e.key];
            if (!step) {return;}
            e.preventDefault();
            const next = buttons[(i + step + buttons.length) % buttons.length];
            next.focus();
            pick(next);
        });
    });

    select(buttons.find(b => b.classList.contains('is-selected'))?.dataset[valueKey]);
    return {
        get value() {return buttons.find(b => b.classList.contains('is-selected'))?.dataset[valueKey];},
        set value(v) {select(v);},
    };
}
