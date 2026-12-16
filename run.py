"""Start GreenField.

    python run.py                    demo: a real 2025 summer over nine simulated fields
    python run.py --live             your own fields and sensors
    python run.py --live --new-key 3 make a sensor key for field 3

The first run creates .venv and installs the requirements.
"""
import argparse
import os
import subprocess
import sys
import venv
from pathlib import Path

ROOT = Path(__file__).resolve().parent
PYTHON = ROOT / ".venv" / ("Scripts/python.exe" if os.name == "nt" else "bin/python")


def use_project_python():
    if Path(sys.prefix).resolve() == (ROOT / ".venv").resolve():
        return
    if not PYTHON.exists():
        print("First run: creating .venv and installing requirements")
        venv.create(ROOT / ".venv", with_pip=True)
        subprocess.check_call([PYTHON, "-m", "pip", "install", "-q", "-r", ROOT / "requirements.txt"])
    sys.exit(subprocess.call([str(PYTHON), str(ROOT / "run.py"), *sys.argv[1:]]))


def main():
    parser = argparse.ArgumentParser(description="Start GreenField")
    parser.add_argument("--live", action="store_true", help="use your own fields instead of the demo")
    parser.add_argument("--new-key", type=int, metavar="FIELD", help="make a sensor key for a field, then stop")
    parser.add_argument("--host", default="127.0.0.1", help="0.0.0.0 lets sensors on your network connect")
    parser.add_argument("--port", type=int, default=5102)
    args = parser.parse_args()

    use_project_python()
    os.environ["GREENFIELD_MODE"] = "live" if args.live else "demo"
    sys.path.insert(0, str(ROOT / "backend"))

    if args.new_key is not None:
        if not args.live:
            parser.error("the demo has no sensors, so add --live")
        from app.keys import issue_key_for_field

        print(issue_key_for_field(args.new_key))
        return

    import faulthandler

    import uvicorn

    faulthandler.enable()  # if Python itself crashes, say where. Uvicorn prints every other unhandled error
    if args.host not in ("127.0.0.1", "localhost", "::1"):
        print("Warning: there is no login. Anyone who can reach this computer on the network can see and edit it.")
    print(f"GreenField ({'live' if args.live else 'demo'}) is at http://{args.host}:{args.port}")
    uvicorn.run("app.main:app", host=args.host, port=args.port, log_level="warning")


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        pass
