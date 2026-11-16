// Server copy of isStockTracked in src/item_type.js. The server cannot import from src/.
// It is read from the order line, which records whether the item was tracked when it
// was sold. Lines from before that field existed have none, and were all tracked.
function isStockTracked(line) {return line?.trackStock !== false;}

// Indexes of the order lines whose stock a delete should put back.
function linesToRestock(lines) {return lines.flatMap((line, i) => (isStockTracked(line) ? [i] : []));}

module.exports = { isStockTracked, linesToRestock };
