"use strict";

const byId = id => document.getElementById(id);
const form = byId("run-form");
const scenario = byId("scenario");
const policy = byId("policy");
const level = byId("allow-level");
const runButton = byId("run-button");
const play = byId("play-button");
const playhead = byId("playhead");
const showTruth = byId("show-truth");
const canvas = byId("timeline");
const chart = canvas.getContext("2d");
const jumpButtons = [...document.querySelectorAll("[data-jump]")];

const palette = {
  pressure: "#7ce6cb",
  level: "#8eaef0",
  valve: "#ffae78",
  flow: "#c4a6f1",
  reference: "#e5eaef",
  returned: "#f7c095",
  grid: "#2a3c47",
  labels: "#afc1c9"
};
const stageLabels = {baseline: "Baseline", probe: "Probe response", decision: "Decision", recovery: "Meter recovery"};
const statusLabels = {pending: "Gathering evidence", inferred: "Flow inferred", ambiguous: "Estimate withheld", mismatch: "No compatible model"};
const recoveryLabels = {quarantined: "Quarantined", probation: "Validating return", admitted: "Meter admitted"};
const lanes = [
  {key: "pressure", name: "PRESSURE", unit: "kPa", minimum: .15},
  {key: "level", name: "LEVEL", unit: "mm", minimum: 3},
  {key: "valve", name: "VALVE POSITION", unit: "%", minimum: 10},
  {key: "flow", name: "INLET FLOW", unit: "L/min", minimum: .75}
];
const number = Number.isFinite;
const tidy = (value, places = 1) => number(value) ? value.toFixed(places) : "—";
const signed = (value, digits = 1) => number(value) ? (value > 0 ? "+" : "") + tidy(value, digits) : "—";
let replay = null;
let index = 0;
let animation = 0;
let paused = true;
let isLoading = false;
let playbackStart = null;
let timelineCursor = 0;
let earlierStage = null;
let chartGeometry = null;

function setText(id, value) {
  const node = byId(id);
  if (node.textContent !== String(value)) node.textContent = value;
}

function stageOf(frame) {
  return frame.recovery ? "recovery" : frame.stage;
}

function inspect(state) {
  if (!state || !Array.isArray(state.frames) || !state.frames.length ||
      !state.frames.every((frame, position, frames) => number(frame.t) &&
        (position === 0 || frame.t > frames[position - 1].t)) ||
      !Array.isArray(state.candidates) || !state.summary || !state.action) {
    throw new Error("The server returned an incomplete replay.");
  }
  return state;
}

function setConnection(message, connected) {
  const indicator = byId("connection");
  indicator.dataset.connected = String(connected);
  indicator.lastChild.textContent = " " + message;
}

function configurePhases() {
  const seen = new Set(replay.frames.map(stageOf));
  for (const button of jumpButtons) {
    const available = seen.has(button.dataset.jump);
    button.disabled = !available;
    if (button.dataset.jump === "recovery") button.hidden = !available;
  }
}

function renderCandidates(decided) {
  const tbody = byId("candidate-rows");
  tbody.replaceChildren();
  const entries = decided ? [...replay.candidates].sort((a, b) => Number(b.compatible) - Number(a.compatible)) : replay.candidates;
  for (const entry of entries) {
    const row = tbody.insertRow();
    const label = row.insertCell();
    label.textContent = entry.label;
    if (decided && typeof entry.compatible === "boolean") {
      const badge = document.createElement("span");
      badge.className = "candidate-badge";
      badge.textContent = entry.compatible ? "Compatible" : "Excluded";
      badge.dataset.compatible = String(entry.compatible);
      label.append(badge);
    }
    row.insertCell().textContent = signed(entry.pressure, 2);
    row.insertCell().textContent = signed(entry.level, 2);
    row.insertCell().textContent = tidy(entry.flow, 2);
  }
}

