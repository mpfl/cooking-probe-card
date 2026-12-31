// One iGrill probe: reading, chart, target controls and estimated ready time.
// Usage: { type: "custom:cooking-probe-card", probe: 1, presets: [63, 75, 95] }
const WINDOW_MS = 60 * 60 * 1000;
// Follows the Time format setting in the user's Home Assistant profile.
const clock = (ms, locale) => {
  const format = locale?.time_format;
  const options = { hour: "numeric", minute: "2-digit" };
  if (format === "24") options.hourCycle = "h23";
  if (format === "12") options.hour12 = true;
  return new Date(ms).toLocaleTimeString(format === "system" ? undefined : locale?.language, options);
};

// Error margin in minutes that held 8 times in 10 when replayed on three recorded
// cooks, by the minutes predicted. Beyond two hours the estimate is only a guess.
const margin = (mins) => (mins < 15 ? "±2" : mins < 30 ? "±7" : mins < 60 ? "±15" : mins < 120 ? "±40" : null);

// Readings are whole degrees, so average them into 2-minute points and curve
// through those rather than drawing every step.
const curve = (points, x, y) => {
  if (points.length < 2) return "";
  const first = points[0][0];
  const last = points[points.length - 1];
  const size = WINDOW_MS / 30;
  const means = [points[0]];
  for (let a = first; a < last[0]; a += size) {
    const b = Math.min(a + size, last[0]);
    let sum = 0;
    for (let i = 0; i < points.length - 1; i++) {
      sum += points[i][1] * Math.max(Math.min(points[i + 1][0], b) - Math.max(points[i][0], a), 0);
    }
    means.push([(a + b) / 2, sum / (b - a)]);
  }
  means.push(last);
  let d = `M${x(means[0][0])},${y(means[0][1])}`;
  for (let i = 1; i < means.length - 1; i++) {
    const [t, v] = means[i];
    const [nt, nv] = means[i + 1];
    d += `Q${x(t)},${y(v)} ${x((t + nt) / 2)},${y((v + nv) / 2)}`;
  }
  return `${d}L${x(last[0])},${y(last[1])}`;
};

class CookingProbeCard extends HTMLElement {
  setConfig(config) {
    if (!config.probe) throw new Error("probe is required");
    const n = config.probe;
    this._n = n;
    this._presets = config.presets || [63, 75, 95];
    this._ids = {
      temp: `sensor.olimex_esp32_poe_igrill_v2_temp_probe_${n}`,
      target: `input_number.igrill_probe_target_${n}`,
      eta: `sensor.igrill_probe_${n}_ready_at`,
    };
    this._points = [];
    this._fetched = 0;
  }

  set hass(hass) {
    this._hass = hass;
    if (!this.shadowRoot) this._build();
    if (Date.now() - this._fetched > 60000) this._fetch();
    this._render();
  }

  connectedCallback() {
    this._timer = setInterval(() => this._hass && (this.hass = this._hass), 15000);
  }

  disconnectedCallback() {
    clearInterval(this._timer);
  }

  getCardSize() {
    return 4;
  }

  _build() {
    const root = this.attachShadow({ mode: "open" });
    root.innerHTML = `<style>
      ha-card { padding: 12px; color: var(--primary-text-color); }
      .head { display: flex; justify-content: space-between; align-items: baseline; }
      .name { font-weight: 500; }
      .now { font-size: 24px; }
      .body { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin: 8px 0; }
      .chart { position: relative; min-height: 112px; touch-action: pan-y; }
      svg { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; }
      path, line { fill: none; vector-effect: non-scaling-stroke; }
      .series { stroke: var(--primary-color); stroke-width: 2; stroke-linejoin: round; }
      .goal { stroke: var(--secondary-text-color); stroke-width: 1; stroke-dasharray: 4 4; }
      .cross { stroke: var(--divider-color); stroke-width: 1; }
      .tip { position: absolute; top: 0; left: 0; font-size: 12px; background: var(--card-background-color); }
      .controls { display: flex; flex-direction: column; justify-content: center; gap: 8px; }
      .label { text-align: center; font-size: 12px; color: var(--secondary-text-color); }
      .row { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
      button { flex: 1; min-height: 44px; border: 0; border-radius: 12px; cursor: pointer;
        font: inherit; color: inherit; background: var(--secondary-background-color); }
      button.on { outline: 2px solid var(--primary-color); }
      .value { flex: 1.4; text-align: center; font-size: 18px; white-space: nowrap; }
      .eta { text-align: center; }
    </style>
    <ha-card>
      <div class="head"><span class="name">Probe ${this._n}</span><span class="now"></span></div>
      <div class="body">
        <div class="chart">
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label="Probe ${this._n} temperature, last hour">
            <line class="goal" x1="0" x2="100"></line><path class="series"></path><line class="cross" y1="0" y2="100"></line>
          </svg>
          <div class="tip"></div>
        </div>
        <div class="controls">
          <div class="label">Target</div>
          <div class="row"><button class="down" aria-label="Lower target">−</button><span class="value"></span><button class="up" aria-label="Raise target">+</button></div>
          <div class="row presets">${this._presets.map((t) => `<button data-t="${Number(t)}">${Number(t)}°</button>`).join("")}</div>
        </div>
      </div>
      <div class="eta"></div>
    </ha-card>`;
    const $ = (s) => root.querySelector(s);
    this._el = Object.fromEntries(["now", "value", "eta", "chart", "series", "goal", "cross", "tip"].map((c) => [c, $("." + c)]));
    this._buttons = [...root.querySelectorAll("button[data-t]")];
    this._buttons.forEach((b) => b.addEventListener("click", () => this._set(Number(b.dataset.t))));
    $(".down").addEventListener("click", () => this._set(this._target() - 1));
    $(".up").addEventListener("click", () => this._set(this._target() + 1));
    this._el.chart.addEventListener("pointermove", (e) => this._hover(e));
    this._el.chart.addEventListener("pointerdown", (e) => this._hover(e));
    this._el.chart.addEventListener("pointerleave", () => this._hover());
    this._hover();
  }

