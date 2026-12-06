(() => {
  const region = document.getElementById("policy-grid");
  const selector = document.getElementById("policy-case");
  const evidence = document.getElementById("policy-evidence");
  const cards = [...region.querySelectorAll("[data-study-policy]")];
  const cache = new Map();
  let displayedCase;

  function compare(scenario, allowLevel) {
    if (!cache.has(scenario)) {
      const pending = Promise.all(cards.map(async ({dataset}) => {
        const response = await fetch("/api/run", {
          method: "POST",
          headers: {"Content-Type": "application/json"},
          body: JSON.stringify({scenario, allow_level: allowLevel, policy: dataset.studyPolicy}),
        });
        if (!response.ok) throw new Error("Policy replay unavailable.");
        return response.json();
      })).catch(error => {
        cache.delete(scenario);
        throw error;
      });
      cache.set(scenario, pending);
    }
    return cache.get(scenario);
  }

  async function render() {
    const scenario = selector.value;
    const allowLevel = scenario === "wear";
    const request = Symbol(scenario);
    displayedCase = request;
    region.setAttribute("aria-busy", "true");
    evidence.textContent = "Calculating the matched comparison…";
    for (const card of cards) {
      card.querySelector(".policy-verdict").textContent = "—";
      card.querySelector(".policy-detail").textContent = "";
      delete card.dataset.outcome;
      const params = new URLSearchParams({scenario, policy: card.dataset.studyPolicy, level: allowLevel ? "1" : "0"});
      card.querySelector("a").href = `?${params}#workbench`;
    }

    try {
      const runs = await compare(scenario, allowLevel);
      if (displayedCase !== request) return;
      for (const [index, {action, summary}] of runs.entries()) {
        const card = cards[index];
        const count = summary.candidates;
        card.dataset.outcome = summary.status;
        card.querySelector(".policy-verdict").textContent = Number.isFinite(summary.flow)
          ? `${summary.flow.toFixed(2)} L/min` : "Estimate withheld";
        card.querySelector(".policy-detail").textContent =
          `${action.label} · ${count} ${count === 1 ? "hypothesis remains" : "hypotheses remain"}`;
      }

      const [passive, fixed, adaptive] = runs;
      const reduction = Math.abs(fixed.action.delta) - Math.abs(adaptive.action.delta);
      const sameEstimate = Number.isFinite(adaptive.summary.flow) &&
        adaptive.summary.flow.toFixed(2) === fixed.summary.flow?.toFixed(2);
      if (passive.summary.status === "ambiguous" && sameEstimate && reduction > 0) {
        evidence.textContent = `Observation leaves the flow unresolved. Both probes recover ${adaptive.summary.flow.toFixed(2)} L/min. The adaptive probe reaches that estimate with a ${reduction}-percentage-point smaller valve command.`;
      } else if (runs.every(run => run.summary.flow === null)) {
        evidence.textContent = "All three policies withhold the estimate. Moving the valve rules out some explanations, but the remaining ones still disagree on flow.";
      } else {
        evidence.textContent = "Compare the available evidence, the commanded valve move, and the resulting estimate for each policy.";
      }
    } catch {
      if (displayedCase !== request) return;
      evidence.textContent = "The comparison could not load. Select a test case again or open a replay.";
    } finally {
      if (displayedCase === request) region.setAttribute("aria-busy", "false");
    }
  }

  const nearStudy = new IntersectionObserver(entries => {
    if (!entries.some(entry => entry.isIntersecting)) return;
    nearStudy.disconnect();
    if (!displayedCase) render();
  }, {rootMargin: "420px"});
  nearStudy.observe(region);
  selector.addEventListener("change", render);
})();
