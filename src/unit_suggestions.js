// Offered in the Unit dropdown, as full singular words so they read right in "Price per piece".
// The owner can still type any unit that is not here.
const BASE_UNITS = ['piece', 'box', 'pack', 'dozen', 'set', 'pair', 'sheet', 'roll', 'sack', 'bag', 'bottle', 'can', 'portion', 'meter', 'centimeter', 'foot', 'kilogram', 'gram', 'liter', 'milliliter'];

// Items saved before units were written in full may say "pcs" or "kg". The list shows the
// full word for those, so the same unit is not offered twice. The saved item is not changed.
const FULL_NAMES = {pcs: 'piece', pc: 'piece', m: 'meter', cm: 'centimeter', ft: 'foot', kg: 'kilogram', g: 'gram', l: 'liter', ml: 'milliliter'};

// Groups for the Unit combobox (src/combobox.js): units this shop already uses, most
// used first, so a custom unit typed once ("zak") is offered on the next item; then
// the common units the shop has not used yet. Units that differ only in case
// ("Sheet", "sheet") count as one, spelled the way the shop used it first.
export function unitGroups(items) {
    const counts = new Map();
    for (const item of items) {
        const typed = (item.unit ?? '').trim();
        if (!typed) {continue;}
        const unit = FULL_NAMES[typed.toLowerCase()] ?? typed;
        const key = unit.toLowerCase();
        const entry = counts.get(key) ?? {unit, count: 0};
        entry.count++;
        counts.set(key, entry);
    }
    const yours = [...counts.values()].sort((a, b) => b.count - a.count || a.unit.localeCompare(b.unit)).map(e => e.unit);
    const common = BASE_UNITS.filter(u => !counts.has(u));
    return [{label: 'Your units', options: yours}, {label: 'Common units', options: common}];
}
