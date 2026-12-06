import unittest
from sensefusion import run


class EngineTest(unittest.TestCase):
    def test_no_pressure_probe_does_not_make_up_flow(self):
        output = run('ambiguous', allow_level=False, policy='none')
        self.assertIsNone(output['summary']['flow'])
        self.assertTrue(all(f['flow'] is None for f in output['frames']))

    def test_simulated_probe_uses_independent_level(self):
        output = run('wear', allow_level=True)
        self.assertEqual(output['frames'][0]['stage'], 'baseline')
        self.assertIsNone(output['frames'][0]['flow'])
        self.assertTrue(output['action']['uses_level'])
        self.assertIn(output['summary']['status'], {'inferred', 'ambiguous'})
        self.assertGreater(len(output['frames']), 8)

    def test_hidden_truth_is_not_an_estimator_input(self):
        bias = run('bias', allow_level=False, policy='none')
        wear = run('wear', allow_level=False, policy='none')
        self.assertAlmostEqual(bias['frames'][0]['pressure'], wear['frames'][0]['pressure'])
        self.assertEqual(bias['frames'][0]['candidates'], wear['frames'][0]['candidates'])
        self.assertNotEqual(bias['frames'][0]['truth_flow'], wear['frames'][0]['truth_flow'])

    def test_level_resolves_ambiguous_pressure_and_return_is_probationary(self):
        pressure_only = run('ambiguous', allow_level=False)
        fused = run('ambiguous', allow_level=True)
        self.assertEqual(pressure_only['summary']['status'], 'ambiguous')
        self.assertEqual(fused['summary']['status'], 'inferred')
        before = fused['summary']
        self.assertLess(before['low'], before['flow'])
        self.assertGreater(before['high'], before['flow'])
        states = [f['recovery'] for f in fused['frames'] if f['recovery'] is not None]
        self.assertEqual(states[:4], ['quarantined', 'probation', 'probation', 'admitted'])

    def test_valve_feedback_rejects_incomplete_simulated_action(self):
        output = run('actuator-lag')
        self.assertEqual(output['summary']['status'], 'mismatch')
        self.assertIsNone(output['summary']['flow'])
        self.assertIn('valve movement', output['summary']['message'])

    def test_recalibration_uses_only_admitted_readings(self):
        frames = run('wear')['frames']
        admitted = [f for f in frames if f['recovery'] == 'admitted']
        self.assertTrue(admitted)
        for frame in frames:
            if frame['recovery'] != 'admitted':
                self.assertIsNone(frame['recalibrated_flow'])
        self.assertAlmostEqual(admitted[0]['return_offset'], .08)
        self.assertAlmostEqual(admitted[0]['recalibrated_flow'], admitted[0]['truth_flow'])
