(() => {
  const tabs = [...document.querySelectorAll("[data-view]")];
  const moveToView = (tab, focus = false) => {
    for (const item of tabs) {
      const active = item === tab;
      item.setAttribute("aria-selected", String(active));
      item.tabIndex = active ? 0 : -1;
      document.getElementById(item.getAttribute("aria-controls")).hidden = !active;
    }
    if (focus) tab.focus();
  };

  tabs.forEach((tab, index) => {
    tab.addEventListener("click", () => moveToView(tab));
    tab.addEventListener("keydown", event => {
      const targets = {
        ArrowLeft: (index + tabs.length - 1) % tabs.length,
        ArrowRight: (index + 1) % tabs.length,
        Home: 0,
        End: tabs.length - 1,
      };
      const next = targets[event.key];
      if (next === undefined) return;
      event.preventDefault();
      moveToView(tabs[next], true);
    });
  });

  const story = document.querySelector(".story");
  let pending = false;
  function updateRoute() {
    const bounds = story.getBoundingClientRect();
    const reached = Math.max(0, Math.min(1, (innerHeight * .57 - bounds.top) / bounds.height));
    story.style.setProperty("--route-progress", reached.toFixed(4));
    pending = false;
  }
  const scheduleRoute = () => {
    if (pending) return;
    pending = true;
    requestAnimationFrame(updateRoute);
  };
  window.addEventListener("scroll", scheduleRoute, {passive: true});
  new ResizeObserver(scheduleRoute).observe(story);
  scheduleRoute();

  const trace = document.getElementById("paired-trace");
  const display = trace.getContext("2d");
  const controls = [...document.querySelectorAll("[data-world]")];
  const result = document.getElementById("world-result");
  let choice = "bias";
  let pair = null;

  function draw() {
    if (!pair || !display) return;
    const width = trace.clientWidth;
    const height = trace.clientHeight;
    if (width < 80 || height < 50) return;
    const ratio = Math.min(2, devicePixelRatio || 1);
    trace.width = Math.round(width * ratio);
    trace.height = Math.round(height * ratio);
    display.setTransform(ratio, 0, 0, ratio, 0, 0);
    const axis = {left: 38, top: 17, right: width - 15, bottom: height - 28};
    const duration = pair.bias.action.seconds;
    const points = Object.fromEntries(Object.entries(pair).map(([key, run]) =>
      [key, run.frames.filter(point => point.t <= duration)]));
    const all = Object.values(points).flat().map(point => point.pressure);
    const high = Math.ceil(Math.max(...all));
    const low = Math.floor(Math.min(...all));
    const x = t => axis.left + t / duration * (axis.right - axis.left);
    const y = p => axis.bottom - (p - low) / (high - low) * (axis.bottom - axis.top);
    display.font = "11px ui-monospace, monospace";
    display.fillStyle = "#536259";
    display.strokeStyle = "#c6cec0";
    display.lineWidth = 1;
    for (const p of [low, (low + high) / 2, high]) {
      display.beginPath();
      display.moveTo(axis.left, y(p));
      display.lineTo(axis.right, y(p));
      display.stroke();
      display.fillText(p.toFixed(1), 2, y(p) + 4);
    }
    display.fillText("kPa", 2, axis.top - 6);
    display.fillText("0 s", axis.left, height - 9);
    display.textAlign = "right";
    display.fillText(duration + " s", axis.right, height - 9);
    display.textAlign = "left";
    for (const key of [choice === "bias" ? "wear" : "bias", choice]) {
      display.strokeStyle = key === choice ? "#0d644f" : "#918578";
      display.lineWidth = key === choice ? 2.5 : 1.4;
      display.setLineDash(key === choice ? [] : [4, 4]);
      display.beginPath();
      points[key].forEach((point, i) => {
        if (i === 0) display.moveTo(x(point.t), y(point.pressure));
        else display.lineTo(x(point.t), y(point.pressure));
      });
      display.stroke();
    }
    display.setLineDash([]);
    display.fillStyle = "#0d644f";
    display.beginPath();
    display.arc(x(0), y(points.bias[0].pressure), 4, 0, Math.PI * 2);
    display.fill();
    const estimate = pair[choice].summary.flow;
    result.textContent = Number.isFinite(estimate) ? estimate.toFixed(2) + " L/min inferred" : "Estimate withheld";
  }

  controls.forEach(control => control.addEventListener("click", () => {
    choice = control.dataset.world;
    controls.forEach(button => button.setAttribute("aria-pressed", String(button === control)));
    draw();
  }));
  new ResizeObserver(draw).observe(trace);
  Promise.all(["bias", "wear"].map(async scenario => {
    const response = await fetch("/api/run", {
      method: "POST", headers: {"Content-Type": "application/json"},
      body: JSON.stringify({scenario, allow_level: true, policy: "adaptive"}),
    });
    if (!response.ok) throw new Error("Paired simulation unavailable.");
    return response.json();
  })).then(([bias, wear]) => {
    pair = {bias, wear};
    document.getElementById("shared-pressure").textContent = bias.frames[0].pressure.toFixed(2);
    draw();
  }).catch(() => {
    result.textContent = "Paired simulation unavailable. Try the experiment below.";
  });
})();
