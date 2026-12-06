#!/usr/bin/env python3
"""Record actual SenseFusion browser interactions as a captioned local MP4.

Start the app separately or pass the published Pages URL. The recorder uses
Playwright for Python, Chromium, ffmpeg (libass and libx264), and ffprobe. It
adds narration when an offline eSpeak installation is available.
"""
import argparse
import ctypes
import ctypes.util
import json
import shutil
import subprocess
import tempfile
import time
import wave
from dataclasses import dataclass
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright

VIEWPORT = {"width": 1600, "height": 900}
OUTPUT_HEIGHT = 1000
READY = 'body[data-ready="true"]'
PAGES_HOST = "harshgounder.github.io"
PAGES_ROOT = "/sensefusion-live/"


def is_replay_response(response):
    path = urlsplit(response.url).path
    method = response.request.method
    return (method == "POST" and path == "/api/run") or (
        method == "GET" and path.startswith(f"{PAGES_ROOT}replays/") and path.endswith(".json")
    )

CURSOR = """
(() => {
  const attach = () => {
    const pointer = document.createElement('div');
    pointer.setAttribute('aria-hidden', 'true');
    pointer.style.cssText = [
      'position:fixed', 'top:0', 'left:0', 'width:28px', 'height:28px',
      'border:2px solid white', 'background:#21d9c955', 'border-radius:50%',
      'box-shadow:0 0 0 2px #101e27,0 0 15px #101e27',
      'z-index:2147483647', 'pointer-events:none', 'display:none',
      'transition:background 80ms'
    ].join(';');
    document.body.appendChild(pointer);
    const locate = event => {
      pointer.style.transform = 'translate('+ (event.clientX-14) +'px,'+ (event.clientY-14) +'px)';
      pointer.style.display = 'block';
    };
    document.addEventListener('pointermove', locate, true);
    document.addEventListener('pointerdown', event => {
      locate(event);
      pointer.style.background = '#ffbe5bbb';
    }, true);
    document.addEventListener('pointerup', () => {
      pointer.style.background = '#21d9c955';
    }, true);
  };
  document.addEventListener('DOMContentLoaded', attach, { once: true });
})();
"""


@dataclass
class Cue:
    start: float
    end: float
    caption: str
    voice: Path | None


def run(*args: str, capture=False):
    return subprocess.run(args, check=True, text=True, capture_output=capture)


def speech_generator():
    executable = shutil.which("espeak-ng") or shutil.which("espeak")
    if executable:
        def speak(text, output):
            run(executable, "-v", "en-us", "-s", "161", "-w", str(output), text)
        return speak

    # Some Linux systems provide eSpeak via Steam's Proton compatibility runtime.
    proton = Path("/usr/share/steam/compatibilitytools.d")
    candidates = [(ctypes.util.find_library("espeak-ng"), None)]
    for library in proton.glob("*/files/lib/x86_64-linux-gnu/libespeak-ng.so.*"):
        root = library.parents[2]
        data = root / "share"
        if (data / "espeak-ng-data").is_dir():
            candidates.append((str(library), bytes(data)))

    for path, data in candidates:
        if not path:
            continue
        try:
            lib = ctypes.CDLL(path)
        except OSError:
            continue
        lib.espeak_Initialize.argtypes = [ctypes.c_int, ctypes.c_int, ctypes.c_char_p, ctypes.c_int]
        rate = lib.espeak_Initialize(2, 0, data, 0x8000)
        if rate <= 0 or lib.espeak_SetVoiceByName(b"en-us") != 0:
            continue
        break
    else:
        return None

    lib.espeak_SetParameter(1, 161, 0)
    blocks = []
    callback = ctypes.CFUNCTYPE(
        ctypes.c_int, ctypes.POINTER(ctypes.c_short), ctypes.c_int, ctypes.c_void_p
    )

    @callback
    def receive(audio, size, _events):
        if audio and size:
            blocks.append(ctypes.string_at(audio, size * 2))
        return 0

    lib.espeak_SetSynthCallback.argtypes = [callback]
    lib.espeak_Synth.argtypes = [
        ctypes.c_char_p, ctypes.c_size_t, ctypes.c_uint, ctypes.c_int, ctypes.c_uint,
        ctypes.c_uint, ctypes.c_void_p, ctypes.c_void_p
    ]

    def speak(text, output):
        lib.espeak_SetSynthCallback(receive)
        blocks.clear()
        sentence = text.encode() + b"\0"
        if lib.espeak_Synth(sentence, len(sentence), 0, 1, 0, 1, None, None) != 0:
            raise RuntimeError("Unable to synthesize narration")
        if lib.espeak_Synchronize() != 0 or not blocks:
            raise RuntimeError("The speech synthesizer produced no narration")
        with wave.open(str(output), "wb") as audio:
            audio.setparams((1, 2, rate, 0, "NONE", "not compressed"))
            audio.writeframes(b"".join(blocks))
    return speak


