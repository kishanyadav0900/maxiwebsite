const csvUrl = "trial-reels.csv";

const state = {
  allRows: [],
  filteredRows: [],
  selectedId: null,
  scale: "log",
  batch: "all",
  search: "",
};

const els = {
  dataStatus: document.getElementById("dataStatus"),
  sourcePill: document.querySelector(".source-pill"),
  metricCount: document.getElementById("metricCount"),
  metricCorrelation: document.getElementById("metricCorrelation"),
  metricBestLive: document.getElementById("metricBestLive"),
  metricLift: document.getElementById("metricLift"),
  batchFilter: document.getElementById("batchFilter"),
  searchInput: document.getElementById("searchInput"),
  chart: document.getElementById("scatterChart"),
  chartSubtitle: document.getElementById("chartSubtitle"),
  tooltip: document.getElementById("tooltip"),
  detailTitle: document.getElementById("detailTitle"),
  detailTrial: document.getElementById("detailTrial"),
  detailLive: document.getElementById("detailLive"),
  detailLift: document.getElementById("detailLift"),
  detailTime: document.getElementById("detailTime"),
  detailTextHook: document.getElementById("detailTextHook"),
  detailScriptHook: document.getElementById("detailScriptHook"),
  detailUrl: document.getElementById("detailUrl"),
  rowCount: document.getElementById("rowCount"),
  rowsBody: document.getElementById("rowsBody"),
};

function parseCsv(text) {
  const rows = [];
  let row = [];
  let value = "";
  let quoted = false;

  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    const next = text[i + 1];

    if (char === '"' && quoted && next === '"') {
      value += '"';
      i += 1;
    } else if (char === '"') {
      quoted = !quoted;
    } else if (char === "," && !quoted) {
      row.push(value);
      value = "";
    } else if ((char === "\n" || char === "\r") && !quoted) {
      if (char === "\r" && next === "\n") i += 1;
      row.push(value);
      rows.push(row);
      row = [];
      value = "";
    } else {
      value += char;
    }
  }

  if (value || row.length) {
    row.push(value);
    rows.push(row);
  }

  return rows;
}

function normalizeHeader(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "");
}

function clean(value) {
  return String(value || "").trim();
}

function findIndex(headers, names) {
  return headers.findIndex((header) => names.includes(header));
}

function parseMetric(value) {
  const raw = clean(value);
  if (!raw || raw === "-") return null;

  const compact = raw.replace(/,/g, "").replace(/\s+/g, "");
  const match = compact.match(/^(-?\d+(?:\.\d+)?)([kKmMbB])?$/);
  if (!match) return null;

  const amount = Number(match[1]);
  const suffix = (match[2] || "").toLowerCase();
  const multiplier = suffix === "k" ? 1000 : suffix === "m" ? 1000000 : suffix === "b" ? 1000000000 : 1;
  return Number.isFinite(amount) ? amount * multiplier : null;
}

function parseSheet(rows) {
  const records = [];
  let batch = "Untitled batch";
  let headers = [];

  rows.forEach((row, rowIndex) => {
    const cells = row.map(clean);
    const nonEmpty = cells.filter(Boolean);
    if (!nonEmpty.length) return;

    const normalized = cells.map(normalizeHeader);
    const isHeader = normalized.includes("afterliveviews") && normalized.some((cell) => cell === "posttime");

    if (isHeader) {
      batch = cells[0] || "Untitled batch";
      headers = normalized;
      return;
    }

    if (!headers.length) return;

    const viewIndex = findIndex(headers, ["view", "views"]);
    const afterIndex = findIndex(headers, ["afterliveviews"]);
    const timeIndex = findIndex(headers, ["posttime"]);
    const likesIndex = findIndex(headers, ["likes"]);
    const commentIndex = findIndex(headers, ["comment", "comments"]);
    const sharesIndex = findIndex(headers, ["shares"]);
    const savesIndex = findIndex(headers, ["saves"]);
    const reshareIndex = findIndex(headers, ["reshare"]);
    const scriptIndex = findIndex(headers, ["scripthook"]);
    const textIndex = findIndex(headers, ["texthook"]);
    const watchIndex = findIndex(headers, ["averagetimewatch"]);

    const trialViews = parseMetric(cells[viewIndex]);
    const afterLiveViews = parseMetric(cells[afterIndex]);

    if (trialViews === null && afterLiveViews === null && !cells[0]) return;

    const id = `${rowIndex}-${batch}-${cells[timeIndex] || cells[0]}`;
    const parts = batch.split("|").map((part) => part.trim()).filter(Boolean);

    records.push({
      id,
      batch,
      batchDate: parts[0] || batch,
      batchTopic: parts.slice(1).join(" | ") || parts[0] || batch,
      url: cells[0] || "",
      postTime: cells[timeIndex] || "-",
      trialViews,
      afterLiveViews,
      likes: parseMetric(cells[likesIndex]),
      comments: parseMetric(cells[commentIndex]),
      shares: parseMetric(cells[sharesIndex]),
      saves: parseMetric(cells[savesIndex]),
      reshares: parseMetric(cells[reshareIndex]),
      watchTime: cells[watchIndex] || "-",
      scriptHook: cells[scriptIndex] || "-",
      textHook: cells[textIndex] || "-",
    });
  });

  return records;
}

