import { loadChart } from './lazy_lib';
import { toggleModal } from './modal-handler';
import { getCurrentCurrency as currentCurrency } from './firebase';
import { formatCurrency, getCurrencySymbol } from './formatCurrency';
import { showToast } from './toast';
import { summarizeTotals, summarizeItems, summarizePaymentMethods, dayKey, bucketRevenueByDay, bucketRevenueByHour } from './sales_metrics';
import { allOrders, onOrdersChanged } from './orders_store';

// The From/To range being viewed, or null when a chip (Today, Last 7 days...) is active.
let customRange = null;
let chartInstance = null;
let chartRenderId = 0;
// The range and the bar titles of the chart on screen, used to keep the zoom when a new order redraws the same range.
let chartRangeKey = '';
let chartTitles = [];
// A zoom never leaves fewer bars than this on screen.
const MIN_VISIBLE_BARS = 3;
// The plugin changes the visible range by (factor - 1): 1.25 removes a quarter of the bars and 2/3 adds a third, so one click out undoes one click in.
const ZOOM_IN_FACTOR = 1.25;
const ZOOM_OUT_FACTOR = 2 / 3;
let topItemsSortKey = 'revenue';
let topItemsSortDir = 'desc';
let topItemsRows = [];

// "21 Dec" under each bar; the full date shows in the tooltip, because a long range can cross a year.
const SHORT_DATE = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' });
const FULL_DATE = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });

export function initInsights(user){
    if(!user){ return; }
    setupToolBar();
    onOrdersChanged(handleOrdersChanged);
}

// Charts are only drawn while the modal is open. Opening it always redraws, so nothing is missed.
function handleOrdersChanged(){
    if (!document.getElementById('sales-insights-modal').classList.contains('is-hidden')) {redrawCurrentRange();}
}

function redrawCurrentRange(){
    if (customRange) {filterOrders(customRange.startDate, customRange.endDate); return;}
    const activeChip = document.querySelector('.c-chip.is-active');
    filterOrders(getStartDate(activeChip ? activeChip.dataset.range : 'today'), new Date());
}

function getStartDate(range) {                            
    const d = new Date();
    // Every range starts at midnight and includes today, so "Last 7 days" is 7 full calendar days.
    d.setHours(0, 0, 0, 0);
    if (range === "7d") {d.setDate(d.getDate() - 6);}
    else if (range === "30d") {d.setDate(d.getDate() - 29);}
    else if (range === "month") {d.setDate(1);}
    return d;
}                                                            

// The From/To boxes always show the range on screen, also when a chip picked it.
function showChipRangeInInputs(){
    const activeChip = document.querySelector('.c-chip.is-active');
    document.getElementById('js-sales-from').value = dayKey(getStartDate(activeChip ? activeChip.dataset.range : 'today'));
    document.getElementById('js-sales-to').value = dayKey(new Date());
}

function setupToolBar(){
    document.getElementById('sales-insights-open').addEventListener('click', () => {
        if (!customRange) {showChipRangeInInputs();}
        toggleModal('sales-insights-modal');
        toggleModal('features-modal');
        loadChart().catch(() => {});
        // Opening the modal always shows the whole range, not the zoom from the last visit.
        chartRangeKey = '';
        redrawCurrentRange();
    });
    const chips = document.querySelectorAll('.c-chip');
    chips.forEach(chip => {
        chip.addEventListener('click', () => {
            chips.forEach(c=> { c.classList.remove('is-active'); })
            chip.classList.add('is-active');
            customRange = null;
            showChipRangeInInputs();
            redrawCurrentRange();
        });
    });

    document.getElementById('js-sales-range-form').addEventListener('submit', applyCustomRange);
    document.getElementById('js-sales-zoom-in').addEventListener('click', () => {if (chartInstance) {chartInstance.zoom({ x: ZOOM_IN_FACTOR }, 'zoom');}});
    document.getElementById('js-sales-zoom-out').addEventListener('click', () => {if (chartInstance) {chartInstance.zoom({ x: ZOOM_OUT_FACTOR }, 'zoom');}});
    document.getElementById('js-sales-zoom-reset').addEventListener('click', () => {if (chartInstance) {chartInstance.resetZoom('zoom');}});
    setupTopItemsSort();
}

