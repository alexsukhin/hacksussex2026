import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
os.environ["GREENFIELD_MODE"] = "demo"  # in-memory database, no network
