"""Run a reproducible scenario in a fresh temporary directory."""
import json
import tempfile
from pathlib import Path
from ledger import Ledger, StaleTicket

with tempfile.TemporaryDirectory() as directory:
    ledger = Ledger(Path(directory) / "demo.sqlite", capacity=1, tenant_limit=1)
    ledger.submit("alpha", "job-1", 1)
    first = ledger.claim("alpha", "job-1")
    print("First grant:", first)
    print("Lost reply, same request:", ledger.claim("alpha", "job-1"))
    ledger.release("alpha", "job-1", first["tickets"])
    ledger.submit("alpha", "job-2", 1)
    second = ledger.claim("alpha", "job-2")
    print("New grant:", second)
    print("Delayed old release:", ledger.release("alpha", "job-1", first["tickets"]))
    try:
        ledger.publish("alpha", "job-1", first["tickets"], {"checkpoint": "old"})
    except StaleTicket as error:
        print("Old publication rejected:", error)
    ledger.publish("alpha", "job-2", second["tickets"], {"checkpoint": "current"})
    print("Final durable state:", json.dumps(ledger.snapshot(), indent=2))