function setupTopItemsSort(){
    const headers = document.querySelectorAll('.c-sales__col-sortable');
    headers.forEach(th => {
        th.addEventListener('click', () => {
            const key = th.dataset.sort;
            if (key === topItemsSortKey) {
                topItemsSortDir = topItemsSortDir === 'desc' ? 'asc' : 'desc';
            } else {
                topItemsSortKey = key;
                topItemsSortDir = 'desc';
            }
            headers.forEach(h => {
                h.classList.toggle('is-active', h.dataset.sort === topItemsSortKey);
                h.classList.toggle('is-asc', h.dataset.sort === topItemsSortKey && topItemsSortDir === 'asc');
            });
            renderTopItemsTable();
        });
    });
}

function parseDateInput(value){
    if (!value) return null;
    const [y, m, d] = value.split('-').map(Number);
    return new Date(y, m - 1, d);
}

function applyCustomRange(event){
    event.preventDefault();
    const fromInput = document.getElementById('js-sales-from');
    const toInput = document.getElementById('js-sales-to');
    const startDate = parseDateInput(fromInput.value);
    const endDate = parseDateInput(toInput.value);

    if (!startDate || !endDate) {
        showToast('Please pick both a From and a To date.', 'error');
        return;
    }
    if (startDate > endDate) {
        showToast('"From" date must be on or before "To" date.', 'error');
        return;
    }

    document.querySelectorAll('.c-chip').forEach(c => c.classList.remove('is-active'));
    customRange = { startDate, endDate };
    redrawCurrentRange();
}

function fillTopItemsTable(filtered_orders){
    topItemsRows = summarizeItems(filtered_orders);
    renderTopItemsTable();
}

function renderTopItemsTable(){
    const tbody = document.getElementById('js-sales-top-items');
    const emptyState = document.getElementById('js-sales-top-empty');

    if (topItemsRows.length === 0) {
        tbody.replaceChildren();
        tbody.parentElement.hidden = true;
        emptyState.hidden = false;
        return;
    }
    tbody.parentElement.hidden = false;
    emptyState.hidden = true;

    const dir = topItemsSortDir === 'asc' ? 1 : -1;
    const sorted = [...topItemsRows].sort((a, b) => (a[topItemsSortKey] - b[topItemsSortKey]) * dir);

    tbody.replaceChildren();
    sorted.forEach((row, i) => {
        const tableRow = document.createElement('tr');
        const tableData1 = document.createElement('td');
        tableData1.className = 'c-sales__col-rank';
        tableData1.textContent = i + 1;
        const tableData2 = document.createElement('td');
        tableData2.textContent = row.name;
        const tableData3 = document.createElement('td');
        tableData3.className = 'c-sales__col-num';
        tableData3.textContent = row.unitsSold;
        const tableData4 = document.createElement('td');
        tableData4.className = 'c-sales__col-num';
        tableData4.textContent = `${getCurrencySymbol(currentCurrency())} ${formatCurrency(row.revenue, currentCurrency())}`;
        tableRow.appendChild(tableData1);
        tableRow.appendChild(tableData2);
        tableRow.appendChild(tableData3);
        tableRow.appendChild(tableData4);
        tbody.appendChild(tableRow);
    });
}

function fillInKPI(filtered_orders){
    const totals = summarizeTotals(filtered_orders);

    const symbol = getCurrencySymbol(currentCurrency());
    document.getElementById('js-kpi-revenue').textContent = `${symbol} ${formatCurrency(totals.netRevenue, currentCurrency())}`;
    document.getElementById('js-kpi-orders').textContent = totals.totalOrders;
    document.getElementById('js-kpi-items').textContent = totals.itemsSold;
    document.getElementById('js-kpi-aov').textContent = `${symbol} ${formatCurrency(totals.aov, currentCurrency())}`;
    document.getElementById('js-kpi-profit').textContent = `${symbol} ${formatCurrency(totals.profit, currentCurrency())}`;
    // Margin is profit as a part of net revenue: the same profit on more sales is a lower margin.
    document.getElementById('js-kpi-margin').textContent = `${formatShare(totals.margin)} margin`;
}