function renderFrame() {
  if (!replay) return;
  const frame = replay.frames[index];
  const stage = stageOf(frame);
  const status = frame.status;
  const decided = status !== "pending" && (stage === "decision" || stage === "recovery");
  const recovery = frame.recovery;
  const admitted = recovery === "admitted";
  document.body.dataset.stage = stage;
  document.body.dataset.status = status;
  document.body.dataset.recovery = recovery ?? "";
  document.body.dataset.tone = status === "ambiguous" || status === "mismatch" ||
    recovery === "quarantined" ? "warn" : "normal";
  setText("stage-chip", stageLabels[stage] ?? stage);
  setText("decision-status", statusLabels[status] ?? status);
  const final = decided ? replay.summary : frame;
  setText("decision-flow", tidy(final.flow, 2));
  const hasInterval = number(final.low) && number(final.high);
  setText("decision-interval", hasInterval ?
    `${tidy(final.low, 2)}–${tidy(final.high, 2)} L/min · Pre-probe model range` :
    number(final.flow) ? "Pre-probe inlet flow" : "No flow estimate issued");
  setText("decision-message", decided ? replay.summary.message ?? "" : stage === "baseline" ?
    "FT101 is offline. Compare the hypotheses at the shared pressure reading." :
    "Checking how the surviving instruments respond to the selected action.");
  setText("probe-action", replay.action.label ?? "—");
  setText("probe-details", number(replay.action.seconds) ?
    `${tidy(replay.action.seconds, 1)} s observation${replay.action.uses_level === false ? " · LT101 withheld" : ""}` : "");
  setText("candidate-count", `${frame.candidates ?? "—"} remain`);
  setText("pressure-value", `${tidy(frame.pressure, 2)} kPa`);
  setText("level-value", number(frame.level) ? `${tidy(frame.level, 1)} mm` : "Withheld");
  setText("valve-value", `${tidy(frame.valve, 1)}%`);
  setText("level2-value", number(frame.level2) ? `${tidy(frame.level2, 1)} mm` : "—");
  setText("outlet-value", number(frame.outlet_flow) ? `${tidy(frame.outlet_flow, 2)} L/min` : "—");
  setText("command-value", number(frame.valve_command) ? `${tidy(frame.valve_command, 1)}%` : "—");
  setText("transfer-value", number(frame.intertank_flow) ? `${tidy(frame.intertank_flow, 2)} L/min` : "—");
  setText("rig-inlet-label", `FT101 · ${recovery ? recoveryLabels[recovery] ?? recovery : "offline"}`);
  document.querySelector(".rig-pump").dataset.running = String(frame.pump_running === true);
  setText("flow-meter-value", recovery ?
    `${number(frame.measured_flow) ? tidy(frame.measured_flow, 2) + " L/min · " : ""}${recoveryLabels[recovery] ?? recovery}` : "Offline");
  setText("flow-chip", recovery ? recoveryLabels[recovery] ?? recovery : "FT101 offline");
  setText("recovery-adjustment", admitted && number(frame.recalibrated_flow) ?
    `Recalibrated flow · ${tidy(frame.recalibrated_flow, 2)} L/min` +
      (number(frame.return_offset) ? ` · Offset ${signed(frame.return_offset, 2)}` : "") : "");
  byId("flow-chip").dataset.available = String(admitted);
  byId("flow-meter-value").dataset.available = String(admitted);
  for (const [fillId, measured, nodeId] of [
    ["tank-fill", frame.level, "tank1"],
    ["tank2-fill", frame.level2, "tank2"],
  ]) {
    const fill = byId(fillId);
    const height = replay.topology?.nodes?.find(node => node.id === nodeId)?.max_level_mm ?? 600;
    fill.style.height = number(measured) ? `${Math.min(100, Math.max(0, measured / height * 100))}%` : "0%";
    fill.parentElement.dataset.available = String(number(measured));
  }
  setText("time-readout", `${tidy(frame.t, 1).padStart(4, "0")} s`);
  playhead.value = index;
  playhead.setAttribute("aria-valuetext", `${tidy(frame.t, 1)} seconds, ${stageLabels[stage] ?? stage}`);
  for (const button of jumpButtons) {
    if (button.dataset.jump === stage) button.setAttribute("aria-current", "step");
    else button.removeAttribute("aria-current");
  }
  if (decided !== earlierStage) {
    const pressureDelta = replay.summary.observed_pressure_delta;
    const levelDelta = replay.summary.observed_level_delta;
    const readings = [number(pressureDelta) ? signed(pressureDelta, 2) + " kPa pressure" : "",
      number(levelDelta) ? signed(levelDelta, 2) + " mm level" : ""].filter(Boolean);
    setText("candidate-note", decided && readings.length ? "Observed response · " + readings.join(" · ") :
      "Each row shows the response this hypothesis predicts for the selected test.");
    renderCandidates(decided);
    earlierStage = decided;
  }
  drawChart();
}

