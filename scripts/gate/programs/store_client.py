"""A second program with a project open: saves a part again and again through the project store.

    python -I store_client.py <project> <part file> <seconds between saves>

Runs with the Python of a program (SAEngine Hub's), which has the store's client. Writes one JSON
object per line: ``ready``, each ``saved`` and ``error``, each event of the store, and ``done``
with what the file holds at the end. Ends when its input is closed.
"""

from __future__ import annotations

import json
import sys
import threading
import time

from saengine.store.client import Store, read
from saengine.store.errors import StoreError

_guard = threading.Lock()


def say(**message: object) -> None:
    with _guard:
        print(json.dumps({"at": time.time(), **message}), flush=True)


def main() -> int:
    root, part, pause = sys.argv[1], sys.argv[2], float(sys.argv[3])
    stop = threading.Event()
    threading.Thread(target=lambda: (sys.stdin.read(), stop.set()), daemon=True).start()
    saved = 0

    def on_event(event: dict) -> None:
        say(event=event.get("event"), by=event.get("by"), files=len(event.get("files") or []))

    with Store(root, program="Gate test", on_event=on_event) as store:
        say(ready=True)
        while not stop.wait(pause):
            started = time.monotonic()
            try:
                content, state = store.read(part)
                document = json.loads(content or b"{}")
                document["gateTest"] = saved + 1
                store.save({part: json.dumps(document, indent="\t")}, {part: state.revision})
            except (StoreError, OSError) as error:
                say(error=f"{type(error).__name__}: {error}")
                continue
            saved += 1
            say(saved=saved, seconds=round(time.monotonic() - started, 3))
    content, _ = read(root, part)
    say(done=True, saves=saved, inFile=json.loads(content or b"{}").get("gateTest"))
    return 0


if __name__ == "__main__":
    sys.exit(main())