function chartRows(rows = state.filteredRows) {
  return rows.filter((row) => row.trialViews > 0 && row.afterLiveViews > 0);
}

function formatNumber(value) {
  if (value === null || value === undefined || Number.isNaN(value)) return "-";
  if (Math.abs(value) >= 1000000) return `${trimNumber(value / 1000000)}M`;
  if (Math.abs(value) >= 1000) return `${trimNumber(value / 1000)}K`;
  return trimNumber(value);
}

function trimNumber(value) {
  return Number(value.toFixed(value >= 100 ? 0 : value >= 10 ? 1 : 2)).toLocaleString("en-US");
}

function formatLift(row) {
  if (!row || !row.trialViews || !row.afterLiveViews) return "-";
  return `${trimNumber(row.afterLiveViews / row.trialViews)}x`;
}

function median(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function correlation(rows, scaleMode = state.scale) {
  const pairs = rows
    .filter((row) => row.trialViews > 0 && row.afterLiveViews > 0)
    .map((row) => {
      const x = scaleMode === "log" ? Math.log10(row.trialViews) : row.trialViews;
      const y = scaleMode === "log" ? Math.log10(row.afterLiveViews) : row.afterLiveViews;
      return [x, y];
    });

  if (pairs.length < 2) return null;

  const meanX = pairs.reduce((sum, pair) => sum + pair[0], 0) / pairs.length;
  const meanY = pairs.reduce((sum, pair) => sum + pair[1], 0) / pairs.length;
  let numerator = 0;
  let denominatorX = 0;
  let denominatorY = 0;

  pairs.forEach(([x, y]) => {
    const dx = x - meanX;
    const dy = y - meanY;
    numerator += dx * dy;
    denominatorX += dx * dx;
    denominatorY += dy * dy;
  });

  const denominator = Math.sqrt(denominatorX * denominatorY);
  return denominator ? numerator / denominator : null;
}

function regression(rows, scaleMode) {
  const pairs = rows.map((row) => ({
    x: scaleMode === "log" ? Math.log10(row.trialViews) : row.trialViews,
    y: scaleMode === "log" ? Math.log10(row.afterLiveViews) : row.afterLiveViews,
  }));

  if (pairs.length < 2) return null;

  const meanX = pairs.reduce((sum, pair) => sum + pair.x, 0) / pairs.length;
  const meanY = pairs.reduce((sum, pair) => sum + pair.y, 0) / pairs.length;
  let numerator = 0;
  let denominator = 0;

  pairs.forEach((pair) => {
    numerator += (pair.x - meanX) * (pair.y - meanY);
    denominator += (pair.x - meanX) ** 2;
  });

  if (!denominator) return null;
  const slope = numerator / denominator;
  return { slope, intercept: meanY - slope * meanX };
}

function scaleValue(value, min, max, outMin, outMax, scaleMode) {
  const safeMin = scaleMode === "log" ? Math.log10(Math.max(min, 1)) : min;
  const safeMax = scaleMode === "log" ? Math.log10(Math.max(max, 1)) : max;
  const scaledValue = scaleMode === "log" ? Math.log10(Math.max(value, 1)) : value;
  if (safeMax === safeMin) return (outMin + outMax) / 2;
  return outMin + ((scaledValue - safeMin) / (safeMax - safeMin)) * (outMax - outMin);
}

function niceTicks(min, max, scaleMode) {
  if (scaleMode === "log") {
    const start = Math.floor(Math.log10(Math.max(min, 1)));
    const end = Math.ceil(Math.log10(Math.max(max, 1)));
    const ticks = [];
    for (let power = start; power <= end; power += 1) {
      [1, 2, 5].forEach((factor) => {
        const value = factor * 10 ** power;
        if (value >= min && value <= max) ticks.push(value);
      });
    }
    return ticks.slice(0, 8);
  }

  const span = max - min || 1;
  const step = 10 ** Math.floor(Math.log10(span / 5));
  const niceStep = [1, 2, 5, 10].map((factor) => factor * step).find((candidate) => span / candidate <= 6) || step;
  const start = Math.ceil(min / niceStep) * niceStep;
  const ticks = [];
  for (let value = start; value <= max; value += niceStep) ticks.push(value);
  return ticks;
}

function escapeHtml(value) {
  return String(value || "").replace(/[&<>"']/g, (char) => {
    const entities = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" };
    return entities[char];
  });
}

function updateFilters() {
  const batches = [...new Set(state.allRows.map((row) => row.batch))].sort((a, b) => a.localeCompare(b));
  els.batchFilter.innerHTML = `<option value="all">All batches</option>${batches
    .map((batch) => `<option value="${escapeHtml(batch)}">${escapeHtml(batch)}</option>`)
    .join("")}`;
}

function applyFilters() {
  const query = state.search.trim().toLowerCase();
  state.filteredRows = state.allRows.filter((row) => {
    const matchesBatch = state.batch === "all" || row.batch === state.batch;
    const searchable = [row.batch, row.postTime, row.url, row.scriptHook, row.textHook].join(" ").toLowerCase();
    return matchesBatch && (!query || searchable.includes(query));
  });

  const comparable = chartRows();
  if (!comparable.some((row) => row.id === state.selectedId)) {
    state.selectedId = comparable[0]?.id || state.filteredRows[0]?.id || null;
  }

  render();
}

function renderMetrics(rows) {
  const comparable = chartRows(rows);
  const r = correlation(comparable);
  const bestLive = comparable.reduce((best, row) => (!best || row.afterLiveViews > best.afterLiveViews ? row : best), null);
  const lift = median(comparable.map((row) => row.afterLiveViews / row.trialViews).filter(Number.isFinite));

  els.metricCount.textContent = comparable.length.toLocaleString("en-US");
  els.metricCorrelation.textContent = r === null ? "-" : r.toFixed(2);
  els.metricBestLive.textContent = bestLive ? formatNumber(bestLive.afterLiveViews) : "-";
  els.metricLift.textContent = lift ? `${trimNumber(lift)}x` : "-";
  els.chartSubtitle.textContent = `${comparable.length} reels with both trial views and after-live views, ${state.scale} scale.`;
}

function pointPosition(row, bounds, domain) {
  return {
    x: scaleValue(row.trialViews, domain.xMin, domain.xMax, bounds.left, bounds.right, state.scale),
    y: scaleValue(row.afterLiveViews, domain.yMin, domain.yMax, bounds.bottom, bounds.top, state.scale),
  };
}

function renderChart(rows) {
  const comparable = chartRows(rows).sort((a, b) => a.trialViews - b.trialViews);
  const svg = els.chart;
  const width = 960;
  const height = 570;
  const bounds = { left: 78, right: width - 28, top: 28, bottom: height - 70 };
  svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
  svg.innerHTML = "";

  if (!comparable.length) {
    svg.insertAdjacentHTML("beforeend", `<text x="${width / 2}" y="${height / 2}" text-anchor="middle" class="axis-title">No matching reels with both values</text>`);
    return;
  }

  const xValues = comparable.map((row) => row.trialViews);
  const yValues = comparable.map((row) => row.afterLiveViews);
  const xMin = Math.max(1, Math.min(...xValues) * 0.82);
  const xMax = Math.max(...xValues) * 1.12;
  const yMin = Math.max(1, Math.min(...yValues) * 0.82);
  const yMax = Math.max(...yValues) * 1.12;
  const domain = { xMin, xMax, yMin, yMax };
  const xTicks = niceTicks(xMin, xMax, state.scale);
  const yTicks = niceTicks(yMin, yMax, state.scale);

  yTicks.forEach((tick) => {
    const y = scaleValue(tick, yMin, yMax, bounds.bottom, bounds.top, state.scale);
    svg.insertAdjacentHTML(
      "beforeend",
      `<line class="grid-line" x1="${bounds.left}" x2="${bounds.right}" y1="${y}" y2="${y}"></line>
       <text class="axis" x="${bounds.left - 12}" y="${y + 4}" text-anchor="end">${formatNumber(tick)}</text>`
    );
  });

  xTicks.forEach((tick) => {
    const x = scaleValue(tick, xMin, xMax, bounds.left, bounds.right, state.scale);
    svg.insertAdjacentHTML(
      "beforeend",
      `<line class="grid-line" x1="${x}" x2="${x}" y1="${bounds.top}" y2="${bounds.bottom}"></line>
       <text class="axis" x="${x}" y="${bounds.bottom + 26}" text-anchor="middle">${formatNumber(tick)}</text>`
    );
  });

  svg.insertAdjacentHTML(
    "beforeend",
    `<line class="axis" x1="${bounds.left}" x2="${bounds.right}" y1="${bounds.bottom}" y2="${bounds.bottom}"></line>
     <line class="axis" x1="${bounds.left}" x2="${bounds.left}" y1="${bounds.top}" y2="${bounds.bottom}"></line>
     <text class="axis-title" x="${(bounds.left + bounds.right) / 2}" y="${height - 18}" text-anchor="middle">Trial views${state.scale === "log" ? " (log scale)" : ""}</text>
     <text class="axis-title" transform="translate(20 ${(bounds.top + bounds.bottom) / 2}) rotate(-90)" text-anchor="middle">Views after live${state.scale === "log" ? " (log scale)" : ""}</text>`
  );

  const positions = comparable.map((row) => ({ row, ...pointPosition(row, bounds, domain) }));
  const path = positions.map((point, index) => `${index ? "L" : "M"} ${point.x.toFixed(2)} ${point.y.toFixed(2)}`).join(" ");
  svg.insertAdjacentHTML("beforeend", `<path class="connect-line" d="${path}"></path>`);

  const trend = regression(comparable, state.scale);
  if (trend) {
    const x1 = state.scale === "log" ? Math.log10(xMin) : xMin;
    const x2 = state.scale === "log" ? Math.log10(xMax) : xMax;
    const y1 = trend.intercept + trend.slope * x1;
    const y2 = trend.intercept + trend.slope * x2;
    const realY1 = state.scale === "log" ? 10 ** y1 : y1;
    const realY2 = state.scale === "log" ? 10 ** y2 : y2;
    const px1 = scaleValue(xMin, xMin, xMax, bounds.left, bounds.right, state.scale);
    const px2 = scaleValue(xMax, xMin, xMax, bounds.left, bounds.right, state.scale);
    const py1 = scaleValue(realY1, yMin, yMax, bounds.bottom, bounds.top, state.scale);
    const py2 = scaleValue(realY2, yMin, yMax, bounds.bottom, bounds.top, state.scale);
    svg.insertAdjacentHTML("beforeend", `<line class="trend-line" x1="${px1}" y1="${py1}" x2="${px2}" y2="${py2}"></line>`);
  }

  positions.forEach((point) => {
    const selected = point.row.id === state.selectedId ? " is-selected" : "";
    const radius = point.row.id === state.selectedId ? 8 : 6;
    const circle = document.createElementNS("http://www.w3.org/2000/svg", "circle");
    circle.setAttribute("class", `point${selected}`);
    circle.setAttribute("cx", point.x);
    circle.setAttribute("cy", point.y);
    circle.setAttribute("r", radius);
    circle.setAttribute("tabindex", "0");
    circle.setAttribute("aria-label", `${point.row.batchTopic}: ${formatNumber(point.row.trialViews)} trial views, ${formatNumber(point.row.afterLiveViews)} after live`);
    circle.addEventListener("click", () => selectRow(point.row.id));
    circle.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") selectRow(point.row.id);
    });
    circle.addEventListener("mousemove", (event) => showTooltip(event, point.row));
    circle.addEventListener("mouseleave", hideTooltip);
    svg.append(circle);
  });
}