function createText(tag, className, text){
    const el = document.createElement(tag);
    el.className = className;
    el.textContent = text;
    return el;
}

// A small but real share must not read as 0%.
function formatShare(share){
    if (share > 0 && share < 0.01) {return '<1%';}
    return `${Math.round(share * 100)}%`;
}

function fillPaymentMethods(filtered_orders){
    const list = document.getElementById('js-sales-payments');
    const emptyState = document.getElementById('js-sales-payments-empty');
    const isEmpty = filtered_orders.length === 0;
    list.hidden = isEmpty;
    emptyState.hidden = !isEmpty;
    if (isEmpty) {list.replaceChildren(); return;}

    const currency = currentCurrency();
    const symbol = getCurrencySymbol(currency);
    const items = summarizePaymentMethods(filtered_orders).map(row => {
        const item = document.createElement('li');
        item.className = 'c-sales__payment';
        const bar = document.createElement('span');
        bar.className = 'c-sales__payment-bar';
        bar.setAttribute('aria-hidden', 'true');
        const fill = document.createElement('span');
        fill.className = 'c-sales__payment-fill';
        fill.style.width = `${Math.min(Math.max(row.share, 0), 1) * 100}%`;
        bar.append(fill);
        // The order count sits beside the method name, so it cannot be read as a note on the percent.
        const label = createText('span', 'c-sales__payment-label', row.label);
        label.append(createText('span', 'c-sales__payment-orders', `${row.orders} ${row.orders === 1 ? 'order' : 'orders'}`));
        item.append(label, createText('span', 'c-sales__payment-amount', `${symbol} ${formatCurrency(row.netRevenue, currency)}`), createText('span', 'c-sales__payment-share', formatShare(row.share)), bar);
        return item;
    });
    list.replaceChildren(...items);
}

function filterOrders(startingDate, endDate){
    const rangeEnd = new Date(endDate);
    const isMidnight = rangeEnd.getHours() === 0 && rangeEnd.getMinutes() === 0 && rangeEnd.getSeconds() === 0 && rangeEnd.getMilliseconds() === 0;
    if (isMidnight) { rangeEnd.setHours(23, 59, 59, 999); }

    let filteredOrder = [];
    allOrders.forEach(order => {
        let orderDate = order.createdAt.toDate();
        if(orderDate >= startingDate && orderDate <= rangeEnd){ filteredOrder.push(order); }
    });

    fillInKPI(filteredOrder);
    fillPaymentMethods(filteredOrder);
    renderChart(filteredOrder, startingDate, rangeEnd);
    fillTopItemsTable(filteredOrder);
}

// What the chart draws: one bar per hour when the range is one day, otherwise one bar per day.
function chartBars(filtered_orders, startDate, endDate, isOneDay){
    if (isOneDay) {
        const rows = bucketRevenueByHour(filtered_orders);
        const hh = (hour) => String(hour).padStart(2, '0');
        return { labels: rows.map(row => `${hh(row.hour)}:00`), titles: rows.map(row => `${hh(row.hour)}:00 to ${hh(row.hour)}:59`), values: rows.map(row => row.netRevenue) };
    }
    const rows = bucketRevenueByDay(filtered_orders, startDate, endDate);
    return { labels: rows.map(row => SHORT_DATE.format(row.date)), titles: rows.map(row => FULL_DATE.format(row.date)), values: rows.map(row => row.netRevenue) };
}

// Shows the zoom buttons only while a chart exists, and turns off the ones that can do nothing.
function syncZoomControls(){
    document.getElementById('js-sales-zoom').hidden = !chartInstance;
    if (!chartInstance) {return;}
    const { min, max } = chartInstance.scales.x;
    const isZoomed = chartInstance.isZoomedOrPanned();
    document.getElementById('js-sales-zoom-in').disabled = max - min + 1 <= MIN_VISIBLE_BARS;
    document.getElementById('js-sales-zoom-out').disabled = !isZoomed;
    document.getElementById('js-sales-zoom-reset').disabled = !isZoomed;
    chartInstance.canvas.classList.toggle('is-pannable', isZoomed);
}

