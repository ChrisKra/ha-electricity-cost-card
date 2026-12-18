/**
 * Electricity Cost Card
 * A Home Assistant Lovelace card that shows this month's electricity cost,
 * a projected cost for the whole month and the consumption so far, above a
 * monthly bar chart with an optional budget (advance payment) line.
 * Works with any cost and/or energy sensor; no other custom cards required.
 */

const CARD_VERSION = "1.2.1";

const DEFAULTS = {
  title: "Electricity Cost",
  variant: "clean",
  months: 7, // bars shown, current month included
  cost_entity_type: "monthly", // monthly | total
  consumption_entity_type: "monthly", // monthly | total
  currency: "",
  decimals: 1,
  budget_label: "Budget",
  show_header: true,
  show_status: true,
  projection: "recent", // recent | linear
  projection_days: 90,
};

/**
 * Design variants: "clean" follows the theme, "dark" is a deep green tile. Any colour can
 * still be overridden with `colors:` in the card config.
 */
const VARIANTS = {
  clean: {
    chart_height: 220,
    colors: {
      cost: "#27ae60",
      projected: "var(--primary-text-color)",
      projected_bar: "rgba(39,174,96,0.22)",
      consumption: "#2980b9",
      budget: "#27ae60",
    },
  },
  dark: {
    chart_height: 220,
    card_class: "dark",
    colors: {
      cost: "#6fdc8c",
      projected: "#ffffff",
      projected_bar: "rgba(111,220,140,0.22)",
      consumption: "#9fd6ff",
      budget: "#c8f5d4",
    },
  },
};

const ENTITY_KEYS = [
  "cost_entity",
  "consumption_entity",
  "price_entity",
  "base_fee_entity",
  "budget_entity",
];

const STATS_REFRESH_MS = 15 * 60 * 1000;
const DAY_MS = 86400000;
const CACHE_PREFIX = "electricity-cost-card:";
const CACHE_MAX_AGE_MS = 7 * DAY_MS;

const STYLES = `
  :host { display: block; }
  ha-card {
    display: block;
    padding: 18px 18px 12px;
    box-sizing: border-box;
    color: var(--primary-text-color);
    line-height: normal;
    overflow: hidden;
    --ecc-secondary: var(--secondary-text-color);
    --ecc-divider: var(--divider-color, rgba(127,127,127,0.2));
    --ecc-surface: var(--secondary-background-color, rgba(127,127,127,0.06));
  }
  ha-card.dark {
    background: linear-gradient(160deg, #1f4d3d 0%, #173a2e 100%);
    color: #fff;
    --ecc-secondary: rgba(255,255,255,0.62);
    --ecc-divider: rgba(255,255,255,0.12);
    --ecc-surface: rgba(255,255,255,0.08);
    border: none;
  }
  .top { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 14px; }
  .title { font-size: 15px; font-weight: 500; }
  .sub { font-size: 12px; color: var(--ecc-secondary); margin-top: 2px; }
  .chip {
    font-size: 11px; font-weight: 500; padding: 3px 9px; border-radius: 999px;
    white-space: nowrap; display: inline-flex; align-items: center; gap: 5px;
  }
  .chip::before { content: ""; width: 6px; height: 6px; border-radius: 50%; background: currentColor; }
  .chip.ok { color: #1e8e4e; background: rgba(39,174,96,0.13); }
  .chip.warn { color: #c0561b; background: rgba(240,138,60,0.16); }
  ha-card.dark .chip.ok { color: #8ff0ad; background: rgba(143,240,173,0.14); }
  ha-card.dark .chip.warn { color: #ffb27a; background: rgba(255,178,122,0.16); }

  /* stats header */
  .stats { display: flex; gap: 12px; margin-bottom: 10px; }
  .stat { flex: 1 1 0; min-width: 0; }
  .stat .value { font-size: 28px; font-weight: 600; white-space: nowrap; letter-spacing: -0.6px; }
  .stat .unit { font-size: 14px; font-weight: 400; margin-left: 2px; color: var(--ecc-secondary); letter-spacing: 0; }
  .stat .label { font-size: 12px; color: var(--ecc-secondary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; margin-top: 2px; }
  .stat + .stat { border-left: 1px solid var(--ecc-divider); padding-left: 12px; }

  .chart { position: relative; width: 100%; }
  .chart svg { display: block; overflow: visible; }
  .chart text { font-family: inherit; font-size: 11px; fill: var(--ecc-secondary); }
  .chart text.cur { fill: var(--primary-text-color); font-weight: 600; }
  ha-card.dark .chart text.cur { fill: #fff; }
  .grid-line { stroke: var(--ecc-divider); stroke-dasharray: 3 5; }
  .axis-line { stroke: var(--ecc-divider); }
  .hit { fill: transparent; }
  .bar-group { transition: opacity 0.15s ease; }
  .bar-group.dim { opacity: 0.45; }
  .tooltip {
    position: absolute; pointer-events: none;
    background: var(--card-background-color, #fff); color: var(--primary-text-color);
    border: 1px solid var(--divider-color, rgba(127,127,127,0.25)); border-radius: 10px;
    padding: 7px 10px; font-size: 12px; white-space: nowrap;
    box-shadow: 0 4px 14px rgba(0,0,0,0.12);
    transform: translate(-50%, -100%); opacity: 0; transition: opacity 0.1s ease; z-index: 5;
  }
  ha-card.dark .tooltip { background: #0f2a20; color: #fff; border-color: rgba(255,255,255,0.15); }
  .tooltip.show { opacity: 1; }
  .tooltip b { font-weight: 600; }
  .tooltip .dot { display: inline-block; width: 8px; height: 8px; border-radius: 50%; margin-right: 6px; }
  .error { color: var(--error-color); padding: 8px 0; font-size: 14px; }
  .loading { color: var(--ecc-secondary); font-size: 12px; padding: 4px 0; }
`;