function showTooltip(event, row) {
  els.tooltip.hidden = false;
  els.tooltip.innerHTML = `<strong>${escapeHtml(row.batchTopic)}</strong>
    Trial: ${formatNumber(row.trialViews)}<br>
    After live: ${formatNumber(row.afterLiveViews)}<br>
    Lift: ${formatLift(row)}`;
  const chartRect = els.chart.getBoundingClientRect();
  const wrapRect = els.chart.parentElement.getBoundingClientRect();
  const x = event.clientX - wrapRect.left + 14;
  const y = event.clientY - wrapRect.top + 14;
  const maxLeft = chartRect.width - 260;
  els.tooltip.style.left = `${Math.max(8, Math.min(x, maxLeft))}px`;
  els.tooltip.style.top = `${Math.max(8, y)}px`;
}

function hideTooltip() {
  els.tooltip.hidden = true;
}

function renderDetail(row) {
  if (!row) return;
  els.detailTitle.textContent = row.batchTopic || row.batch;
  els.detailTrial.textContent = formatNumber(row.trialViews);
  els.detailLive.textContent = formatNumber(row.afterLiveViews);
  els.detailLift.textContent = formatLift(row);
  els.detailTime.textContent = row.postTime || "-";
  els.detailTextHook.textContent = row.textHook || "-";
  els.detailScriptHook.textContent = row.scriptHook || "-";

  if (row.url) {
    els.detailUrl.href = row.url;
    els.detailUrl.classList.remove("is-disabled");
    els.detailUrl.textContent = "Open reel";
  } else {
    els.detailUrl.href = "#";
    els.detailUrl.classList.add("is-disabled");
    els.detailUrl.textContent = "No reel URL";
  }
}

