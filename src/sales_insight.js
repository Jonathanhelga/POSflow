import { loadChart } from './lazy_lib';
import { toggleModal } from './modal-handler';
import { getCurrentCurrency as currentCurrency } from './firebase';
import { formatCurrency, getCurrencySymbol } from './formatCurrency';
import { showToast } from './toast';
import { orderNetRevenue, summarizeTotals, summarizeItems } from './sales_metrics';
import { allOrders, onOrdersChanged } from './orders_store';

// The From/To range being viewed, or null when a chip (Today, Last 7 days...) is active.
let customRange = null;
let chartInstance = null;
let chartRenderId = 0;
let topItemsSortKey = 'revenue';
let topItemsSortDir = 'desc';
let topItemsRows = [];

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
    if (range === "today") { d.setHours(0, 0, 0, 0); } 
    else if (range === "7d") {d.setDate(d.getDate() - 7); } 
    else if (range === "30d") {d.setDate(d.getDate() - 30); } 
    else if (range === "month") { d.setDate(1); d.setHours(0, 0, 0, 0); }
    return d;
}                                                            

function setupToolBar(){
    document.getElementById('sales-insights-open').addEventListener('click', () => {
        if (!customRange) {
            document.getElementById('js-sales-from').value = todayInputValue();
            document.getElementById('js-sales-to').value = todayInputValue();
        }
        toggleModal('sales-insights-modal');
        toggleModal('features-modal');
        loadChart().catch(() => {});
        redrawCurrentRange();
    });
    const chips = document.querySelectorAll('.c-chip');
    chips.forEach(chip => {
        chip.addEventListener('click', () => {
            chips.forEach(c=> { c.classList.remove('is-active'); })
            chip.classList.add('is-active');
            customRange = null;
            redrawCurrentRange();
        });
    });

    document.getElementById('js-sales-range-form').addEventListener('submit', applyCustomRange);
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

// Local YYYY-MM-DD for today, matching what <input type="date"> expects.
function todayInputValue(){
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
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
    renderChart(filteredOrder, startingDate, rangeEnd);
    fillTopItemsTable(filteredOrder);
}

function dayKey(date){
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
}

function bucketRevenueByDay(filtered_orders, startDate, endDate){
    const buckets = new Map();
    const cursor = new Date(startDate);
    cursor.setHours(0, 0, 0, 0);
    const stop = new Date(endDate);
    stop.setHours(0, 0, 0, 0);
    while (cursor <= stop) {
        buckets.set(dayKey(cursor), 0);
        cursor.setDate(cursor.getDate() + 1);
    }

    filtered_orders.forEach(order => {
        const key = dayKey(order.createdAt.toDate());
        if (buckets.has(key)) { buckets.set(key, buckets.get(key) + orderNetRevenue(order)); }
    });

    return { labels: [...buckets.keys()], values: [...buckets.values()] };
}

async function renderChart(filtered_orders, startDate, endDate){
    const canvas = document.getElementById('charts-design');
    const emptyState = document.getElementById('js-sales-chart-empty');
    // Chart.js downloads on first use, so a newer call can start while this one waits. Only the newest call may draw.
    const renderId = ++chartRenderId;

    if (chartInstance) { chartInstance.destroy(); chartInstance = null; }

    if (filtered_orders.length === 0) {
        canvas.hidden = true;
        emptyState.hidden = false;
        return;
    }
    canvas.hidden = false;
    emptyState.hidden = true;

    const { labels, values } = bucketRevenueByDay(filtered_orders, startDate, endDate);

    let Chart;
    try {Chart = await loadChart();}
    catch {showToast('Could not load the chart. Check your connection and try again.', 'error'); return;}
    if (renderId !== chartRenderId) {return;}

    chartInstance = new Chart(canvas, {
        type: 'bar',
        data: {
            labels,
            datasets: [{
                label: 'Net Revenue',
                data: values,
                backgroundColor: 'rgba(59, 130, 246, 0.6)',
                borderColor: 'rgb(0, 45, 117)',
                borderWidth: 1,
                borderRadius: 4,
            }],
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: { display: false },
                tooltip: {
                    callbacks: {
                        label: (ctx) => `${getCurrencySymbol(currentCurrency())} ${formatCurrency(ctx.parsed.y, currentCurrency())}`,
                    },
                },
            },
            scales: {
                y: {
                    beginAtZero: true,
                    ticks: { callback: (v) => `${getCurrencySymbol(currentCurrency())} ${formatCurrency(v, currentCurrency())}` },
                },
            },
        },
    });
}