const escapeHtml = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const toNumber = (v) => {
  if (v === undefined || v === null || v === "" || v === "unavailable" || v === "unknown") return null;
  const n = typeof v === "number" ? v : parseFloat(v);
  return Number.isFinite(n) ? n : null;
};

const monthStart = (d) => new Date(d.getFullYear(), d.getMonth(), 1);
const addMonths = (d, n) => new Date(d.getFullYear(), d.getMonth() + n, 1);
const monthKey = (d) => `${d.getFullYear()}-${d.getMonth()}`;

/** A rectangle with all four corners rounded (radius clamped to fit). */
const roundedRect = (x, y, w, h, r) => {
  if (h <= 0 || w <= 0) return "";
  r = Math.max(0, Math.min(r, w / 2, h / 2));
  return `M${x + r},${y}h${w - 2 * r}a${r},${r} 0 0 1 ${r},${r}v${h - 2 * r}a${r},${r} 0 0 1 -${r},${r}` +
    `h-${w - 2 * r}a${r},${r} 0 0 1 -${r},-${r}v-${h - 2 * r}a${r},${r} 0 0 1 ${r},-${r}z`;
};

/** Round "max" up to a tidy axis limit and return the tick step. */
const niceScale = (max, targetTicks = 4) => {
  if (!(max > 0)) return { max: 10, step: 2.5 };
  const raw = max / targetTicks;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? 10 * mag;
  return { max: Math.ceil(max / step) * step, step };
};

