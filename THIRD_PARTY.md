# Third-party code

SenseFusion vendors four unmodified files from [PyPlant](https://github.com/mhmodir/pyplant/tree/7e2a02f81390d4f60995bf0ff8f5f7a56f707c3f) by Mohammadhossein Modirrousta at commit `7e2a02f81390d4f60995bf0ff8f5f7a56f707c3f`. The vendored files are `pyplant/core/hybrid_tank.py`, `pyplant/faults/model.py`, `pyplant/runners/base.py` and `pyplant/tags.py`. The original [MIT license](vendor/pyplant/LICENSE) applies to these files.

The pump image is a generated illustration of a centrifugal pump. The live two-tank diagram uses geometry and readings from the simulation.

The hypothesis bank, simulated action selector, flow publication and recovery logic, API and workbench are SenseFusion additions. AI tools helped research, implement, and verify the entry.

The orbitable plant renderer uses the unmodified browser modules from [Three.js 0.180.0](https://www.npmjs.com/package/three/v/0.180.0) under the [MIT license](web/vendor/three/LICENSE). The rig geometry and animation logic were authored for SenseFusion. The opening image is a render of the same model.
