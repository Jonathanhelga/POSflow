// A text input with its own dropdown list: the user picks a suggestion or types any value.
// getGroups() is called each time the list opens, so it always reflects the latest data.
// It returns [{label, options: [string]}]; empty groups are skipped.
//
// The input keeps focus the whole time. The highlighted option is announced to screen
// readers through aria-activedescendant, the standard pattern for an editable combobox.

let nextId = 0;

export function attachCombobox(input, getGroups, {toggleLabel = 'Show suggestions'} = {}) {
    const id = `combobox-${++nextId}`;

    const wrap = document.createElement('div');
    wrap.className = 'c-combobox';
    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'c-combobox__toggle';
    toggle.tabIndex = -1;
    toggle.setAttribute('aria-label', toggleLabel);
    const list = document.createElement('div');
    list.className = 'c-combobox__list';
    list.id = `${id}-list`;
    list.setAttribute('role', 'listbox');
    list.hidden = true;
    input.replaceWith(wrap);
    wrap.append(input, toggle, list);

    input.setAttribute('role', 'combobox');
    input.setAttribute('aria-autocomplete', 'list');
    input.setAttribute('aria-controls', list.id);
    input.setAttribute('aria-expanded', 'false');

    let options = [];
    let active = -1;

    // Draws the groups whose options contain the query. Returns false when nothing matches.
    function render(query) {
        const q = query.trim().toLowerCase();
        const current = input.value.trim().toLowerCase();
        const frag = document.createDocumentFragment();
        options = [];
        getGroups().forEach((group, g) => {
            const matches = q ? group.options.filter(o => o.toLowerCase().includes(q)) : group.options;
            if (matches.length === 0) {return;}
            const box = document.createElement('div');
            box.setAttribute('role', 'group');
            box.setAttribute('aria-labelledby', `${id}-g${g}`);
            const head = document.createElement('div');
            head.className = 'c-combobox__group';
            head.id = `${id}-g${g}`;
            head.textContent = group.label;
            box.appendChild(head);
            for (const value of matches) {
                const opt = document.createElement('div');
                opt.className = 'c-combobox__option';
                opt.id = `${id}-o${options.length}`;
                opt.setAttribute('role', 'option');
                opt.setAttribute('aria-selected', String(value.toLowerCase() === current));
                opt.textContent = value;
                box.appendChild(opt);
                options.push(opt);
            }
            frag.appendChild(box);
        });
        list.replaceChildren(frag);
        return options.length > 0;
    }

    function setActive(i) {
        options[active]?.classList.remove('is-active');
        active = i;
        const opt = options[active];
        if (!opt) {input.removeAttribute('aria-activedescendant'); return;}
        opt.classList.add('is-active');
        input.setAttribute('aria-activedescendant', opt.id);
        opt.scrollIntoView({block: 'nearest'});
    }

    function isOpen() {return !list.hidden;}

    // An empty query shows every option, with the current value highlighted.
    function open(query) {
        if (input.disabled || input.readOnly) {return;}
        if (!render(query)) {close(); return;}
        list.hidden = false;
        wrap.classList.add('is-open');
        input.setAttribute('aria-expanded', 'true');
        active = -1;
        setActive(options.findIndex(o => o.getAttribute('aria-selected') === 'true'));
    }

    function close() {
        list.hidden = true;
        wrap.classList.remove('is-open');
        input.setAttribute('aria-expanded', 'false');
        setActive(-1);
    }

    // Fires 'input' so listeners (the "Sold as 1, 2, 3 ..." hint) see the picked value.
    function pick(opt) {
        input.value = opt.textContent;
        close();
        input.dispatchEvent(new Event('input', {bubbles: true}));
    }

    input.addEventListener('input', e => {if (e.isTrusted) {open(input.value);}});
    input.addEventListener('blur', close);
    input.addEventListener('keydown', e => {
        if (e.key === 'ArrowDown') {
            e.preventDefault();
            if (!isOpen()) {open(''); return;}
            setActive(Math.min(active + 1, options.length - 1));
        }
        else if (e.key === 'ArrowUp' && isOpen()) {e.preventDefault(); setActive(Math.max(active - 1, 0));}
        else if (e.key === 'Enter' && isOpen() && active !== -1) {e.preventDefault(); pick(options[active]);}
        else if (e.key === 'Escape' && isOpen()) {e.preventDefault(); e.stopPropagation(); close();}
        else if (e.key === 'Tab') {close();}
    });

    // preventDefault on mousedown keeps focus in the input, so blur does not close the list first.
    toggle.addEventListener('mousedown', e => e.preventDefault());
    toggle.addEventListener('click', () => {
        if (isOpen()) {close(); return;}
        input.focus();
        open('');
    });
    list.addEventListener('mousedown', e => e.preventDefault());
    list.addEventListener('click', e => {
        const opt = e.target.closest('.c-combobox__option');
        if (opt) {pick(opt);}
    });

    return {close};
}
