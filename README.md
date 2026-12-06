# SenseFusion

**An active virtual instrument for missing hydraulic flow.**

SenseFusion uses a two-tank simulator to investigate an inlet flowmeter outage. Two incidents can begin with the same reported pressure and different true flow. The engine evaluates plausible instrument and plant faults, selects a bounded simulated valve change, then uses the measured response to determine whether it can estimate the missing flow.

## Run locally

Requires Python 3.11+ and a modern browser.

```bash
python -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
python server.py
```

Open [localhost:8769](http://127.0.0.1:8769). No accounts, API keys, model downloads or external services are required.

1. **The incident** compares the pressure-bias and pump-wear simulations. Both begin with the same PT101 pressure.
2. **Experiment → Plant** shows the pump, controlled valve, two tanks and outlet in an orbitable Three.js scene. Contrast commanded valve position with measured ZT101 feedback. LT102 and FT102 come from PyPlant instrument measurements. Transfer flow is simulator-only. The exact readings stay visible during replay. Browsers without WebGL2 show the live schematic.
3. **Signals** shows the causal traces. **Decision** shows the estimate or abstention. The detailed candidate table opens on demand. Run **Ambiguous fault** without independent level, then enable it and run again.
4. Select **Recovery** to inspect the returning FT101 signal. Three consecutive readings must agree with the independent model envelope before admission. The accepted residuals provide a small calibration correction.

The **Why it matters** section runs a matched comparison of passive observation, a fixed valve move, and the adaptive probe. Each option links to a replay with the same fault and the same available signals. The pump-wear case demonstrates an estimate with a smaller commanded move. The pressure-only case demonstrates when every policy withholds.

## How it works

- **Observed** — pump-discharge pressure PT101, tank level LT101 when enabled, and physical valve position ZT101. Direct inlet flow FT101 is absent until the return stage.
- **Forward bank** — PyPlant’s simulation runner, RK4 two-tank dynamics and fault models test plausible pump head losses, pressure offsets and pressure gain errors. A constant offset cancels in the pressure response. A gain error does not.
- **Select evidence** — score seven bounded valve changes by how many materially different flow hypotheses remain indistinguishable. Prefer less movement on ties. Hold and fixed-opening policies are controls.
- **Infer or withhold** — keep hypotheses compatible with observed pressure, achieved valve position and, when available, level response. Publish a virtual flow only if their envelope is narrow enough. Candidate flow span and fixed engineering allowances explain the displayed interval. It is not a confidence interval or a safety guarantee.
- **Re-admit** — the returning meter is first quarantined. An injected biased return must fail the independent agreement check. Simulated reference truth is available strictly for evaluation and is not consumed by the estimator.

## Verify

```bash
python -m unittest discover -s tests -v
curl -s http://127.0.0.1:8769/api/run \
  -H 'Content-Type: application/json' \
  -d '{"scenario":"ambiguous","allow_level":false,"policy":"adaptive"}'
```

The app is a simulator-only prototype. It never issues commands to equipment. The three provided incidents are controlled examples with a finite model bank. Underspecified faults, sensor gain/load combinations and model mismatch can leave flow unresolved. The result envelope has not been field-calibrated.

See [upstream attribution and AI disclosure](THIRD_PARTY.md).
