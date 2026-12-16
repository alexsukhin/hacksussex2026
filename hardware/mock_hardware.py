"""Pretend to be one sensor, so live mode can be tried without an Arduino.

    python run.py --live --new-key 1
    python hardware/mock_hardware.py --key THE_KEY
"""
import argparse
import json
import random
import time
import urllib.error
import urllib.request

parser = argparse.ArgumentParser()
parser.add_argument("--key", required=True)
parser.add_argument("--url", default="http://127.0.0.1:5102/readings")
parser.add_argument("--every", type=float, default=10, help="seconds between readings")
parser.add_argument("--count", type=int, default=0, help="stop after this many, 0 for never")
args = parser.parse_args()

moisture, sent = 80.0, 0
while not args.count or sent < args.count:
    if sent:
        time.sleep(args.every)
    moisture = max(5, moisture - random.uniform(0, 1.5))  # dries out a little each time
    # Light is a raw UV count, as the VEML6070 gives.
    body = json.dumps({"moisture": round(moisture, 1), "light": random.randint(0, 1200)}).encode()
    request = urllib.request.Request(args.url, body, {"Content-Type": "application/json", "X-API-Key": args.key})
    try:
        with urllib.request.urlopen(request, timeout=10) as response:
            print(response.read().decode())
    except urllib.error.HTTPError as error:
        print(f"Refused with {error.code}: {error.read().decode()}")
    except urllib.error.URLError:
        print("No answer. Is GreenField running with --live?")
    sent += 1