class ElectricityCostCard extends HTMLElement {
  static getConfigForm() {
    const entity = (domain) => ({ entity: domain ? { domain } : {} });
    const typeSelect = {
      select: {
        mode: "dropdown",
        options: [
          { value: "monthly", label: "Resets every month" },
          { value: "total", label: "Ever-increasing total" },
        ],
      },
    };
    return {
      schema: [
        {
          type: "grid",
          name: "",
          schema: [
            { name: "title", selector: { text: {} } },
            {
              name: "variant",
              selector: { select: { mode: "dropdown", options: [
                { value: "clean", label: "Clean" },
                { value: "dark", label: "Dark tile" },
              ] } },
            },
          ],
        },
        {
          type: "expandable",
          name: "",
          title: "Sensors",
          expanded: true,
          flatten: true,
          schema: [
            { name: "cost_entity", selector: entity("sensor") },
            { name: "cost_entity_type", selector: typeSelect },
            { name: "consumption_entity", selector: entity("sensor") },
            { name: "consumption_entity_type", selector: typeSelect },
          ],
        },
        {
          type: "expandable",
          name: "",
          title: "Tariff",
          flatten: true,
          schema: [
            {
              type: "grid",
              name: "",
              schema: [
                { name: "price_entity", selector: entity() },
                { name: "price", selector: { number: { min: 0, step: 0.0001, mode: "box" } } },
                { name: "base_fee_entity", selector: entity() },
                { name: "base_fee", selector: { number: { min: 0, step: 0.01, mode: "box" } } },
              ],
            },
          ],
        },
        {
          type: "expandable",
          name: "",
          title: "Budget",
          flatten: true,
          schema: [
            {
              type: "grid",
              name: "",
              schema: [
                { name: "budget_entity", selector: entity() },
                { name: "budget", selector: { number: { min: 0, step: 1, mode: "box" } } },
              ],
            },
            { name: "budget_label", selector: { text: {} } },
          ],
        },
        {
          type: "expandable",
          name: "",
          title: "Display",
          flatten: true,
          schema: [
            {
              type: "grid",
              name: "",
              schema: [
                { name: "months", selector: { number: { min: 1, max: 24, mode: "box" } } },
                { name: "max", selector: { number: { min: 0, mode: "box" } } },
                { name: "currency", selector: { text: {} } },
                { name: "decimals", selector: { number: { min: 0, max: 3, mode: "box" } } },
                { name: "chart_height", selector: { number: { min: 100, max: 600, mode: "box", unit_of_measurement: "px" } } },
              ],
            },
            {
              name: "projection",
              selector: { select: { mode: "dropdown", options: [
                { value: "recent", label: "Recent daily average" },
                { value: "linear", label: "This month's average" },
              ] } },
            },
            { name: "projection_days", selector: { number: { min: 1, max: 365, mode: "box", unit_of_measurement: "days" } } },
            { name: "show_header", selector: { boolean: {} } },
            { name: "show_status", selector: { boolean: {} } },
          ],
        },
      ],
      computeLabel: (s) => ({
        title: "Title",
        variant: "Design",
        cost_entity: "Monthly cost sensor",
        cost_entity_type: "Cost sensor type",
        consumption_entity: "Energy consumption sensor",
        consumption_entity_type: "Consumption sensor type",
        price_entity: "Price per kWh (entity)",
        price: "Price per kWh (fixed)",
        base_fee_entity: "Monthly base fee (entity)",
        base_fee: "Monthly base fee (fixed)",
        budget_entity: "Budget (entity)",
        budget: "Budget (fixed)",
        budget_label: "Budget label",
        months: "Months shown",
        max: "Y-axis maximum",
        currency: "Currency symbol",
        decimals: "Decimals",
        chart_height: "Chart height",
        projection: "Projection based on",
        projection_days: "Days for the daily average",
        show_header: "Show header values",
        show_status: "Show budget status",
      }[s.name] ?? s.name),
      computeHelper: (s) => ({
        cost_entity: "Optional if consumption and price are set",
        consumption_entity: "Used for the projection and the consumption value",
        budget: "E.g. your monthly advance payment; drawn as a dashed line",
        months: "Including the current month",
        projection: "Recent: used so far + remaining days × recent daily use",
        max: "Leave empty for automatic scaling",
      }[s.name]),
    };
  }

  static getStubConfig(hass) {
    const ids = Object.keys(hass?.states ?? {});
    const cost = ids.find((id) => id.startsWith("sensor.") && /cost|kosten/i.test(id) && /electric|strom|power|energy/i.test(id));
    const energy = ids.find((id) => id.startsWith("sensor.") && hass.states[id].attributes?.device_class === "energy");
    const stub = { title: "Electricity Cost" };
    if (cost) stub.cost_entity = cost;
    if (energy) stub.consumption_entity = energy;
    if (!cost) stub.price = 0.3;
    return stub;
  }

  setConfig(config) {
    if (!config) throw new Error("Invalid configuration");
    const hasPrice = config.price_entity || config.price !== undefined;
    if (!config.cost_entity && !(config.consumption_entity && hasPrice)) {
      throw new Error("Set cost_entity, or consumption_entity together with price/price_entity");
    }
    const variant = VARIANTS[config.variant] ? config.variant : DEFAULTS.variant;
    const v = VARIANTS[variant];
    this._v = v;
    this._config = {
      ...DEFAULTS,
      chart_height: v.chart_height,
      ...config,
      variant,
      colors: { ...v.colors, ...(config.colors || {}) },
    };
    this._config.months = Math.max(1, Math.min(36, parseInt(this._config.months, 10) || DEFAULTS.months));
    this._stats = undefined;
    this._daily = undefined;
    this._statsError = undefined;
    this._statsFetchedAt = 0;
    this._loadCache();
    this._lastKey = undefined;
    if (!this.shadowRoot) {
      this.attachShadow({ mode: "open" });
      this.shadowRoot.innerHTML = `<style>${STYLES}</style><ha-card></ha-card>`;
    }
    this._fetchStats();
    this._render();
  }

