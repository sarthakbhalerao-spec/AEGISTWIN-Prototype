/* AegisTwin — Supply Chain Digital Twin Frontend Controller */

let liveState = null;
let autoPlayTimer = null;
let liveChart = null;
let scenarioChart = null;
let allProductsCache = [];

const TAB_META = {
    live: {
        title: "Live Supply Chain Simulation",
        sub: "3 Warehouses • 20 Suppliers • 100 SKUs • 8 Distribution Hubs",
    },
    scenarios: {
        title: "Scenario & Operational Decision Lab",
        sub: "Simulate disruptions and quantify financial losses avoided through proactive decisions",
    },
    suppliers: {
        title: "Supplier Risk & Resilience Registry",
        sub: "Dynamic risk scoring across 20 global tier-1 suppliers",
    },
    products: {
        title: "Global Product Inventory (100 SKUs)",
        sub: "Real-time stock levels across Newark, Dallas, and Reno fulfillment hubs",
    },
};

function switchTab(tabId) {
    document.querySelectorAll(".tab-btn").forEach((b) => b.classList.remove("active"));
    document.getElementById("tab-" + tabId).classList.add("active");
    document.querySelectorAll('main.workspace section[id^="view-"]').forEach((s) => (s.style.display = "none"));
    document.getElementById("view-" + tabId).style.display = "block";

    const meta = TAB_META[tabId];
    if (meta) {
        document.getElementById("topbarMainTitle").textContent = meta.title;
        document.getElementById("topbarSubTitle").textContent = meta.sub;
    }

    if (tabId === "suppliers") loadSuppliers();
    if (tabId === "products") loadProducts();
}

function fmtCurrency(val) {
    return "$" + Number(val || 0).toLocaleString("en-US", { maximumFractionDigits: 0 });
}

function fmtNum(val) {
    return Number(val || 0).toLocaleString("en-US");
}

async function fetchState() {
    const res = await fetch("/api/state");
    liveState = await res.json();
    renderLiveState(liveState);
}

async function stepSimulation(steps = 1) {
    const res = await fetch("/api/step", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ steps }),
    });
    liveState = await res.json();
    renderLiveState(liveState);
}

async function applyLiveConfig() {
    const payload = {
        demand_multiplier: parseFloat(document.getElementById("liveDemandMult").value),
        unavailable_warehouse_id: document.getElementById("liveUnavailWh").value || null,
        transport_cost_multiplier: parseFloat(document.getElementById("liveTransportMult").value),
    };
    const res = await fetch("/api/config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
    });
    liveState = await res.json();
    renderLiveState(liveState);
}

async function resetLiveTwin() {
    if (autoPlayTimer) togglePlay();
    document.getElementById("liveDemandMult").value = "1.0";
    document.getElementById("liveUnavailWh").value = "";
    document.getElementById("liveTransportMult").value = "1.0";

    const res = await fetch("/api/reset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
    });
    liveState = await res.json();
    renderLiveState(liveState);
}

function togglePlay() {
    const btn = document.getElementById("btnPlayPause");
    if (autoPlayTimer) {
        clearInterval(autoPlayTimer);
        autoPlayTimer = null;
        btn.textContent = "▶ Auto-Play";
        btn.classList.remove("btn-admin");
    } else {
        autoPlayTimer = setInterval(() => stepSimulation(1), 1300);
        btn.textContent = "⏸ Pause";
        btn.classList.add("btn-admin");
    }
}

