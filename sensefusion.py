"""Simulator-only active diagnosis using PyPlant's hydraulic dynamics."""
from dataclasses import dataclass, replace
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent / "vendor"))
from pyplant.core.hybrid_tank import Inputs, Params, initial_state, measure, step
from pyplant.faults.model import SensorBias

ACTIONS = (0, -.05, .05, -.10, .10, -.15, .15)
DT = .2
DURATION = 4.0
COMMAND = .60
ANCHOR_STATE = initial_state(.24, .12, COMMAND)
PRESSURE_TOLERANCE = .10
LEVEL_TOLERANCE = .85
VALVE_TOLERANCE = 1.0  # percentage points
FLOW_TOLERANCE = .48
FLOW_MODEL_VARIATION = .12  # L/min engineering allowance, not calibrated
BASE = Params()


@dataclass(frozen=True)
class Hypothesis:
    label: str
    plant: Params
    pressure_gain: float = 1.0


HYPOTHESES = (
    Hypothesis("Constant pressure offset", BASE),
    *(Hypothesis(f"Pressure gain {gain:.2f} + offset", BASE, gain)
      for gain in (.45, .55, .65, .75, .85, .95)),
    *(Hypothesis(f"Pump head loss {wear:.0%}", replace(BASE, pump_gain=1 - wear))
      for wear in (.12, .15, .18, .21, .24, .27, .30, .33, .36)),
)
SCENARIO_LABELS = {
    "bias": "Instrument offset",
    "wear": "Worn pump",
    "ambiguous": "Gain + offset",
    "actuator-lag": "Actuator fails to follow command",
}


def trajectory(delta, plant, extra_seconds=0):
    inputs = Inputs(COMMAND + delta, True)
    state = ANCHOR_STATE.copy()
    readings = [measure(state, inputs, plant)]
    for _ in range(round((DURATION + extra_seconds) / DT)):
        state = step(state, inputs, plant, DT)
        readings.append(measure(state, inputs, plant))
    return readings


def signature(path, hypothesis):
    first, last = path[0], path[round(DURATION / DT)]
    return (
        hypothesis.pressure_gain * (last["PT101"] - first["PT101"]),
        last["LT101"] - first["LT101"],
        first["FT101"],
        last["ZT101"],
    )


def choose_action(predictions, use_level):
    def objective(entry):
        delta, predictions_for_delta = entry
        separations = []
        for i, (pressure, level, flow, _) in enumerate(predictions_for_delta):
            for p2, l2, f2, _ in predictions_for_delta[i + 1:]:
                if abs(flow - f2) <= FLOW_TOLERANCE:
                    continue
                p_gap = abs(pressure - p2) / (2 * PRESSURE_TOLERANCE)
                l_gap = abs(level - l2) / (2 * LEVEL_TOLERANCE) if use_level else 0
                separations.append(max(p_gap, l_gap))
        unresolved = sum(gap <= 1 for gap in separations)
        return unresolved, abs(delta), -min(separations, default=0)
    return min(predictions.items(), key=objective)[0]


