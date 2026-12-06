"""Build the public replay site from the same solver used by the local API."""

import argparse
from itertools import product
import json
from pathlib import Path
from shutil import copytree, copyfile
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from sensefusion import SCENARIO_LABELS, run


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("destination", type=Path)
    args = parser.parse_args()
    destination = args.destination.resolve()
    if destination == ROOT or destination.is_relative_to(ROOT / "web"):
        parser.error("use a separate output directory")

    copytree(ROOT / "web", destination, dirs_exist_ok=True)
    index = destination / "index.html"
    html = index.read_text(encoding="utf-8")
    index.write_text(
        html.replace('<html lang="en">', '<html lang="en" data-replay-source="static">')
        .replace("The simulated rig has no connection to physical equipment.",
                 "This public demo replays results computed by PyPlant for all supported experiment settings."),
        encoding="utf-8",
    )
    (destination / ".nojekyll").touch()
    (destination / "licenses").mkdir(exist_ok=True)
    copyfile(ROOT / "vendor" / "pyplant" / "LICENSE", destination / "licenses" / "PyPlant-MIT.txt")
    for scenario, policy, allow_level in product(SCENARIO_LABELS, ("none", "fixed", "adaptive"), (False, True)):
        target = destination / "replays" / scenario / f"{policy}-{int(allow_level)}.json"
        target.parent.mkdir(parents=True, exist_ok=True)
        replay = run(scenario, allow_level=allow_level, policy=policy)
        target.write_text(json.dumps(replay, separators=(",", ":"), allow_nan=False), encoding="utf-8")


if __name__ == "__main__":
    main()