function rangeOf(values, minimum, key) {
  if (!values.length) return null;
  const first = Math.min(...values);
  const last = Math.max(...values);
  const width = Math.max(minimum, (last - first) * 1.17);
  const center = (first + last) / 2;
  if (key === "valve") {
    const low = Math.max(0, center - width / 2);
    return [low, Math.min(100, Math.max(low + minimum, center + width / 2))];
  }
  return [center - width / 2, center + width / 2];
}

function formatAxis(value, key) {
  if (key === "pressure" || key === "flow") return tidy(value, 1);
  return tidy(value, 0);
}

function drawChart() {
  if (!chart) return;
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (width < 40 || height < 60) return;
  const ratio = window.devicePixelRatio || 1;
  if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
  }
  chart.setTransform(ratio, 0, 0, ratio, 0, 0);
  chart.clearRect(0, 0, width, height);
  if (!replay) return;

  const visible = replay.frames.slice(0, index + 1);
  const left = width < 430 ? 68 : 93;
  const right = width - 16;
  const top = 9;
  const bottom = height - 24;
  const laneSize = (bottom - top) / lanes.length;
  const duration = Math.max(replay.frames.at(-1).t, 1);
  const x = time => left + (time / duration) * (right - left);
  chartGeometry = {left, right, duration};
  const currentX = x(visible.at(-1).t);
  const labelFont = '600 10px "IBM Plex Mono", Consolas, monospace';
  const tickFont = '10px "IBM Plex Mono", Consolas, monospace';

  if (currentX > left) {
    const gradient = chart.createLinearGradient(left, 0, Math.max(left + 1, currentX), 0);
    gradient.addColorStop(0, "#0d171e");
    gradient.addColorStop(1, "#142620");
    chart.fillStyle = gradient;
    chart.fillRect(left, top, currentX - left, bottom - top);
  }
  const ticks = width < 430 ? 4 : 6;
  chart.lineWidth = 1;
  chart.strokeStyle = palette.grid;
  chart.fillStyle = palette.labels;
  chart.font = tickFont;
  chart.textBaseline = "top";
  for (let i = 0; i <= ticks; i++) {
    const time = i * duration / ticks;
    const px = x(time);
    chart.beginPath();
    chart.moveTo(px, top);
    chart.lineTo(px, bottom);
    chart.stroke();
    chart.textAlign = i === 0 ? "left" : i === ticks ? "right" : "center";
    chart.fillText(`${tidy(time, 1)} s`, px, bottom + 6);
  }
  lanes.forEach(({key, name, unit, minimum}, lane) => {
    const yTop = top + lane * laneSize;
    const yBottom = yTop + laneSize;
    chart.beginPath();
    chart.strokeStyle = palette.grid;
    chart.moveTo(left, yBottom);
    chart.lineTo(right, yBottom);
    chart.stroke();
    chart.fillStyle = palette[key];
    chart.textAlign = "left";
    chart.font = labelFont;
    chart.fillText(width < 430 && key === "valve" ? "VALVE" : name, 4, yTop + 13);
    chart.fillStyle = palette.labels;
    chart.font = tickFont;
    chart.fillText(unit, 4, yTop + 29);

    const outputKey = key === "flow" ? "flow" : key;
    const keys = key === "flow" ? ["flow", "low", "high", "measured_flow"] : [outputKey];
    if (key === "flow" && showTruth.checked) keys.push("truth_flow");
    const values = visible.flatMap(frame => keys.map(k => frame[k])).filter(number);
    const bounds = rangeOf(values, minimum, key);
    if (!bounds) {
      chart.fillStyle = palette.labels;
      chart.fillText(key === "level" ? "Measurement withheld" : "No estimate yet", left + 9, yTop + laneSize / 2 - 6);
      return;
    }
    const [low, high] = bounds;
    if (high <= low) return;
    const y = value => yBottom - 6 - (value - low) / (high - low) * (laneSize - 13);
    chart.fillStyle = palette.labels;
    chart.textAlign = "right";
    chart.fillText(formatAxis(high, key), left - 6, yTop + 3);
    chart.fillText(formatAxis(low, key), left - 6, yBottom - 13);
    if (key === "flow") {
      windowBand(visible, x, y);
      plot(visible, "measured_flow", palette.returned, x, y, [2, 3]);
      if (showTruth.checked) plot(visible, "truth_flow", palette.reference, x, y, [5, 4]);
    }
    plot(visible, outputKey, palette[key], x, y);
  });

  for (const stage of ["probe", "decision", "recovery"]) {
    const marker = visible.find(frame => stageOf(frame) === stage);
    if (!marker) continue;
    chart.strokeStyle = stage === "probe" ? "#ffae7870" : "#7ce6cb70";
    chart.setLineDash([4, 4]);
    chart.beginPath();
    chart.moveTo(x(marker.t), top);
    chart.lineTo(x(marker.t), bottom);
    chart.stroke();
  }
  chart.setLineDash([]);
  chart.strokeStyle = "#c3f5e0";
  chart.beginPath();
  chart.moveTo(currentX, top);
  chart.lineTo(currentX, bottom);
  chart.stroke();
}