async function renderChart(filtered_orders, startDate, endDate){
    const canvas = document.getElementById('charts-design');
    const emptyState = document.getElementById('js-sales-chart-empty');
    // Chart.js downloads on first use, so a newer call can start while this one waits. Only the newest call may draw.
    const renderId = ++chartRenderId;
    const isOneDay = dayKey(startDate) === dayKey(endDate);
    document.getElementById('js-sales-chart-hint').textContent = isOneDay ? 'Hourly totals' : 'Daily totals';

    // A new order redraws the same range. Remember the zoomed bars by title, because the hourly bars can shift by one place.
    const rangeKey = `${dayKey(startDate)}|${dayKey(endDate)}`;
    const keptZoom = chartInstance && rangeKey === chartRangeKey && chartInstance.isZoomedOrPanned() ? { min: chartTitles[chartInstance.scales.x.min], max: chartTitles[chartInstance.scales.x.max] } : null;
    chartRangeKey = rangeKey;

    if (chartInstance) { chartInstance.destroy(); chartInstance = null; }
    canvas.classList.remove('is-pannable');
    syncZoomControls();

    if (filtered_orders.length === 0) {
        canvas.hidden = true;
        emptyState.hidden = false;
        return;
    }
    canvas.hidden = false;
    emptyState.hidden = true;

    const { labels, titles, values } = chartBars(filtered_orders, startDate, endDate, isOneDay);

    let Chart;
    try {Chart = await loadChart();}
    catch {showToast('Could not load the chart. Check your connection and try again.', 'error'); return;}
    if (renderId !== chartRenderId) {return;}

    // Chart.js draws on a canvas and cannot read CSS variables, so pass it the active theme's colours.
    const theme = getComputedStyle(document.documentElement);
    const axisColor = theme.getPropertyValue('--clr-text-secondary').trim();
    const gridColor = theme.getPropertyValue('--clr-border').trim();

    chartInstance = new Chart(canvas, {
        type: 'bar',
        data: {
            labels,
            datasets: [{
                label: 'Net Revenue',
                data: values,
                backgroundColor: theme.getPropertyValue('--clr-button-active').trim(),
                borderRadius: 4,
            }],
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            // The plugin and the zoom buttons update the chart in 'zoom' mode. Short, so the bars follow the fingers.
            transitions: { zoom: { animation: { duration: 200 } } },
            plugins: {
                legend: { display: false },
                // Drag moves the chart and pinch zooms it. The wheel needs Ctrl, so a plain wheel still scrolls the modal. A trackpad pinch arrives as Ctrl + wheel.
                zoom: {
                    // A drag moves the bars with no animation. An animation that still runs would move them back, so stop it first.
                    pan: { enabled: true, mode: 'x', onPanStart: ({ chart }) => {chart.stop();}, onPan: syncZoomControls },
                    zoom: { mode: 'x', wheel: { enabled: true, modifierKey: 'ctrl' }, pinch: { enabled: true }, onZoom: syncZoomControls, onZoomComplete: syncZoomControls },
                    limits: { x: { min: 'original', max: 'original', minRange: MIN_VISIBLE_BARS - 1 } },
                },
                tooltip: {
                    callbacks: {
                        title: (items) => titles[items[0].dataIndex],
                        label: (ctx) => `${getCurrencySymbol(currentCurrency())} ${formatCurrency(ctx.parsed.y, currentCurrency())}`,
                    },
                },
            },
            scales: {
                x: { ticks: { color: axisColor }, grid: { color: gridColor } },
                y: {
                    beginAtZero: true,
                    ticks: { color: axisColor, callback: (v) => `${getCurrencySymbol(currentCurrency())} ${formatCurrency(v, currentCurrency())}` },
                    grid: { color: gridColor },
                },
            },
        },
    });
    chartTitles = titles;
    if (keptZoom) {
        const min = titles.indexOf(keptZoom.min);
        const max = titles.indexOf(keptZoom.max);
        // Stop the first draw's animation, or it moves the bars back to the unzoomed places.
        if (min !== -1 && max !== -1) {chartInstance.stop(); chartInstance.zoomScale('x', { min, max }, 'none');}
    }
    syncZoomControls();
}