function renderTable(rows) {
  els.rowCount.textContent = `${rows.length.toLocaleString("en-US")} rows`;

  if (!rows.length) {
    els.rowsBody.innerHTML = `<tr><td class="empty-state" colspan="10">No matching rows</td></tr>`;
    return;
  }

  els.rowsBody.innerHTML = rows
    .map(
      (row) => `<tr class="${row.id === state.selectedId ? "is-selected" : ""}" data-id="${escapeHtml(row.id)}">
        <td>${escapeHtml(row.batch)}</td>
        <td>${escapeHtml(row.postTime)}</td>
        <td>${formatNumber(row.trialViews)}</td>
        <td>${formatNumber(row.afterLiveViews)}</td>
        <td>${formatLift(row)}</td>
        <td>${formatNumber(row.likes)}</td>
        <td>${formatNumber(row.comments)}</td>
        <td>${formatNumber(row.shares)}</td>
        <td>${formatNumber(row.saves)}</td>
        <td class="hook-cell">${escapeHtml(row.textHook)}</td>
      </tr>`
    )
    .join("");

  els.rowsBody.querySelectorAll("tr[data-id]").forEach((rowEl) => {
    rowEl.addEventListener("click", () => selectRow(rowEl.dataset.id));
  });
}

function selectRow(id) {
  state.selectedId = id;
  render();
}