class BrowserTour:
    def __init__(self, page, work, speak, started):
        self.page = page
        self.work = work
        self.speak = speak
        self.started = started
        self.cues = []

    def record(self, caption, narration, seconds, actions=None):
        voice = None
        if self.speak and narration:
            voice = self.work / f"cue-{len(self.cues):02d}.wav"
            self.speak(narration, voice)
            with wave.open(str(voice)) as audio:
                seconds = max(seconds, audio.getnframes() / audio.getframerate() + .6)
        started = time.monotonic()
        opened = started - self.started
        if actions:
            actions()
        remaining = seconds - (time.monotonic() - started)
        if remaining > 0:
            self.page.wait_for_timeout(remaining * 1000)
        self.cues.append(Cue(opened, time.monotonic() - self.started, caption, voice))

    def aim(self, selector):
        control = self.page.locator(selector)
        control.scroll_into_view_if_needed()
        box = control.bounding_box()
        if box is None:
            raise RuntimeError(f"Demo control is not visible: {selector}")
        self.page.mouse.move(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2, steps=15)
        self.page.wait_for_timeout(160)
        return control

    def click(self, selector):
        control = self.aim(selector)
        control.click()
        self.page.wait_for_timeout(220)

    def select(self, selector, value):
        control = self.aim(selector)
        control.select_option(value)
        self.page.wait_for_timeout(270)

    def set_level(self, checked):
        control = self.page.locator("#allow-level")
        if control.is_checked() != checked:
            self.click("label:has(#allow-level)")
        if control.is_checked() != checked:
            raise RuntimeError("The independent level setting did not change")

    def settings(self, scenario, *, level=True, policy="adaptive"):
        self.select("#scenario", scenario)
        self.select("#policy", policy)
        self.set_level(level)

    def view(self, name):
        self.click(f"#{name}-tab")
        self.page.locator(f"#{name}-view").wait_for(state="visible")

    def run_decision(self, show_baseline=False, show_plant=False):
        with self.page.expect_response(is_replay_response, timeout=15000) as completed:
            self.click("#run-button")
        if not completed.value.ok:
            raise RuntimeError(f"The replay API responded with HTTP {completed.value.status}")
        self.page.wait_for_selector(READY, timeout=15000)
        self.page.wait_for_function("!document.querySelector('#run-button').disabled")
        baseline = None
        if show_baseline:
            self.click("#jump-baseline")
            baseline = self.page.locator("#pressure-value").inner_text().strip()
            self.page.wait_for_timeout(1700)
            self.click("#play-button")
        if show_plant:
            valve = self.page.locator("#valve-value").inner_text().strip()
            self.page.wait_for_function(
                "(valve) => document.querySelector('#valve-value').textContent.trim() !== valve",
                arg=valve,
            )
            self.page.wait_for_timeout(3700)
            print(json.dumps({"valve_before": valve,
                              "valve_after": self.page.locator("#valve-value").inner_text().strip(),
                              "tank2": self.page.locator("#level2-value").inner_text().strip()}),
                  flush=True)
        else:
            self.page.wait_for_timeout(2300)
        self.click("#jump-decision")
        self.view("decision")
        return self.read_decision() | {"baseline_pressure": baseline}

    def read_decision(self):
        body = self.page.locator("body")
        stage = body.get_attribute("data-stage")
        status = body.get_attribute("data-status")
        verdict = self.page.locator("#decision-status").inner_text().strip()
        flow = self.page.locator("#decision-flow").inner_text().strip()
        candidates = self.page.locator("#candidate-count").inner_text().strip()
        if not status or not verdict:
            raise RuntimeError("Replay reached no readable decision")
        return {"stage": stage, "status": status, "verdict": verdict,
                "flow": flow, "candidates": candidates}

    def show_return(self):
        self.view("plant")
        self.click("#jump-recovery")
        self.check_recovery("quarantined")
        self.page.wait_for_timeout(2700)
        self.aim("#playhead").press("ArrowRight")
        self.check_recovery("probation")
        self.page.wait_for_timeout(1700)
        self.aim("#playhead").press("End")
        self.check_recovery("admitted")
        self.view("decision")
        adjustment = self.page.locator("#recovery-adjustment")
        correction = adjustment.inner_text().strip()
        if not correction.startswith("Recalibrated flow") or "Offset" not in correction:
            raise RuntimeError(f"The admitted meter did not show a correction: {correction!r}")
        adjustment.scroll_into_view_if_needed()
        if not adjustment.is_visible():
            raise RuntimeError("The returning meter's correction was not visible")
        print(json.dumps({"adjustment": correction}), flush=True)

    def check_recovery(self, expected):
        status = self.page.locator("body").get_attribute("data-recovery")
        if status != expected:
            raise RuntimeError(f"Expected flow sensor {expected!r} but got {status!r}")
        print(json.dumps({"recovery": status}), flush=True)