  set hass(hass) {
    const first = !this._hass;
    this._hass = hass;
    if (first || !this._statsFetchedAt) this._fetchStats();
    const key = ENTITY_KEYS.map((k) => {
      const s = this._config?.[k] && hass.states[this._config[k]];
      return s ? `${s.state}|${s.attributes?.unit_of_measurement ?? ""}` : "";
    }).join(";");
    if (key === this._lastKey) return;
    this._lastKey = key;
    this._render();
  }

  connectedCallback() {
    this._timer = setInterval(() => {
      if (Date.now() - this._statsFetchedAt > STATS_REFRESH_MS) this._fetchStats();
      else this._render();
    }, 60000);
    if (!this._resizeObserver) {
      this._resizeObserver = new ResizeObserver(() => {
        const w = this.shadowRoot?.querySelector(".chart")?.clientWidth;
        if (w && w !== this._chartWidth) this._render();
      });
    }
    this._resizeObserver.observe(this);
  }

  disconnectedCallback() {
    clearInterval(this._timer);
    this._resizeObserver?.disconnect();
  }

  getCardSize() {
    return Math.ceil((this._config?.chart_height ?? 220) / 50) + 3;
  }

  getGridOptions() {
    return { columns: 12, min_columns: 6, rows: "auto" };
  }

  // ---------- data ----------

  _state(key) {
    const id = this._config[key];
    return id ? this._hass?.states[id] : undefined;
  }

  /** Value from an entity (preferred) or a fixed number in the config. */
  _param(name) {
    const fromEntity = toNumber(this._state(`${name}_entity`)?.state);
    if (fromEntity !== null) return fromEntity;
    return toNumber(this._config[name]);
  }

  _currency() {
    return this._config.currency || this._state("cost_entity")?.attributes?.unit_of_measurement || "€";
  }

  _consumptionUnit() {
    return this._state("consumption_entity")?.attributes?.unit_of_measurement || "kWh";
  }

  /** The queries this config needs; also the cache key. */
  _queries() {
    const c = this._config;
    const now = new Date();
    const ids = [c.cost_entity, c.consumption_entity].filter(Boolean);
    // Daily history of the sensor the projection is based on.
    const dailyId = c.projection === "linear" ? null
      : c.consumption_entity && (c.price_entity || c.price !== undefined) ? c.consumption_entity : c.cost_entity;
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const days = Math.max(1, parseInt(c.projection_days, 10) || DEFAULTS.projection_days);
    return {
      key: CACHE_PREFIX + JSON.stringify([ids, c.months, dailyId, days, c.projection]),
      monthly: ids.length && {
        type: "recorder/statistics_during_period",
        start_time: addMonths(monthStart(now), -(c.months - 1)).toISOString(),
        end_time: addMonths(monthStart(now), 1).toISOString(),
        statistic_ids: ids,
        period: "month",
        types: ["state", "change", "max"],
      },
      daily: dailyId && {
        type: "recorder/statistics_during_period",
        start_time: new Date(today.getFullYear(), today.getMonth(), today.getDate() - days - 1).toISOString(),
        end_time: today.toISOString(),
        statistic_ids: [dailyId],
        period: "day",
        types: ["state", "change"],
      },
      dailyId,
    };
  }

  /** Show the last known history right away; fresh data replaces it when it arrives. */
  _loadCache() {
    try {
      const { key } = this._queries();
      const cached = JSON.parse(localStorage.getItem(key) || "null");
      if (!cached || Date.now() - cached.t > CACHE_MAX_AGE_MS) return;
      this._stats = cached.stats;
      this._daily = cached.daily;
    } catch (_) {
      // Storage unavailable or corrupt: just load normally.
    }
  }

  _saveCache(key) {
    try {
      localStorage.setItem(key, JSON.stringify({ t: Date.now(), stats: this._stats, daily: this._daily }));
    } catch (_) {
      // Quota or private mode: caching is optional.
    }
  }