function render() {
  const selected = state.filteredRows.find((row) => row.id === state.selectedId) || state.filteredRows[0];
  renderMetrics(state.filteredRows);
  renderChart(state.filteredRows);
  renderDetail(selected);
  renderTable(state.filteredRows);
}

async function boot() {
  try {
    let text = window.TRIAL_REELS_CSV;

    if (!text) {
      const response = await fetch(csvUrl);
      if (!response.ok) throw new Error(`Could not load ${csvUrl}`);
      text = await response.text();
    }

    state.allRows = parseSheet(parseCsv(text));
    updateFilters();
    state.filteredRows = state.allRows;
    state.selectedId =
      chartRows(state.allRows).sort((a, b) => b.afterLiveViews - a.afterLiveViews)[0]?.id || state.allRows[0]?.id || null;
    els.dataStatus.textContent = `${state.allRows.length.toLocaleString("en-US")} rows loaded`;
    els.sourcePill.classList.add("is-ready");
    render();
  } catch (error) {
    els.dataStatus.textContent = "CSV load failed";
    els.chart.insertAdjacentHTML("beforeend", `<text x="50%" y="50%" text-anchor="middle">${escapeHtml(error.message)}</text>`);
  }
}

els.batchFilter.addEventListener("change", (event) => {
  state.batch = event.target.value;
  applyFilters();
});

els.searchInput.addEventListener("input", (event) => {
  state.search = event.target.value;
  applyFilters();
});

document.querySelectorAll(".segment").forEach((button) => {
  button.addEventListener("click", () => {
    state.scale = button.dataset.scale;
    document.querySelectorAll(".segment").forEach((item) => item.classList.toggle("is-active", item === button));
    render();
  });
});

window.addEventListener("resize", () => renderChart(state.filteredRows));

boot();
