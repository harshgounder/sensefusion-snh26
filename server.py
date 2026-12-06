"""Local SenseFusion demo server."""
import argparse
import json
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from sensefusion import run

WEB = Path(__file__).resolve().parent / "web"


class Handler(SimpleHTTPRequestHandler):
    def json_response(self, status, body):
        payload = json.dumps(body, allow_nan=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(payload)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(payload)

    def do_POST(self):
        if self.path != "/api/run":
            self.json_response(404, {"error": "Unknown endpoint."})
            return
        try:
            length = int(self.headers.get("Content-Length", 0))
            if not 0 < length <= 4096:
                raise ValueError("Expected a JSON request of up to 4096 bytes.")
            request = json.loads(self.rfile.read(length))
            if not isinstance(request, dict):
                raise ValueError("Expected a JSON object.")
            scenario = request.get("scenario")
            policy = request.get("policy", "adaptive")
            if not isinstance(scenario, str) or not isinstance(policy, str):
                raise ValueError("Scenario and policy must be strings.")
            response = run(scenario, request.get("allow_level", True), policy)
        except (ValueError, UnicodeError) as error:
            self.json_response(400, {"error": str(error)})
            return
        self.json_response(200, response)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--bind", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8769)
    args = parser.parse_args()
    with ThreadingHTTPServer((args.bind, args.port), partial(Handler, directory=WEB)) as server:
        print(f"SenseFusion listening at http://{args.bind}:{args.port}", flush=True)
        server.serve_forever()


if __name__ == "__main__":
    main()
