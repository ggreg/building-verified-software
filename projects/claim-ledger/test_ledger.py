"""Acceptance tests: outcomes and adversarial histories, not internal SQL text."""
from concurrent.futures import ThreadPoolExecutor
import importlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
from threading import Barrier, Thread
import unittest
from urllib.error import HTTPError
from urllib.request import Request, build_opener, ProxyHandler
from ledger import CapacityUnavailable, Conflict, InvalidRequest, StaleTicket
from model import explore

Ledger = importlib.import_module(os.environ.get("CLAIM_LEDGER_IMPL", "ledger")).Ledger


class Acceptance(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.path = Path(self.directory.name) / "ledger.sqlite"

    def make(self, capacity=2, tenant_limit=2):
        return Ledger(self.path, capacity=capacity, tenant_limit=tenant_limit)

    def assert_invariants(self, ledger):
        state = ledger.snapshot()
        requests = {r["id"]: r for r in state["requests"]}
        owned = [d for d in state["devices"] if d["request_id"] is not None]
        config = state["settings"][0]
        self.assertEqual(len(state["devices"]), config["capacity"])
        for request_id, request in requests.items():
            devices = [d for d in owned if d["request_id"] == request_id]
            if request["phase"] == "Active":
                self.assertEqual(len(devices), request["width"])
                actual = [{"device": d["name"], "generation": d["generation"]} for d in devices]
                self.assertEqual(actual, json.loads(request["tickets"]))
            else:
                self.assertEqual(devices, [])
        for tenant in {r["tenant"] for r in requests.values()}:
            self.assertLessEqual(sum(requests[d["request_id"]]["tenant"] == tenant for d in owned), config["tenant_limit"])
        for device in owned:
            self.assertEqual(requests[device["request_id"]]["phase"], "Active")
            self.assertGreater(device["generation"], 0)
        return state

    def test_competing_claims_for_last_gpu(self):
        ledger = self.make(capacity=1, tenant_limit=1)
        for tenant in ("A", "B"):
            ledger.submit(tenant, "job", 1)
        gate = Barrier(2)
        def compete(tenant):
            connection = self.make(); gate.wait(timeout=5)
            try:
                return connection.claim(tenant, "job")["phase"]
            except CapacityUnavailable:
                return "Rejected"
        with ThreadPoolExecutor(2) as pool:
            results = list(pool.map(compete, ("A", "B")))
        self.assertCountEqual(results, ["Active", "Rejected"])
        self.assert_invariants(ledger)

    def test_lost_reply_replays_grant_and_rejects_changed_payload(self):
        ledger = self.make()
        ledger.submit("A", "same-key", 1)
        first = ledger.claim("A", "same-key")
        reopened = self.make()
        self.assertEqual(first, reopened.claim("A", "same-key"))
        with self.assertRaises(Conflict):
            reopened.submit("A", "same-key", 2)
        state = self.assert_invariants(reopened)
        self.assertEqual(sum(e["kind"] == "claim" for e in state["events"]), 1)

    def test_gang_claim_is_all_or_none(self):
        ledger = self.make()
        ledger.submit("A", "small", 1); ledger.claim("A", "small")
        ledger.submit("B", "wide", 2)
        with self.assertRaises(CapacityUnavailable):
            ledger.claim("B", "wide")
        state = self.assert_invariants(ledger)
        self.assertEqual(sum(d["request_id"] is None for d in state["devices"]), 1)
        self.assertEqual(state["requests"][1]["phase"], "Waiting")

    def test_tenant_limit_even_when_global_pool_has_room(self):
        ledger = self.make(capacity=3, tenant_limit=1)
        ledger.submit("A", "one", 1); ledger.claim("A", "one")
        ledger.submit("A", "two", 1)
        with self.assertRaises(CapacityUnavailable): ledger.claim("A", "two")
        ledger.submit("B", "one", 1); ledger.claim("B", "one")
        self.assert_invariants(ledger)

    def test_cancel_claim_race_has_consistent_outcomes(self):
        ledger = self.make(); ledger.submit("A", "job", 1)
        gate = Barrier(2)
        def run(operation):
            connection = self.make(); gate.wait(timeout=5)
            return getattr(connection, operation)("A", "job")
        with ThreadPoolExecutor(2) as pool:
            cancelled, claimed = list(pool.map(run, ("cancel", "claim")))
        if cancelled == "Cancelled":
            self.assertEqual(claimed["phase"], "Cancelled")
        else:
            self.assertEqual(cancelled, "TooLate")
            self.assertEqual(claimed["phase"], "Active")
        self.assert_invariants(ledger)

    def test_cancelled_request_never_revives(self):
        ledger = self.make(); ledger.submit("A", "job", 1)
        self.assertEqual(ledger.cancel("A", "job"), "Cancelled")
        self.assertEqual(ledger.cancel("A", "job"), "Cancelled")
        self.assertEqual(ledger.claim("A", "job")["phase"], "Cancelled")
        self.assertEqual(ledger.submit("A", "job", 1)["phase"], "Cancelled")
        self.assert_invariants(ledger)

    def test_old_release_cannot_remove_same_client_new_grant(self):
        ledger = self.make(capacity=1, tenant_limit=1)
        ledger.submit("A", "old", 1); old = ledger.claim("A", "old")
        ledger.release("A", "old", old["tickets"])
        ledger.submit("A", "new", 1); new = ledger.claim("A", "new")
        self.assertEqual(ledger.release("A", "old", old["tickets"]), "Released")
        self.assertEqual(ledger.claim("A", "new"), new)
        self.assertGreater(new["tickets"][0]["generation"], old["tickets"][0]["generation"])
        self.assert_invariants(ledger)

    def test_stale_publication_is_rejected_at_sink(self):
        ledger = self.make(capacity=1, tenant_limit=1)
        ledger.submit("A", "old", 1); old = ledger.claim("A", "old")
        ledger.release("A", "old", old["tickets"])
        ledger.submit("B", "new", 1); ledger.claim("B", "new")
        with self.assertRaises(StaleTicket):
            ledger.publish("A", "old", old["tickets"], {"digest": "old-checkpoint"})
        self.assertEqual(ledger.snapshot()["publications"], [])
        self.assert_invariants(ledger)

    def test_publication_replay_and_payload_conflict(self):
        ledger = self.make(); ledger.submit("A", "job", 1)
        grant = ledger.claim("A", "job"); tickets = grant["tickets"]
        self.assertEqual(ledger.publish("A", "job", tickets, {"digest": "abc"}), {"digest": "abc"})
        ledger.release("A", "job", tickets)
        self.assertEqual(ledger.publish("A", "job", tickets, {"digest": "abc"}), {"digest": "abc"})
        with self.assertRaises(Conflict): ledger.publish("A", "job", tickets, {"digest": "different"})
        self.assertEqual(len(ledger.snapshot()["publications"]), 1)
        self.assert_invariants(ledger)

    def test_forged_generation_is_rejected(self):
        ledger = self.make(); ledger.submit("A", "job", 1)
        grant = ledger.claim("A", "job")
        wrong = [{**grant["tickets"][0], "generation": 999}]
        with self.assertRaises(StaleTicket): ledger.release("A", "job", wrong)
        with self.assertRaises(StaleTicket): ledger.publish("A", "job", wrong, {})
        self.assert_invariants(ledger)

    def test_precommit_failure_rolls_back_assignment_and_event(self):
        ledger = self.make(); ledger.submit("A", "job", 1)
        def fail(operation):
            if operation == "claim": raise RuntimeError("injected before commit")
        faulty = Ledger(self.path, before_commit=fail)
        with self.assertRaisesRegex(RuntimeError, "injected"):
            faulty.claim("A", "job")
        state = self.assert_invariants(ledger)
        self.assertEqual(state["requests"][0]["phase"], "Waiting")
        self.assertEqual([e["kind"] for e in state["events"]], ["submit"])
        self.assertEqual(ledger.claim("A", "job")["phase"], "Active")

    def test_process_crash_before_commit_recovers_journal(self):
        ledger = self.make(); ledger.submit("A", "job", 1)
        script = """import os, sys
from ledger import Ledger
def crash(operation):
    if operation == 'claim': os._exit(73)
Ledger(sys.argv[1], before_commit=crash).claim('A','job')
"""
        result = subprocess.run([sys.executable, "-c", script, str(self.path)], cwd=Path(__file__).parent, timeout=15)
        self.assertEqual(result.returncode, 73)
        state = self.assert_invariants(self.make())
        self.assertEqual(state["requests"][0]["phase"], "Waiting")
        self.assertEqual(self.make().claim("A", "job")["phase"], "Active")

    def test_generations_survive_reopen(self):
        first = self.make(capacity=1, tenant_limit=1)
        first.submit("A", "one", 1); one = first.claim("A", "one")
        first.release("A", "one", one["tickets"])
        reopened = self.make(); reopened.submit("A", "two", 1)
        two = reopened.claim("A", "two")
        self.assertEqual(two["tickets"][0]["generation"], one["tickets"][0]["generation"] + 1)
        self.assert_invariants(reopened)

    def test_invalid_inputs_do_not_create_requests(self):
        ledger = self.make()
        for width in (0, -1, True, 1.5, "1", 3):
            with self.assertRaises(InvalidRequest): ledger.submit("A", "bad", width)
        with self.assertRaises(InvalidRequest): ledger.submit("", "bad", 1)
        self.assertEqual(ledger.snapshot()["requests"], [])

    def test_model_finds_mutant_and_exhausts_fixed_bound(self):
        self.assertEqual(explore()["verdict"], "no_counterexample_within_bound")
        mutant = explore(mutant=True)
        self.assertEqual(mutant["verdict"], "counterexample")
        self.assertEqual(len(mutant["trace"]), 4)
        self.assertEqual(mutant["trace"][0], "grant(A, 1)")
        self.assertEqual(mutant["trace"][-1], "release(A, 1)")

    @unittest.skipIf(os.environ.get("CLAIM_LEDGER_IMPL") == "starter", "HTTP adapter uses reference implementation")
    def test_http_boundary_and_unknown_operation(self):
        from server import create_server
        server = create_server(self.path, port=0)
        worker = Thread(target=server.serve_forever, daemon=True); worker.start()
        base = f"http://127.0.0.1:{server.server_address[1]}"
        urlopen = build_opener(ProxyHandler({})).open
        try:
            request = Request(base + "/submit", data=json.dumps({"tenant": "A", "key": "http", "width": 1}).encode(), headers={"Content-Type": "application/json"})
            with urlopen(request, timeout=3) as response:
                self.assertEqual(json.load(response)["result"]["phase"], "Waiting")
            with self.assertRaises(HTTPError) as error:
                urlopen(Request(base + "/unknown", data=b"{}"), timeout=3)
            self.assertEqual(error.exception.code, 404)
            error.exception.close()
            with urlopen(base + "/state", timeout=3) as response:
                self.assertEqual(len(json.load(response)["requests"]), 1)
        finally:
            server.shutdown(); server.server_close(); worker.join(timeout=3)


if __name__ == "__main__":
    unittest.main(verbosity=2)