  async _fetchStats() {
    if (!this._hass?.callWS || !this._config) return;
    const q = this._queries();
    if (!q.monthly) return;
    // A newer fetch (e.g. after a config change) wins over one still running.
    const token = (this._fetchToken = (this._fetchToken || 0) + 1);
    const current = () => token === this._fetchToken;
    this._statsFetchedAt = Date.now();

    // Both queries run in parallel and each one renders as soon as it arrives,
    // so the monthly bars don't wait for the (larger) daily query.
    const monthly = this._hass.callWS(q.monthly).then(
      (res) => {
        if (!current()) return;
        this._stats = res || {};
        this._statsError = undefined;
        this._render();
      },
      (err) => {
        if (!current()) return;
        if (!this._stats) this._stats = {};
        this._statsError = err?.message || String(err);
        this._render();
      }
    );
    const daily = q.daily
      ? this._hass.callWS(q.daily).then(
          (res) => {
            if (!current()) return;
            this._daily = { id: q.dailyId, rows: res?.[q.dailyId] || [] };
            this._render();
          },
          () => {}
        )
      : Promise.resolve((this._daily = null));

    await Promise.all([monthly, daily]);
    if (current() && !this._statsError) this._saveCache(q.key);
  }

  /** Map of "YYYY-M" -> { state, change, max } for one statistic id. */
  _monthlyRows(entityId) {
    const rows = (entityId && this._stats?.[entityId]) || [];
    const map = {};
    for (const r of rows) {
      const t = typeof r.start === "number" ? r.start : Date.parse(r.start);
      // Shift into the month so a server/browser time zone mismatch can't move the row.
      map[monthKey(new Date(t + 2 * DAY_MS))] = r;
    }
    return map;
  }

  /** Value of one month from statistics, depending on how the sensor behaves. */
  _statValue(row, type) {
    if (!row) return null;
    if (type === "total") return toNumber(row.change);
    return toNumber(row.state) ?? toNumber(row.max);
  }

  /** Live value for the running month. */
  _currentValue(key, row) {
    const live = toNumber(this._state(key)?.state);
    if (this._config[`${key}_type`] !== "total") return live;
    // Ever-increasing meter: subtract the meter reading at the start of the month.
    const st = toNumber(row?.state);
    const ch = toNumber(row?.change);
    if (live !== null && st !== null && ch !== null) return Math.max(0, live - (st - ch));
    return toNumber(row?.change);
  }

  /**
   * Average use per day over the last complete days (from daily statistics),
   * or null when there is not enough history.
   */
  _dailyRate(entityKey) {
    const c = this._config;
    if (c.projection === "linear" || !this._daily || this._daily.id !== c[entityKey]) return null;
    const days = Math.max(1, parseInt(c.projection_days, 10) || DEFAULTS.projection_days);
    const rows = this._daily.rows;
    const values = [];
    for (let i = 0; i < rows.length; i++) {
      let v = toNumber(rows[i].change);
      if (v === null && i > 0) {
        // No "change" (e.g. measurement sensors): use the difference of the day-end states.
        const a = toNumber(rows[i - 1].state);
        const b = toNumber(rows[i].state);
        if (a !== null && b !== null) v = b - a;
      }
      if (v !== null && v >= 0) values.push(v); // negative = meter reset, skip
    }
    const recent = values.slice(-days);
    if (recent.length < Math.min(3, days)) return null;
    this._rateDays = recent.length;
    return recent.reduce((a, b) => a + b, 0) / recent.length;
  }