function renderLiveState(state) {
    const k = state.kpis;
    document.getElementById("simDayLabel").textContent = `Day ${state.day} — ${autoPlayTimer ? "Running" : "Live"}`;

    document.getElementById("kpiInventory").textContent = fmtNum(k.total_inventory);
    document.getElementById("kpiFillRate").textContent = k.fill_rate_pct.toFixed(1) + "%";
    document.getElementById("kpiLosses").textContent = fmtCurrency(k.estimated_losses);
    document.getElementById("kpiBottlenecks").textContent = k.active_bottlenecks;
    document.getElementById("kpiOpenPos").textContent = k.open_pos;

    // Warehouses
    const whGrid = document.getElementById("warehouseGrid");
    whGrid.innerHTML = state.warehouses
        .map((w) => {
            const isDown = w.status !== "Operational";
            const fillClass = isDown ? "danger" : w.utilization_pct > 85 ? "warn" : "";
            const pillClass = isDown ? "pill-critical" : "pill-healthy";
            return `
            <div class="wh-box ${isDown ? "unavailable" : ""}">
                <div class="wh-box-head">
                    <div>
                        <div class="wh-title">${w.id} — ${w.city}</div>
                        <div class="wh-sub">${w.name}</div>
                    </div>
                    <span class="pill ${pillClass}">${w.status}</span>
                </div>
                <div style="display:flex; justify-content:space-between; font-size:0.82rem; color:var(--text-main);">
                    <span><strong>${fmtNum(w.total_units)}</strong> / ${fmtNum(w.max_capacity)} units</span>
                    <span>${w.utilization_pct}% cap</span>
                </div>
                <div class="progress-track">
                    <div class="progress-fill ${fillClass}" style="width:${Math.min(100, w.utilization_pct)}%"></div>
                </div>
                <div class="wh-sub">Throughput Limit: ${fmtNum(w.daily_throughput_cap)} u/day</div>
            </div>`;
        })
        .join("");

    // Bottlenecks
    const bnBody = document.getElementById("bottleneckTableBody");
    if (!state.bottlenecks.length) {
        bnBody.innerHTML = `<tr><td colspan="3" style="text-align:center; color:var(--text-muted); padding:1.5rem;">No active bottlenecks detected. Network operating within thresholds.</td></tr>`;
    } else {
        bnBody.innerHTML = state.bottlenecks
            .map((b) => {
                const pill =
                    b.severity === "CRITICAL"
                        ? "pill-critical"
                        : b.severity === "HIGH" || b.severity === "ELEVATED"
                        ? "pill-elevated"
                        : "pill-info";
                return `
                <tr>
                    <td><strong>${b.type}</strong><div style="font-size:0.75rem; color:var(--text-muted);">${b.metric}</div></td>
                    <td><div>${b.entity}</div><div style="font-size:0.75rem; color:var(--text-muted);">${b.impact}</div></td>
                    <td style="text-align:center;"><span class="pill ${pill}">${b.severity}</span></td>
                </tr>`;
            })
            .join("");
    }

    // Distribution Locations
    const dcBody = document.getElementById("dcTableBody");
    dcBody.innerHTML = state.distribution_locations
        .map((dc) => {
            const pill = dc.fill_rate_pct >= 97 ? "pill-healthy" : dc.fill_rate_pct >= 88 ? "pill-elevated" : "pill-critical";
            return `
            <tr>
                <td><strong>${dc.name}</strong> <span style="color:var(--text-muted); font-size:0.75rem;">(${dc.id})</span></td>
                <td>${dc.primary_warehouse}</td>
                <td style="text-align:right;">${fmtNum(dc.demand_today)}</td>
                <td style="text-align:right;">${fmtNum(dc.rerouted_today)}</td>
                <td style="text-align:center;"><span class="pill ${pill}">${dc.fill_rate_pct.toFixed(1)}%</span></td>
            </tr>`;
        })
        .join("");

    // Telemetry
    const term = document.getElementById("simTerminal");
    term.innerHTML = state.telemetry
        .map((ev) => `<div class="term-line"><span class="term-time">[Day ${ev.day} • ${ev.category}]</span> ${ev.message}</div>`)
        .join("");
    term.scrollTop = term.scrollHeight;

    // Topology Map & Live Chart
    renderTopologyMap(state);
    renderLiveChart(state.history);
}