def check_status(decision, expected):
    print(json.dumps(decision), flush=True)
    if decision["status"] != expected:
        raise RuntimeError(
            f"Expected status {expected!r} at decision, got {decision['status']!r} "
            f"({decision['stage']!r}, {decision['verdict']!r})"
        )


def make_tour(tour):
    baselines = {}

    def open_incident():
        tour.page.wait_for_timeout(2200)
        tour.click('.intro-action')
        tour.page.wait_for_function("""
            () => {
                const bounds = document.querySelector('#paired-trace').getBoundingClientRect();
                return bounds.top > 0 && bounds.bottom < innerHeight;
            }
        """)

    def compare_incident():
        for world, expected in (("bias", "8.43"), ("wear", "7.41")):
            tour.click(f'[data-world="{world}"]')
            tour.page.wait_for_function(
                "(expected) => document.querySelector('#world-result').textContent.includes(expected)",
                arg=expected,
            )
            tour.page.wait_for_timeout(1800)

    def compare_policies():
        tour.click('.site-nav a[href="#why-it-matters"]')
        tour.page.locator("#policy-title").scroll_into_view_if_needed()
        evidence = tour.page.locator("#policy-evidence")
        tour.page.wait_for_function("() => document.querySelector('#policy-evidence').textContent.includes('7.41')")
        tour.aim("#policy-evidence")
        if "5-percentage-point" not in evidence.inner_text():
            raise RuntimeError("The matched pump-wear comparison changed.")

    def compare_pressure_only():
        tour.select("#policy-case", "ambiguous")
        tour.page.wait_for_function("() => document.querySelector('#policy-evidence').textContent.includes('All three policies withhold')")

    def decision(scenario, status, level=True, show_plant=False, policy="adaptive"):
        tour.settings(scenario, level=level, policy=policy)
        outcome = tour.run_decision(show_baseline=scenario in {"bias", "wear"}, show_plant=show_plant)
        check_status(outcome, status)
        if scenario in {"bias", "wear"}:
            baselines[scenario] = outcome["baseline_pressure"]
        if len(baselines) == 2 and baselines["bias"] != baselines["wear"]:
            raise RuntimeError(f"Bias and wear should start with the same pressure: {baselines}")

    def open_experiment():
        tour.click(".nav-lab")
        tour.page.wait_for_function("location.hash === '#workbench'")
        tour.view("plant")
        tour.page.wait_for_selector('#rig-3d')
        tour.click('[data-camera="1"]')
        tour.click('[data-camera="0"]')
        decision("bias", "inferred", show_plant=True)

    def show_signals():
        tour.view("signals")
        tour.aim("#show-truth").check()

    tour.record(
        "The flow meter is offline. The same pressure can have two explanations.",
        "Sense Fusion demonstrates a simulated hydraulic measurement outage. The flow meter "
        "is unavailable. A pressure offset and a real change in pump behavior can initially "
        "produce the same pressure reading.",
        8,
        open_incident,
    )
    tour.record(
        "Same starting pressure · different flow after diagnosis",
        "Switch between pressure bias and pump wear. Both start at forty one point six kilopascals, "
        "but the two simulated responses support different inlet flow estimates.",
        9,
        compare_incident,
    )
    tour.record(
        "Same pump wear · 7.41 L/min with a 10-point adaptive move",
        "On the same worn pump, passive observation withholds the estimate. The fixed and adaptive probes "
        "both recover seven point four one liters per minute. The adaptive command is ten percentage points, "
        "compared with fifteen for the fixed step.",
        10,
        compare_policies,
    )
    tour.record(
        "Pressure only · all three policies withhold",
        "Switch to the ambiguous pressure-only case. A valve move rules out some explanations, "
        "but the remaining ones still disagree. All three policies withhold the estimate.",
        8,
        compare_pressure_only,
    )
    tour.record(
        "Live simulation · orbit the two-tank plant",
        "Open the experiment and rotate the rig. The simulator moves the valve and updates the pressure, the two "
        "tank levels, and the outlet flow. The inlet flow meter stays offline during the probe.",
        10,
        open_experiment,
    )
    tour.record(
        "Bias case · 41.60 kPa at baseline · inferred flow 8.43 L/min",
        "The signals tab shows the measured response. The reference flow comes from the simulation "
        "and appears separately. The decision used the compatible hypotheses.",
        7,
        show_signals,
    )
    tour.record(
        "Wear case · same 41.60 kPa baseline · inferred flow 7.41 L/min",
        "Next, select pump wear. A real change to the plant can appear like sensor bias in an initial "
        "pressure reading, even when the true flow is different.",
        8,
        lambda: decision("wear", "inferred"),
    )
    tour.record(
        "Sensor return · quarantine, probation, readmission and correction",
        "The first returning reading is corrupted and quarantined. The estimator restores "
        "the sensor after three consecutive readings agree. It then shows the recalibrated flow "
        "and the estimated return offset.",
        9,
        tour.show_return,
    )
    tour.record(
        "Ambiguous scenario · independent level disabled",
        "Finally, hold the probe policy fixed and remove the independent level measurement. "
        "Pressure on its own leaves plausible explanations that imply different flow values.",
        8,
        lambda: decision("ambiguous", "ambiguous", level=False, policy="fixed"),
    )
    tour.record(
        "Unresolved evidence · no numerical flow estimate",
        "The estimator leaves the flow unresolved. These fault cases use a simulated plant, "
        "where the expected response is known and the distinction can be tested directly.",
        9,
    )
    tour.record(
        "Restore level and rerun the same ambiguous fault.",
        "Restore the independent level input and repeat the same fixed valve test. The added evidence "
        "resolves which flow value is supported.",
        8,
        lambda: decision("ambiguous", "inferred", policy="fixed"),
    )