  _num(key) {
    return parseFloat(this._hass.states[this._ids[key]]?.state);
  }

  // The pending value lets quick taps add up before Home Assistant replies.
  _target() {
    return this._pending ?? (this._num("target") || 0);
  }

  async _set(value) {
    const v = Math.min(Math.max(Math.round(value), 0), 300);
    this._pending = v;
    this._render();
    try {
      await this._hass.callService("input_number", "set_value", { entity_id: this._ids.target, value: v });
    } finally {
      if (this._pending === v) setTimeout(() => { if (this._pending === v) { this._pending = undefined; this._render(); } }, 1000);
    }
  }

  async _fetch() {
    this._fetched = Date.now();
    const id = this._ids.temp;
    const result = await this._hass.callWS({
      type: "history/history_during_period",
      start_time: new Date(Date.now() - WINDOW_MS).toISOString(),
      entity_ids: [id],
      minimal_response: true,
      no_attributes: true,
    });
    this._points = (result[id] || []).map((p) => [(p.lu ?? p.lc) * 1000, parseFloat(p.s)]).filter((p) => p[1] > 0);
    this._render();
  }

  _render() {
    const temp = this._num("temp");
    const target = this._target();
    const eta = Date.parse(this._hass.states[this._ids.eta]?.state);
    const el = this._el;

    el.now.textContent = isNaN(temp) ? "–" : `${Math.round(temp)} °C`;
    el.value.textContent = target > 0 ? `${target} °C` : "Off";
    this._buttons.forEach((b) => b.classList.toggle("on", Number(b.dataset.t) === target));

    let text = "Estimating…";
    if (!(target > 0)) text = "No target set";
    else if (temp >= target) text = "Target reached";
    else if (!isNaN(eta)) {
      const mins = Math.max(Math.round((eta - Date.now()) / 60000), 0);
      const error = margin(mins);
      text = error
        ? `Ready about ${clock(eta, this._hass.locale)} (${mins} min, ${error})`
        : `Rough guess: ${clock(eta, this._hass.locale)}, likely sooner`;
    }
    el.eta.textContent = text;

    const end = Date.now();
    const start = end - WINDOW_MS;
    const points = this._points.map(([t, v]) => [Math.max(t, start), v]);
    if (temp > 0) points.push([end, temp]);
    const values = points.map((p) => p[1]).concat(target > 0 ? [target] : []);
    const low = Math.min(...values) - 2;
    const high = Math.max(...values) + 2;
    const x = (t) => ((t - start) / WINDOW_MS) * 100;
    const y = (v) => 100 - ((v - low) / (high - low)) * 100;
    this._scale = { start, y };
    this._drawn = points;
    el.series.setAttribute("d", curve(points, x, y));
    el.goal.style.display = target > 0 ? "" : "none";
    if (target > 0) {
      el.goal.setAttribute("y1", y(target));
      el.goal.setAttribute("y2", y(target));
    }
  }

  _hover(event) {
    const { tip, cross, chart } = this._el;
    cross.style.display = tip.style.display = "none";
    if (!event || !this._drawn?.length) return;
    const box = chart.getBoundingClientRect();
    const share = Math.min(Math.max((event.clientX - box.left) / box.width, 0), 1);
    const time = this._scale.start + share * WINDOW_MS;
    const point = this._drawn.filter((p) => p[0] <= time).pop();
    if (!point) return;
    cross.setAttribute("x1", share * 100);
    cross.setAttribute("x2", share * 100);
    tip.textContent = `${clock(time, this._hass.locale)} · ${Math.round(point[1])} °C`;
    cross.style.display = tip.style.display = "";
  }
}

customElements.define("cooking-probe-card", CookingProbeCard);