function renderTopologyMap(state) {
    const svg = document.getElementById("topologySvg");
    if (!svg) return;

    const supRegions = [
        { id: "APAC", label: "APAC (7 Suppliers)", y: 36, color: "#F59E0B" },
        { id: "EMEA", label: "EMEA (5 Suppliers)", y: 92, color: "#38BDF8" },
        { id: "NA", label: "NA (5 Suppliers)", y: 148, color: "#34D399" },
        { id: "LATAM", label: "LATAM (3 Suppliers)", y: 204, color: "#818CF8" },
    ];

    const whCoords = {
        "WH-EAST": { x: 460, y: 48 },
        "WH-CENTRAL": { x: 460, y: 120 },
        "WH-WEST": { x: 460, y: 192 },
    };

    const dcs = state.distribution_locations || [];
    const whMap = {};
    (state.warehouses || []).forEach((w) => (whMap[w.id] = w));

    let linesHtml = "";
    // Supplier -> Warehouse flows
    supRegions.forEach((sr) => {
        Object.keys(whCoords).forEach((whId) => {
            const wc = whCoords[whId];
            const isDown = whMap[whId] && whMap[whId].status !== "Operational";
            linesHtml += `<path class="flow-line ${isDown ? "alert" : ""}" d="M 185 ${sr.y} C 310 ${sr.y}, 330 ${wc.y}, 400 ${wc.y}" />`;
        });
    });

    // Warehouse -> Distribution Hub flows
    dcs.forEach((dc, idx) => {
        const dcY = 20 + idx * 28;
        const wc = whCoords[dc.primary_warehouse] || whCoords["WH-CENTRAL"];
        const isDown = whMap[dc.primary_warehouse] && whMap[dc.primary_warehouse].status !== "Operational";
        const isAlert = isDown || dc.fill_rate_pct < 92;
        linesHtml += `<path class="flow-line ${isAlert ? "alert" : ""}" d="M 520 ${wc.y} C 640 ${wc.y}, 670 ${dcY}, 770 ${dcY}" />`;
    });

    // Nodes: Supplier Regions
    let nodesHtml = "";
    supRegions.forEach((sr) => {
        nodesHtml += `
        <g transform="translate(20, ${sr.y - 16})">
            <rect width="165" height="32" rx="8" fill="rgba(15,23,42,0.92)" stroke="${sr.color}" stroke-opacity="0.6" stroke-width="1.2"/>
            <circle cx="15" cy="16" r="4.5" fill="${sr.color}"/>
            <text x="28" y="20" fill="#F1F5F9" font-size="11" font-family="Inter, sans-serif" font-weight="600">${sr.label}</text>
        </g>`;
    });

    // Nodes: 3 Warehouses
    (state.warehouses || []).forEach((w) => {
        const wc = whCoords[w.id];
        const isDown = w.status !== "Operational";
        const stroke = isDown ? "#FB7185" : "#14B8A6";
        const fillBg = isDown ? "rgba(127, 29, 29, 0.55)" : "rgba(15, 23, 42, 0.95)";
        nodesHtml += `
        <g transform="translate(400, ${wc.y - 24})">
            <rect width="120" height="48" rx="10" fill="${fillBg}" stroke="${stroke}" stroke-width="1.6"/>
            <text x="12" y="19" fill="#F1F5F9" font-size="11.5" font-family="Space Grotesk, sans-serif" font-weight="700">${w.id}</text>
            <text x="12" y="35" fill="${isDown ? "#FDA4AF" : "#34D399"}" font-size="10" font-family="JetBrains Mono, monospace">${isDown ? "OFFLINE" : w.utilization_pct + "% cap"}</text>
        </g>`;
    });

    // Nodes: 8 Distribution Hubs
    dcs.forEach((dc, idx) => {
        const dcY = 20 + idx * 28;
        const ok = dc.fill_rate_pct >= 95;
        const stroke = ok ? "rgba(52,211,153,0.55)" : dc.fill_rate_pct >= 85 ? "rgba(245,158,11,0.7)" : "rgba(251,113,133,0.85)";
        const dotColor = ok ? "#34D399" : dc.fill_rate_pct >= 85 ? "#F59E0B" : "#FB7185";
        nodesHtml += `
        <g transform="translate(770, ${dcY - 11})">
            <rect width="170" height="22" rx="6" fill="rgba(15,23,42,0.92)" stroke="${stroke}" stroke-width="1"/>
            <circle cx="11" cy="11" r="3.5" fill="${dotColor}"/>
            <text x="21" y="14.5" fill="#E2E8F0" font-size="9.8" font-family="Inter, sans-serif" font-weight="500">${dc.id} • ${dc.fill_rate_pct.toFixed(0)}%</text>
        </g>`;
    });

    svg.innerHTML = linesHtml + nodesHtml;
}

Chart.defaults.color = "#94A3B8";
Chart.defaults.borderColor = "rgba(148, 163, 184, 0.12)";

function renderLiveChart(history) {
    const ctx = document.getElementById("liveChart").getContext("2d");
    const labels = history.map((h) => "D" + h.day);
    const invData = history.map((h) => h.total_inventory);
    const lossData = history.map((h) => h.cumulative_loss);

    if (liveChart) {
        liveChart.data.labels = labels;
        liveChart.data.datasets[0].data = invData;
        liveChart.data.datasets[1].data = lossData;
        liveChart.update("none");
        return;
    }

    liveChart = new Chart(ctx, {
        type: "line",
        data: {
            labels,
            datasets: [
                {
                    label: "Total Inventory (Units)",
                    data: invData,
                    borderColor: "#0D9488",
                    backgroundColor: "rgba(13, 148, 136, 0.1)",
                    yAxisID: "y",
                    tension: 0.25,
                    fill: true,
                },
                {
                    label: "Cumulative Est. Loss ($)",
                    data: lossData,
                    borderColor: "#DC2626",
                    backgroundColor: "rgba(220, 38, 38, 0.08)",
                    yAxisID: "y1",
                    tension: 0.25,
                    borderDash: [4, 3],
                },
            ],
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            interaction: { mode: "index", intersect: false },
            scales: {
                y: { type: "linear", position: "left", title: { display: true, text: "Inventory Units" } },
                y1: { type: "linear", position: "right", grid: { drawOnChartArea: false }, title: { display: true, text: "Loss ($)" } },
            },
        },
    });
}