def timestamp(seconds):
    total = round(max(0, seconds) * 1000)
    seconds, millis = divmod(total, 1000)
    minutes, seconds = divmod(seconds, 60)
    hours, minutes = divmod(minutes, 60)
    return f"{hours:02d}:{minutes:02d}:{seconds:02d},{millis:03d}"


def mix_audio(cues, work, origin):
    voiced = [cue for cue in cues if cue.voice]
    if not voiced:
        return None
    track = work / "narration.wav"
    duration = cues[-1].end - origin
    inputs = [arg for cue in voiced for arg in ("-i", str(cue.voice))]
    filters = [
        f"[{index}:a]aresample=48000,adelay={round((cue.start-origin+.2)*1000)}:all=1[a{index}]"
        for index, cue in enumerate(voiced)
    ]
    streams = "".join(f"[a{i}]" for i in range(len(voiced)))
    filters.append(
        f"{streams}amix=inputs={len(voiced)}:normalize=0,apad,"
        "alimiter=limit=0.84:level=false[voice]"
    )
    run(
        "ffmpeg", "-v", "error", "-nostdin", "-y", *inputs, "-filter_complex",
        ";".join(filters), "-map", "[voice]", "-t", str(duration), str(track)
    )
    return track


def encode(video, cues, work, output):
    origin = max(0, cues[0].start - .85)
    duration = cues[-1].end - origin
    subtitle = work / "captions.srt"
    rows = [
        f"{number}\n{timestamp(cue.start-origin)} --> {timestamp(cue.end-origin)}\n{cue.caption}\n"
        for number, cue in enumerate(cues, 1)
    ]
    subtitle.write_text("\n".join(rows))
    track = mix_audio(cues, work, origin)
    audio = ["-i", str(track), "-map", "0:v:0", "-map", "1:a:0", "-c:a", "aac", "-b:a", "128k"] if track else []
    style = "FontName=DejaVu Sans,FontSize=13,MarginV=10,Outline=0,Shadow=0"
    video_filter = (
        f"fps=25,pad={VIEWPORT['width']}:{OUTPUT_HEIGHT}:0:0:color=0x101920,"
        f"subtitles={subtitle}:force_style='{style}'"
    )
    output.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix=".recording-", dir=output.parent) as staging:
        pending = Path(staging) / "demo.mp4"
        run(
            "ffmpeg", "-v", "error", "-nostdin", "-y", "-ss", f"{origin:.3f}",
            "-i", str(video), *audio, "-vf", video_filter, "-t", f"{duration:.3f}",
            "-c:v", "libx264", "-preset", "fast", "-crf", "18", "-pix_fmt", "yuv420p",
            "-movflags", "+faststart", "-metadata", "title=SenseFusion | Hydraulic fault replay",
            str(pending),
        )
        run("ffmpeg", "-v", "error", "-xerror", "-nostdin", "-i", str(pending), "-f", "null", "-")
        metadata = json.loads(run(
            "ffprobe", "-v", "error", "-show_entries", "format=duration,size:stream=codec_name",
            "-of", "json", str(pending), capture=True
        ).stdout)
        if not 10 <= float(metadata["format"]["duration"]) <= 300:
            raise RuntimeError(f"Unexpected demo duration: {metadata}")
        pending.replace(output)
    print(json.dumps(metadata), flush=True)
    print(output, flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--url", default="http://127.0.0.1:8769")
    parser.add_argument(
        "--output", type=Path,
        default=Path.home() / "sensefusion-snh26-delivery/SenseFusion-demo-field-study.mp4",
    )
    parser.add_argument("--chromium", default=shutil.which("chromium"))
    parser.add_argument("--no-narration", action="store_true")
    parser.add_argument("--probe", action="store_true", help="Print live app controls and status without recording")
    args = parser.parse_args()
    url = urlsplit(args.url)
    local = url.hostname in {"127.0.0.1", "localhost", "::1"}
    pages = url.scheme == "https" and url.hostname == PAGES_HOST and url.path == PAGES_ROOT
    if not (local or pages):
        parser.error("use the local SenseFusion app or its published GitHub Pages URL")
    if not args.probe and not all(shutil.which(name) for name in ("ffmpeg", "ffprobe")):
        parser.error("ffmpeg and ffprobe are required")
    speak = None if args.no_narration or args.probe else speech_generator()
    if not args.probe and not args.no_narration and speak is None:
        print("Offline speech engine unavailable. Recording with captions only.", flush=True)

    with tempfile.TemporaryDirectory(prefix="sensefusion-record-") as temp, sync_playwright() as pw:
        work = Path(temp)
        browser = pw.chromium.launch(
            executable_path=args.chromium,
            args=["--no-sandbox", "--disable-dev-shm-usage", "--enable-unsafe-swiftshader"],
        )
        capture = {} if args.probe else {"record_video_dir": work, "record_video_size": VIEWPORT}
        context = browser.new_context(viewport=VIEWPORT, **capture)
        context.add_init_script(CURSOR)
        started = time.monotonic()
        page = context.new_page()
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.goto(args.url, wait_until="domcontentloaded")
        page.wait_for_selector(READY, timeout=30000)
        if args.probe:
            print(json.dumps(page.evaluate("""() => ({
              url: location.href, title: document.title, status: document.body.dataset.status,
              stage: document.body.dataset.stage,
              controls: [...document.querySelectorAll('select, button, input')].map(node => ({
                id: node.id, text: node.innerText, options: [...(node.options || [])].map(option => option.value)
              }))
            })"""), indent=2))
            return
        tour = BrowserTour(page, work, speak, started)
        make_tour(tour)
        if errors:
            raise RuntimeError(f"Browser errors while recording: {errors}")
        video = page.video
        context.close()
        browser.close()
        encode(video.path(), tour.cues, work, args.output.resolve())


if __name__ == "__main__":
    main()
