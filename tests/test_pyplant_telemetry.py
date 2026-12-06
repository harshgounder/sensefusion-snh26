import unittest

from sensefusion import ANCHOR_STATE, BASE, COMMAND, DT, DURATION, run
from pyplant.core.hybrid_tank import (
    Inputs, M3S_TO_LPM, flows, measure, step,
)
from pyplant.tags import TAGS


class PyPlantTelemetryTest(unittest.TestCase):
    def test_physical_telemetry_matches_both_tanks_at_each_sample(self):
        replay = run("bias")
        state = ANCHOR_STATE.copy()
        held_input = Inputs(COMMAND + replay["action"]["delta"] / 100, True)

        for index, frame in enumerate(replay["frames"]):
            with self.subTest(frame=index):
                inputs = Inputs(COMMAND, True) if index == 0 else held_input
                observed = measure(state, inputs, BASE)
                hydraulic = flows(state, inputs, BASE)
                self.assertAlmostEqual(frame["t"], index * DT)
                self.assertAlmostEqual(frame["level2"], observed["LT102"])
                self.assertAlmostEqual(frame["outlet_flow"], observed["FT102"])
                self.assertAlmostEqual(frame["intertank_flow"], hydraulic.q_12 * M3S_TO_LPM)
                self.assertAlmostEqual(frame["valve_command"], inputs.valve_cmd * 100)
                self.assertAlmostEqual(frame["valve"], observed["ZT101"])
                self.assertEqual(frame["pump_running"], observed["PMP101_RUN"])
                state = step(state, held_input, BASE, DT)

        self.assertGreater(replay["frames"][-1]["level2"], replay["frames"][0]["level2"])

    def test_topology_maps_instruments_and_distinguishes_model_only_flow(self):
        topology = run("ambiguous", allow_level=False)["topology"]
        self.assertAlmostEqual(topology["sample_period_s"], DT)
        nodes = {node["id"]: node for node in topology["nodes"]}
        self.assertEqual(nodes["tank1"]["max_level_mm"], BASE.height_max * 1000)
        self.assertEqual(nodes["tank2"]["area_m2"], BASE.area_tank2)
        edges = {edge["id"]: edge for edge in topology["edges"]}
        self.assertEqual((edges["interconnect"]["from"], edges["interconnect"]["to"]), ("tank1", "tank2"))
        self.assertEqual(edges["interconnect"]["telemetry_key"], "intertank_flow")
        self.assertEqual(edges["interconnect"]["source"], "model")
        for tag, key in {"LT101": "level", "LT102": "level2", "FT101": "measured_flow",
                         "FT102": "outlet_flow", "ZT101": "valve", "FCV101_OP": "valve_command",
                         "PMP101_RUN": "pump_running"}.items():
            with self.subTest(tag=tag):
                record = topology["instruments"][tag]
                self.assertEqual(record["telemetry_key"], key)
                self.assertEqual(record["unit"], TAGS[tag].unit)

    def test_unavailable_inlet_and_optional_level_stay_separate_from_model(self):
        replay = run("ambiguous", allow_level=False)
        for frame in replay["frames"]:
            self.assertIsNone(frame["level"])
            self.assertGreater(frame["level2"], 0)
            if frame["t"] <= DURATION:
                self.assertIsNone(frame["measured_flow"])
        self.assertIsNone(replay["summary"]["flow"])

    def test_slow_valve_separates_command_from_actual_feedback(self):
        replay = run("actuator-lag")
        end_of_probe = next(frame for frame in replay["frames"] if frame["stage"] == "decision")
        self.assertGreater(end_of_probe["valve_command"] - end_of_probe["valve"], 5)
        self.assertEqual(replay["summary"]["status"], "mismatch")