function plot(frames, key, color, x, y, dash = []) {
  chart.strokeStyle = color;
  chart.fillStyle = color;
  chart.lineWidth = 1.8;
  chart.lineJoin = "round";
  chart.setLineDash(dash);
  chart.beginPath();
  let connected = false;
  for (const frame of frames) {
    if (!number(frame[key])) {
      connected = false;
      continue;
    }
    const px = x(frame.t);
    const py = y(frame[key]);
    if (connected) chart.lineTo(px, py);
    else chart.moveTo(px, py);
    connected = true;
  }
  chart.stroke();
  if (number(frames.at(-1)[key])) {
    chart.beginPath();
    chart.arc(x(frames.at(-1).t), y(frames.at(-1)[key]), 2.7, 0, Math.PI * 2);
    chart.fill();
  }
  chart.setLineDash([]);
  chart.lineWidth = 1;
}

function windowBand(frames, x, y) {
  const usable = frames.filter(frame => number(frame.low) && number(frame.high));
  if (!usable.length) return;
  chart.fillStyle = "#c4a6f128";
  chart.beginPath();
  chart.moveTo(x(usable[0].t), y(usable[0].low));
  for (const frame of usable) chart.lineTo(x(frame.t), y(frame.low));
  for (const frame of [...usable].reverse()) chart.lineTo(x(frame.t), y(frame.high));
  chart.closePath();
  chart.fill();
}

function updatePlayButton() {
  play.dataset.playing = String(!paused);
  const atEnd = replay && index === replay.frames.length - 1;
  setText("play-label", paused ? (atEnd ? "Replay" : "Play") : "Pause");
}