def run(scenario, allow_level=True, policy="adaptive"):
    if scenario not in SCENARIO_LABELS or policy not in {"none", "fixed", "adaptive"}:
        raise ValueError("Unknown incident or probe policy.")
    if not isinstance(allow_level, bool):
        raise ValueError("allow_level must be boolean.")
    wear = Hypothesis("Plant wear", replace(BASE, pump_gain=.76))
    actual = {"bias": HYPOTHESES[0], "wear": wear,
              "ambiguous": Hypothesis("Gain and offset", BASE, .55),
              "actuator-lag": Hypothesis("Actuator lag", replace(BASE, tau_valve=30))}[scenario]
    # Same displayed pressure at the anchor, different true flow for worn pump.
    anchor_pressure = measure(ANCHOR_STATE, Inputs(COMMAND, True), wear.plant)["PT101"]
    predictions = {
        delta: [signature(trajectory(delta, h.plant), h) for h in HYPOTHESES]
        for delta in ACTIONS
    }
    delta = {"none": lambda: 0, "fixed": lambda: .15,
             "adaptive": lambda: choose_action(predictions, allow_level)}[policy]()
    duration_steps = round(DURATION / DT)
    actual_path = trajectory(delta, actual.plant, 1.0)
    effects = predictions[delta]
    first = actual_path[0]
    offset = anchor_pressure - actual.pressure_gain * first["PT101"]
    sensor_fault = SensorBias(id="incident-pressure", tag="PT101", bias=offset)
    observed_pressures = [
        sensor_fault.corrupt(actual.pressure_gain * point["PT101"], 1, i * DT, None)
        for i, point in enumerate(actual_path)
    ]
    endpoint = actual_path[duration_steps]
    dp = observed_pressures[duration_steps] - observed_pressures[0]
    dl = endpoint["LT101"] - first["LT101"]
    if policy == "none" and not allow_level:
        survivors = list(range(len(HYPOTHESES)))
    else:
        survivors = [i for i, (p, l, _, valve) in enumerate(effects)
                     if abs(p - dp) <= PRESSURE_TOLERANCE
                     and (not allow_level or abs(l - dl) <= LEVEL_TOLERANCE)
                     and abs(valve - endpoint["ZT101"]) <= VALVE_TOLERANCE]
    span = sorted(effects[i][2] for i in survivors)
    low, high = (span[0] - FLOW_MODEL_VARIATION, span[-1] + FLOW_MODEL_VARIATION) if span else (None, None)
    publish = bool(span) and high - low <= FLOW_TOLERANCE
    flow = (low + high) / 2 if publish else None
    status = "inferred" if publish else "ambiguous" if span else "mismatch"
    message = {
        "inferred": "Compatible hypotheses agree on pre-probe inlet flow.",
        "ambiguous": "Compatible explanations disagree on flow. Estimate withheld.",
        "mismatch": ("Observed valve movement did not match the modeled action."
                     if abs(effects[0][3] - endpoint["ZT101"]) > VALVE_TOLERANCE
                     else "No modeled explanation fits the observed response."),
    }[status]
    model_paths = {i: trajectory(delta, HYPOTHESES[i].plant, 1.0) for i in survivors}
    frames = []
    agreed_residuals = []
    recovered = False
    for i, point in enumerate(actual_path):
        tested = i >= duration_steps
        returning = i > duration_steps
        measured_flow = point["FT101"] + (2.5 if i == duration_steps + 1 else .08) if returning else None
        expected = [path[i]["FT101"] for path in model_paths.values()] if tested else []
        current_low = min(expected) - FLOW_MODEL_VARIATION if expected else None
        current_high = max(expected) + FLOW_MODEL_VARIATION if expected else None
        prediction_usable = publish and expected and current_high - current_low <= FLOW_TOLERANCE
        if returning and expected:
            agreement = prediction_usable and current_low - .08 <= measured_flow <= current_high + .08
            if agreement:
                agreed_residuals.append(measured_flow - (current_low + current_high) / 2)
            else:
                agreed_residuals.clear()
            recovered = len(agreed_residuals) >= 3
        return_offset = sum(agreed_residuals[-3:]) / 3 if recovered else None
        frames.append({
            "t": round(i * DT, 3),
            "pressure": observed_pressures[i],
            "level": point["LT101"] if allow_level else None,
            "valve": point["ZT101"],
            "truth_flow": point["FT101"],
            "measured_flow": measured_flow,
            "return_offset": return_offset,
            "recalibrated_flow": measured_flow - return_offset if recovered else None,
            "recovery": ("admitted" if recovered else "probation" if agreed_residuals
                         else "quarantined") if returning else None,
            "stage": "decision" if tested else "baseline" if i == 0 else "probe",
            "status": status if tested else "pending",
            "flow": (current_low + current_high) / 2 if prediction_usable else None,
            "low": current_low,
            "high": current_high,
            "candidates": len(survivors) if tested else len(HYPOTHESES),
        })
    return {
        "scenario": scenario, "label": SCENARIO_LABELS[scenario],
        "action": {"label": "Hold valve" if not delta else
                  f"{'Open' if delta > 0 else 'Close'} valve {abs(delta)*100:.0f} pp",
                  "delta": delta * 100, "seconds": DURATION, "uses_level": allow_level},
        "frames": frames,
        "summary": {"status": status, "flow": flow, "low": low, "high": high,
                    "candidates": len(survivors), "message": message, "recovered": recovered,
                    "truth_flow": first["FT101"], "observed_pressure_delta": dp,
                    "observed_level_delta": dl if allow_level else None},
        "candidates": [
            {"label": h.label, "pressure": p, "level": l, "flow": f, "compatible": i in survivors}
            for i, (h, (p, l, f, _)) in enumerate(zip(HYPOTHESES, effects))
        ],
    }