// --- SCENARIO & DECISION LAB ---
function applyPreset(name) {
    document.getElementById("scSupplier").value = "";
    document.getElementById("scDelayDays").value = 0;
    document.getElementById("scDemandPct").value = 0;
    document.getElementById("scTransportPct").value = 0;
    document.getElementById("scUnavailWh").value = "";

    if (name === "supplier_delay") {
        document.getElementById("scSupplier").value = "ALL_HIGH_RISK";
        document.getElementById("scDelayDays").value = 14;
    } else if (name === "demand_30") {
        document.getElementById("scDemandPct").value = 30;
    } else if (name === "transport_spike") {
        document.getElementById("scTransportPct").value = 45;
    } else if (name === "wh_outage") {
        document.getElementById("scUnavailWh").value = "WH-EAST";
    } else if (name === "compound") {
        document.getElementById("scSupplier").value = "ALL_HIGH_RISK";
        document.getElementById("scDelayDays").value = 10;
        document.getElementById("scDemandPct").value = 30;
        document.getElementById("scTransportPct").value = 35;
        document.getElementById("scUnavailWh").value = "WH-EAST";
    }
    runDecisionLab();
}

async function runDecisionLab() {
    const demandPct = parseFloat(document.getElementById("scDemandPct").value || 0);
    const transportPct = parseFloat(document.getElementById("scTransportPct").value || 0);

    const payload = {
        horizon_days: parseInt(document.getElementById("scHorizon").value || 30, 10),
        delayed_supplier_id: document.getElementById("scSupplier").value || null,
        supplier_delay_days: parseInt(document.getElementById("scDelayDays").value || 0, 10),
        demand_multiplier: 1.0 + demandPct / 100.0,
        transport_cost_multiplier: 1.0 + transportPct / 100.0,
        unavailable_warehouse_id: document.getElementById("scUnavailWh").value || null,
        safety_stock_boost_pct: document.getElementById("decSafetyStock").checked ? 0.35 : 0.0,
        enable_dual_sourcing: document.getElementById("decDualSource").checked,
        enable_warehouse_rebalancing: document.getElementById("decRebalance").checked,
        enable_expedited_freight: document.getElementById("decExpedite").checked,
    };

    const res = await fetch("/api/simulate-scenario", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
    });
    const data = await res.json();
    renderDecisionLab(data);
}

function renderDecisionLab(data) {
    document.getElementById("decisionResultsArea").style.display = "block";
    const imp = data.decision_impact;

    document.getElementById("resLossAvoided").textContent = fmtCurrency(imp.loss_avoided);
    document.getElementById("resFillGain").textContent = (imp.fill_rate_gain_pct >= 0 ? "+" : "") + imp.fill_rate_gain_pct.toFixed(1) + "%";
    document.getElementById("resStockoutsPrevented").textContent = fmtNum(imp.stockouts_prevented);
    document.getElementById("resBottlenecksResolved").textContent = imp.bottlenecks_resolved;

    const b = data.baseline.kpis;
    const s = data.stressed.kpis;
    const m = data.mitigated.kpis;

    const rows = [
        ["Network Fill Rate", b.fill_rate_pct + "%", s.fill_rate_pct + "%", m.fill_rate_pct + "%"],
        ["Est. Financial Losses", fmtCurrency(b.estimated_losses), fmtCurrency(s.estimated_losses), fmtCurrency(m.estimated_losses)],
        ["Lost Margin (Stockouts)", fmtCurrency(b.loss_breakdown.stockout_margin), fmtCurrency(s.loss_breakdown.stockout_margin), fmtCurrency(m.loss_breakdown.stockout_margin)],
        ["Rerouting Surcharges", fmtCurrency(b.loss_breakdown.rerouting_surcharge), fmtCurrency(s.loss_breakdown.rerouting_surcharge), fmtCurrency(m.loss_breakdown.rerouting_surcharge)],
        ["Unfulfilled Units", fmtNum(b.stockout_units), fmtNum(s.stockout_units), fmtNum(m.stockout_units)],
        ["Active Bottlenecks (End)", b.active_bottlenecks, s.active_bottlenecks, m.active_bottlenecks],
    ];

    document.getElementById("comparisonTableBody").innerHTML = rows
        .map(
            (r) => `
        <tr>
            <td><strong>${r[0]}</strong></td>
            <td style="text-align:right;">${r[1]}</td>
            <td style="text-align:right; color:var(--danger-text); font-weight:600;">${r[2]}</td>
            <td style="text-align:right; color:var(--success-text); font-weight:600;">${r[3]}</td>
        </tr>`
        )
        .join("");

    const ctx = document.getElementById("scenarioChart").getContext("2d");
    const labels = data.baseline.history.map((h) => "D" + h.day);
    const baseLoss = data.baseline.history.map((h) => h.cumulative_loss);
    const stressLoss = data.stressed.history.map((h) => h.cumulative_loss);
    const mitLoss = data.mitigated.history.map((h) => h.cumulative_loss);

    if (scenarioChart) scenarioChart.destroy();
    scenarioChart = new Chart(ctx, {
        type: "line",
        data: {
            labels,
            datasets: [
                { label: "Baseline (Normal)", data: baseLoss, borderColor: "#64748B", borderDash: [4, 4], tension: 0.25 },
                { label: "Stressed (Unmitigated)", data: stressLoss, borderColor: "#DC2626", backgroundColor: "rgba(220,38,38,0.08)", fill: true, tension: 0.25 },
                { label: "With Operational Decisions", data: mitLoss, borderColor: "#0D9488", backgroundColor: "rgba(13,148,136,0.12)", fill: true, tension: 0.25 },
            ],
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            interaction: { mode: "index", intersect: false },
            scales: {
                y: { title: { display: true, text: "Cumulative Financial Loss ($)" } },
            },
        },
    });
}