function pause() {
  paused = true;
  playbackStart = null;
  cancelAnimationFrame(animation);
  updatePlayButton();
}

function seek(target) {
  if (!replay) return;
  pause();
  index = Math.max(0, Math.min(replay.frames.length - 1, Math.round(target)));
  renderFrame();
  updatePlayButton();
}

function playForward() {
  if (!replay) return;
  if (index === replay.frames.length - 1) {
    index = 0;
    renderFrame();
  }
  paused = false;
  playbackStart = null;
  timelineCursor = index;
  updatePlayButton();
  animation = requestAnimationFrame(advance);
}

function advance(now) {
  if (paused) return;
  playbackStart ??= now;
  const elapsed = Math.max(0, now - playbackStart - (timelineCursor === 0 ? 620 : 0));
  const targetTime = replay.frames[timelineCursor].t + elapsed / 1000;
  let next = index;
  while (next + 1 < replay.frames.length && replay.frames[next + 1].t <= targetTime) next++;
  if (next !== index) {
    index = next;
    renderFrame();
  }
  if (index === replay.frames.length - 1) pause();
  else animation = requestAnimationFrame(advance);
}

async function runExperiment(autoplay) {
  if (isLoading) return;
  isLoading = true;
  pause();
  runButton.disabled = true;
  byId("run-error").hidden = true;
  if (!replay) byId("chart-state").textContent = "Loading replay…";
  try {
    const response = await fetch("/api/run", {
      method: "POST",
      headers: {"Content-Type": "application/json"},
      body: JSON.stringify({scenario: scenario.value, policy: policy.value, allow_level: level.checked})
    });
    if (!response.ok) {
      const error = await response.json().catch(() => ({}));
      throw new Error(error.error || `The server could not start the replay (HTTP ${response.status}).`);
    }
    replay = inspect(await response.json());
    index = 0;
    earlierStage = null;
    document.body.dataset.ready = "true";
    document.body.dataset.scenario = replay.scenario;
    play.disabled = false;
    playhead.disabled = false;
    playhead.max = replay.frames.length - 1;
    byId("chart-state").hidden = true;
    setConnection("Replay ready", true);
    configurePhases();
    renderFrame();
    updatePlayButton();
    if (autoplay) playForward();
  } catch (error) {
    setConnection("Replay unavailable", false);
    byId("run-error").textContent = error.message || "Replay unavailable. Try running the experiment again.";
    byId("run-error").hidden = false;
    if (!replay) byId("chart-state").textContent = "Replay data unavailable";
  } finally {
    isLoading = false;
    runButton.disabled = false;
  }
}

form.addEventListener("submit", event => {
  event.preventDefault();
  runExperiment(true);
});
play.addEventListener("click", () => paused ? playForward() : pause());
playhead.addEventListener("input", () => seek(Number(playhead.value)));
showTruth.addEventListener("change", drawChart);
for (const button of jumpButtons) {
  button.addEventListener("click", () => {
    if (!replay) return;
    const target = replay.frames.findIndex(frame => stageOf(frame) === button.dataset.jump);
    if (target >= 0) seek(target);
  });
}
canvas.addEventListener("pointerdown", event => {
  if (!chartGeometry || !replay) return;
  const {left, right, duration} = chartGeometry;
  const offset = event.clientX - canvas.getBoundingClientRect().left;
  if (offset < left || offset > right) return;
  const time = (offset - left) / (right - left) * duration;
  const candidate = replay.frames.findIndex(frame => frame.t >= time);
  seek(candidate < 0 ? replay.frames.length - 1 : candidate);
});
new ResizeObserver(drawChart).observe(canvas);
const settings = new URLSearchParams(location.search);
if ([...scenario.options].some(option => option.value === settings.get("scenario"))) scenario.value = settings.get("scenario");
if ([...policy.options].some(option => option.value === settings.get("policy"))) policy.value = settings.get("policy");
if (settings.get("level") === "0") level.checked = false;
runExperiment(false);