  _computeData() {
    const c = this._config;
    const now = new Date();
    const curStart = monthStart(now);
    const nextStart = addMonths(curStart, 1);
    const daysInMonth = Math.round((nextStart - curStart) / DAY_MS);
    const elapsedDays = Math.max(1, (now - curStart) / DAY_MS);

    const price = this._param("price");
    const baseFee = this._param("base_fee") ?? 0;
    const budget = this._param("budget");

    const costRows = this._monthlyRows(c.cost_entity);
    const consRows = this._monthlyRows(c.consumption_entity);
    const curKey = monthKey(curStart);

    const consumption = c.consumption_entity ? this._currentValue("consumption_entity", consRows[curKey]) : null;

    let cost = c.cost_entity ? this._currentValue("cost_entity", costRows[curKey]) : null;
    if (cost === null && consumption !== null && price !== null) {
      cost = consumption * price + baseFee * (elapsedDays / daysInMonth);
    }

    // Projection: what is used so far plus the remaining days at the recent daily
    // rate; falls back to extrapolating this month's average.
    const remainingDays = Math.max(0, (nextStart - now) / DAY_MS);
    let projected = null;
    let projectedConsumption = null;
    let projectionBasis = null;
    if (consumption !== null && price !== null) {
      const rate = this._dailyRate("consumption_entity");
      projectionBasis = rate !== null ? "recent" : "linear";
      projectedConsumption = rate !== null ? consumption + rate * remainingDays : consumption * (daysInMonth / elapsedDays);
      projected = projectedConsumption * price + baseFee;
    } else if (cost !== null) {
      const rate = this._dailyRate("cost_entity");
      projectionBasis = rate !== null ? "recent" : "linear";
      projected = rate !== null
        ? cost + rate * remainingDays
        : Math.max(0, cost - baseFee) * (daysInMonth / elapsedDays) + baseFee;
    }
    if (projected !== null && cost !== null) projected = Math.max(projected, cost);
    this._projection = { basis: projectionBasis, consumption: projectedConsumption };

    const bars = [];
    for (let i = c.months - 1; i >= 0; i--) {
      const start = addMonths(curStart, -i);
      const key = monthKey(start);
      const isCurrent = i === 0;
      let value;
      let cons;
      if (isCurrent) {
        value = cost;
        cons = consumption;
      } else {
        cons = this._statValue(consRows[key], c.consumption_entity_type);
        value = c.cost_entity ? this._statValue(costRows[key], c.cost_entity_type) : null;
        if (value === null && !c.cost_entity && cons !== null && price !== null) value = cons * price + baseFee;
      }
      bars.push({ start, isCurrent, value, consumption: cons, projected: isCurrent ? projected : null });
    }

    return { cost, projected, consumption, budget, bars };
  }

  // ---------- formatting ----------

  _lang() {
    return this._hass?.locale?.language || this._hass?.language || navigator.language;
  }