// --- SUPPLIERS ---
async function loadSuppliers() {
    const res = await fetch("/api/suppliers");
    const data = await res.json();
    const tbody = document.getElementById("suppliersTableBody");
    tbody.innerHTML = data.suppliers
        .map((s) => {
            const tier = s.risk_score >= 70 ? "CRITICAL" : s.risk_score >= 45 ? "ELEVATED" : "LOW";
            const pill = tier === "CRITICAL" ? "pill-critical" : tier === "ELEVATED" ? "pill-elevated" : "pill-healthy";
            return `
            <tr>
                <td><strong>${s.id}</strong></td>
                <td>${s.name}</td>
                <td>${s.region} (${s.country})</td>
                <td style="text-align:right;">${s.base_lead_time}d</td>
                <td style="text-align:right;">${(s.reliability_score * 100).toFixed(0)}%</td>
                <td style="text-align:right;">${s.supplied_skus.length} (${s.single_source_skus})</td>
                <td style="text-align:right;"><strong>${s.risk_score}</strong>/100</td>
                <td style="text-align:center;"><span class="pill ${pill}">${tier}</span></td>
            </tr>`;
        })
        .join("");
}

// --- PRODUCTS (100 SKUs) ---
async function loadProducts() {
    const res = await fetch("/api/products");
    const data = await res.json();
    allProductsCache = data.products;
    filterProducts();
}

function filterProducts() {
    const q = (document.getElementById("skuSearchInput").value || "").toLowerCase();
    const st = document.getElementById("skuStatusFilter").value;
    const cat = document.getElementById("skuCatFilter").value;

    const filtered = allProductsCache.filter((p) => {
        if (q && !p.sku.toLowerCase().includes(q) && !p.name.toLowerCase().includes(q)) return false;
        if (st && p.status !== st) return false;
        if (cat && p.category !== cat) return false;
        return true;
    });

    const tbody = document.getElementById("productsTableBody");
    tbody.innerHTML = filtered
        .map((p) => {
            const pill = p.status === "STOCKOUT" ? "pill-critical" : p.status === "LOW STOCK" ? "pill-elevated" : "pill-healthy";
            return `
            <tr>
                <td><strong>${p.sku}</strong></td>
                <td>${p.name}</td>
                <td>${p.category}</td>
                <td style="text-align:right;">${p.base_daily_demand}/d</td>
                <td style="text-align:right;">${fmtNum(p.wh_east)}</td>
                <td style="text-align:right;">${fmtNum(p.wh_central)}</td>
                <td style="text-align:right;">${fmtNum(p.wh_west)}</td>
                <td style="text-align:right;"><strong>${fmtNum(p.total_stock)}</strong></td>
                <td style="text-align:center;"><span class="pill ${pill}">${p.status}</span></td>
            </tr>`;
        })
        .join("");
}

// Initial load
window.addEventListener("DOMContentLoaded", () => {
    fetchState();
});
