(() => {
  const mode = document.documentElement.dataset.replaySource;
  const base = new URL(".", document.currentScript.src);

  window.loadReplay = async function loadReplay(options) {
    const {scenario, policy, allow_level: allowLevel} = options;
    const response = mode === "static"
      ? await fetch(new URL(`replays/${scenario}/${policy}-${Number(allowLevel)}.json`, base))
      : await fetch(new URL("api/run", base), {
        method: "POST",
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify(options),
      });

    if (response.ok) return response.json();
    const error = await response.json().catch(() => ({}));
    throw new Error(error.error || `Replay unavailable (HTTP ${response.status}).`);
  };
})();