  _fmt(v, decimals = this._config.decimals) {
    if (v === null || v === undefined) return "–";
    try {
      return v.toLocaleString(this._lang(), { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
    } catch (_) {
      return v.toFixed(decimals);
    }
  }

  _monthName(d, style = "short") {
    try {
      return d.toLocaleString(this._lang(), style === "long" ? { month: "long", year: "numeric" } : { month: "short" });
    } catch (_) {
      return d.toLocaleString(undefined, { month: style });
    }
  }

  // ---------- rendering ----------

  _statusChip(data) {
    const c = this._config;
    if (c.show_status === false || data.budget === null || data.projected === null) return "";
    const diff = data.projected - data.budget;
    const cur = escapeHtml(this._currency());
    return diff > 0
      ? `<span class="chip warn">${this._fmt(diff, 0)}${cur} over ${escapeHtml(c.budget_label)}</span>`
      : `<span class="chip ok">${this._fmt(-diff, 0)}${cur} under ${escapeHtml(c.budget_label)}</span>`;
  }

  _labels() {
    const c = this._config;
    return {
      cost: c.cost_label ?? "This month",
      projected: c.projected_label ?? "Projected",
      consumption: c.consumption_label ?? "Consumption",
    };
  }

  _header(data) {
    const c = this._config;
    const cur = escapeHtml(this._currency());
    const kwh = escapeHtml(this._consumptionUnit());
    const L = this._labels();
    const items = [{ key: "cost", value: data.cost, unit: cur }];
    if (data.projected !== null) items.push({ key: "projected", value: data.projected, unit: cur });
    if (c.consumption_entity) items.push({ key: "consumption", value: data.consumption, unit: kwh });

    const stats = items.map((it) => {
      const color = c.colors[it.key];
      return `<div class="stat">
        <div class="value" style="color:${color}">${this._fmt(it.value)}<span class="unit">${it.unit}</span></div>
        <div class="label">${escapeHtml(L[it.key])}</div>
      </div>`;
    });
    return `<div class="stats">${stats.join("")}</div>`;
  }

  _chart(data, width) {
    const c = this._config;
    const v = this._v;
    const cur = this._currency();
    const height = Math.max(100, parseInt(c.chart_height, 10) || v.chart_height);
    const padL = 38;
    const padR = 0;
    const padT = 10;
    const padB = 24;
    const plotW = Math.max(10, width - padL - padR);
    const plotH = height - padT - padB;

    const values = data.bars.flatMap((b) => [b.value, b.projected]).filter((x) => x !== null);
    if (data.budget !== null) values.push(data.budget);
    const peak = Math.max(0, ...values);
    const scale = toNumber(c.max) ? { max: toNumber(c.max), step: niceScale(toNumber(c.max)).step } : niceScale(peak * 1.04);
    const y = (val) => padT + plotH - (Math.min(val, scale.max) / scale.max) * plotH;
    this._y = y;

    let svg = "";
    // Grid and y labels
    const budgetY = data.budget !== null && data.budget <= scale.max ? y(data.budget) : null;
    for (let t = 0; t <= scale.max + 1e-9; t += scale.step) {
      const yy = y(t);
      if ((budgetY === null || Math.abs(yy - budgetY) > 12)) {
        const label = `${this._fmt(t, Number.isInteger(scale.step) ? 0 : 1)}${cur}`;
        svg += `<text x="${padL - 8}" y="${yy + 4}" text-anchor="end">${escapeHtml(label)}</text>`;
      }
      if (t === 0) svg += `<line class="axis-line" x1="${padL}" x2="${padL + plotW}" y1="${yy}" y2="${yy}"/>`;
      else svg += `<line class="grid-line" x1="${padL}" x2="${padL + plotW}" y1="${yy}" y2="${yy}"/>`;
    }

    // Bars
    const slot = plotW / data.bars.length;
    const barW = Math.min(56, slot * 0.58);
    const r = Math.min(7, barW / 4);
    data.bars.forEach((b, i) => {
      const x = padL + slot * i + (slot - barW) / 2;
      let g = "";
      // Current month: light bar from 0 up to the projection, actual cost drawn over it.
      if (b.isCurrent && b.projected !== null && b.projected > 0) {
        g += `<path d="${roundedRect(x, y(b.projected), barW, y(0) - y(b.projected), r)}" fill="${c.colors.projected_bar}"/>`;
      }
      if (b.value !== null && b.value > 0) {
        g += `<path d="${roundedRect(x, y(b.value), barW, y(0) - y(b.value), r)}" fill="${c.colors.cost}"/>`;
      }
      svg += `<g class="bar-group" data-i="${i}">${g}<rect class="hit" x="${padL + slot * i}" y="0" width="${slot}" height="${height - padB}"/></g>`;
      svg += `<text class="${b.isCurrent ? "cur" : ""}" x="${x + barW / 2}" y="${height - 6}" text-anchor="middle">${escapeHtml(this._monthName(b.start))}</text>`;
    });

    // Budget line with a value tag in the y-axis gutter.
    if (budgetY !== null) {
      const text = `${this._fmt(data.budget, Number.isInteger(data.budget) ? 0 : c.decimals)}${cur}`;
      const tw = Math.max(30, text.length * 6.2 + 10);
      const tx = padL - 4 - tw;
      svg += `<line x1="${padL}" x2="${padL + plotW}" y1="${budgetY}" y2="${budgetY}" stroke="${c.colors.budget}" stroke-opacity="0.75" stroke-width="1.25" stroke-dasharray="5 4" pointer-events="none"/>`;
      svg += `<g><title>${escapeHtml(c.budget_label)}</title><rect x="${tx}" y="${budgetY - 9}" width="${tw}" height="18" rx="9" fill="${c.colors.budget}"/>` +
        `<text x="${tx + tw / 2}" y="${budgetY + 3.5}" text-anchor="middle" style="fill:${this._v.card_class === "dark" ? "#173a2e" : "#fff"};font-size:10px;font-weight:600">${escapeHtml(text)}</text></g>`;
    }

    return `<svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${svg}</svg><div class="tooltip"></div>`;
  }

  _tooltipHtml(b) {
    const c = this._config;
    const cur = escapeHtml(this._currency());
    const line = (color, label, val, unit) =>
      `<div><span class="dot" style="background:${color}"></span>${escapeHtml(label)}: <b>${this._fmt(val)} ${escapeHtml(unit)}</b></div>`;
    let html = `<div style="margin-bottom:4px;font-weight:600">${escapeHtml(this._monthName(b.start, "long"))}</div>`;
    html += line(c.colors.cost, b.isCurrent ? "So far" : "Cost", b.value, cur);
    if (b.isCurrent && b.projected !== null) html += line(c.colors.projected_bar, "Projected", b.projected, cur);
    if (b.consumption !== null && b.consumption !== undefined) html += line(c.colors.consumption, "Consumption", b.consumption, this._consumptionUnit());
    if (b.isCurrent && this._projection?.consumption != null) {
      html += line(c.colors.consumption, "Projected use", this._projection.consumption, this._consumptionUnit());
    }
    if (b.isCurrent && this._projection?.basis) {
      const note = this._projection.basis === "recent"
        ? `Projection: average of the last ${this._rateDays} days`
        : "Projection: this month's average";
      html += `<div style="margin-top:4px;font-size:11px;opacity:0.7">${escapeHtml(note)}</div>`;
    }
    return html;
  }

  _bindTooltip(data) {
    const chart = this.shadowRoot.querySelector(".chart");
    const tip = chart?.querySelector(".tooltip");
    if (!tip) return;
    const groups = chart.querySelectorAll(".bar-group");
    const hide = () => {
      tip.classList.remove("show");
      groups.forEach((g) => g.classList.remove("dim"));
    };
    groups.forEach((g) => {
      const b = data.bars[+g.dataset.i];
      const show = () => {
        tip.innerHTML = this._tooltipHtml(b);
        const hit = g.querySelector(".hit");
        const cx = +hit.getAttribute("x") + +hit.getAttribute("width") / 2;
        const top = Math.max(b.value ?? 0, b.projected ?? 0);
        tip.style.top = `${Math.max(tip.offsetHeight || 60, this._y(top) - 8)}px`;
        const half = tip.offsetWidth / 2 || 70;
        tip.style.left = `${Math.min(Math.max(cx, half), chart.clientWidth - half)}px`;
        tip.classList.add("show");
        groups.forEach((o) => o.classList.toggle("dim", o !== g));
      };
      g.addEventListener("mouseenter", show);
      g.addEventListener("touchstart", show, { passive: true });
      g.addEventListener("mouseleave", hide);
    });
    chart.addEventListener("mouseleave", hide);
  }

  _render() {
    if (!this._config || !this._hass || !this.shadowRoot) return;
    const c = this._config;
    const card = this.shadowRoot.querySelector("ha-card");
    card.className = this._v.card_class || "";

    const missing = ENTITY_KEYS.filter((k) => c[k] && !this._hass.states[c[k]]).map((k) => c[k]);
    if (missing.length) {
      card.innerHTML = `<div class="error">Entity not found: ${missing.map(escapeHtml).join(", ")}</div>`;
      return;
    }

    const data = this._computeData();
    const width = card.clientWidth ? card.clientWidth - 36 : this._chartWidth || 400;
    this._chartWidth = width;

    const sub = `<div class="sub">${escapeHtml(this._monthName(new Date(), "long"))}</div>`;
    const top = c.title || c.show_status !== false
      ? `<div class="top"><div><div class="title">${escapeHtml(c.title || "")}</div>${c.title ? sub : ""}</div>${this._statusChip(data)}</div>`
      : "";
    const header = c.show_header !== false ? this._header(data) : "";
    const status = this._statsError
      ? `<div class="error">Could not load statistics: ${escapeHtml(this._statsError)}</div>`
      : !this._stats
        ? `<div class="loading">Loading history…</div>`
        : "";

    card.innerHTML = `${top}${header}${status}<div class="chart">${this._chart(data, width)}</div>`;
    this._bindTooltip(data);
  }
}

customElements.define("electricity-cost-card", ElectricityCostCard);

window.customCards = window.customCards || [];
window.customCards.push({
  type: "electricity-cost-card",
  name: "Electricity Cost Card",
  description: "Monthly electricity cost with projection, consumption and a budget line.",
  preview: true,
  documentationURL: "https://github.com/ChrisKra/ha-electricity-cost-card",
});

console.info(
  `%c ELECTRICITY-COST-CARD %c v${CARD_VERSION} `,
  "color:white;background:#27ae60;font-weight:700;",
  "color:#27ae60;background:white;font-weight:700;"
);
