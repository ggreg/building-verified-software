# Claim Ledger — a concrete verified-software capstone

Build a local GPU reservation service for two competing schedulers. The deliverable is a durable ledger that preserves ownership, handles uncertain replies, serializes cancellation, and rejects stale publication. No GPU, cloud account, paid API, or third-party Python package is needed.

## Run the reference solution

Requires Python 3.10+ with its standard-library SQLite module.

```sh
python3 -m unittest discover -v
python3 model.py
python3 demo.py
python3 server.py --db claim-ledger.sqlite --port 8765
```

The API listens only on `127.0.0.1`. Stop it with Ctrl+C. It has no authentication and is a local teaching service, not a service to expose to a network. The default database creates two GPUs and a per-tenant limit of two. Existing databases retain their original configuration.

In another terminal:

```sh
curl -s http://127.0.0.1:8765/submit -H 'Content-Type: application/json' \
  -d '{"tenant":"alpha","key":"training-1","width":1}'
curl -s http://127.0.0.1:8765/claim -H 'Content-Type: application/json' \
  -d '{"tenant":"alpha","key":"training-1"}'
curl -s http://127.0.0.1:8765/state
```

Copy the returned `tickets` unchanged into `/publish` and `/release` requests. A ticket is a device name plus a generation; example generation values are not reusable credentials. `/cancel` takes `tenant` and `key`. `/publish` additionally takes `tickets` and a JSON `payload`; `/release` takes `tickets`. Unknown operations return 404, malformed inputs 400, and domain failures 409. A `TooLate` cancellation is returned as a distinct result, not as successful cancellation.

## Start the exercise

```sh
CLAIM_LEDGER_IMPL=starter python3 -m unittest discover -v
```

The scaffold intentionally fails on `claim`. Implement that method first. It inherits the reference implementation's storage and other operations so you can focus on one atomic decision. Then replace inherited operations with your own implementations one at a time while retaining the approved acceptance tests. `ledger.py` is the complete reference solution; compare only after you have written down your invariants.

## Approved contracts

- `submit(tenant, key, width)` creates Waiting exactly once. Reusing a key with another width conflicts. Keys are never recycled in this exercise, even after release or cancellation. Invalid widths are rejected before creating a request.
- `claim(tenant, key)` atomically chooses the entire requested set, checks the tenant limit, advances each device generation, and records Active. If capacity is unavailable, it leaves Waiting unchanged. Repeating a decided request returns its recorded phase and original tickets; it never allocates again.
- `cancel` changes Waiting to Cancelled atomically. A repeated cancellation returns Cancelled. Cancellation after claim returns TooLate. It does not promise to kill running computation.
- `release` validates the exact ticket set and current owner/generations, then releases the entire grant. A repeated release of the same already-released grant is a no-op. It must not release a later grant to the same client.
- `publish` is the effect sink, represented by the same SQLite database. A new publication requires a current active grant and exact ticket set. One request key binds one JSON payload. A matching retry replays the stored result, including after release, because replay creates no new effect. A conflicting payload fails.
- `snapshot` reads requests, devices, publications, and events in one coherent read transaction.

## Milestones and completion criteria

1. **State and identity.** Draw Waiting → Active → Released and Waiting → Cancelled. Explain why a tenant/key identifies a logical job while a device/generation identifies one grant incarnation. Add a test for invalid widths.
2. **Atomic admission.** Implement `claim` under one write transaction. Start two claimers behind a barrier with one GPU free. Exactly one may become Active. A wide request must acquire all its devices or none.
3. **Retries and cancellation.** Lose a claim reply, reopen the database, and repeat it. The ticket set must be identical. Race cancellation with claim and explain both legal outcomes.
4. **Fence the sink.** Release a grant, regrant the device, and deliver an old publication. The old effect must be rejected. Replay a completed publication without creating another effect.
5. **Crashes and evidence.** Kill a child process after its SQL mutations but before commit. Reopen and show the request remains Waiting with no partial assignment or claim event. The tests also cover a thrown precommit failure and lost replies after a successful commit.
6. **Model and review.** Run the finite explorer, identify its four-action stale-release witness in the mutant, and explain why the fixed bounded result is not an unbounded proof. Map every model action to a transaction and list the mismatches.

## Invariants to state before coding

For each active request, its ticket set and the devices naming it agree exactly. Each physical device is represented by one ledger row and belongs to at most one request. Each active request owns exactly its requested width; terminal requests own none. A tenant's active ownership stays within its configured limit. Device generations never decrease or reset across release. Publication identity is unique per logical request. Successful cancellation forbids any later Active transition for that request.

`BEGIN IMMEDIATE` serializes the decision with other SQLite writers. Every method commits before returning its result; exceptions before commit roll back. Initialization retains existing settings and generation counters. See the [SQLite transaction documentation](https://www.sqlite.org/lang_transaction.html) for the database boundary, including busy errors. A caller may retry a busy operation using its stable identity; the demo does not promise wait-free or starvation-free admission.

## What the checks establish

The acceptance suite exercises observable outcomes under competing calls, retries, conflicts, cancellation, stale releases, stale publication, process crashes, and HTTP dispatch. The finite explorer exhausts a deliberately smaller model: one device, two clients, at most two grant generations, and arbitrary delivery of issued release tickets. It reports the number of visited states and a witness for a mutant that ignores generation. It does **not** check the Python implementation automatically and does not prove all service behavior.

The short preservation argument is: submit and cancel allocate no devices; claim selects only free devices inside the same write transaction and checks both limits; release removes only the recorded active grant; publication changes no ownership and requires that grant at its commit. This is a review argument, not a machine-checked refinement proof.

## Failure injections

`before_commit` is a test-only constructor hook. The suite uses it to throw during claim and to terminate a child process with `os._exit` before commit. No production API exposes the hook. A power failure, filesystem corruption, network filesystem, database backup rollback, or a real hardware adapter requires additional evidence. Preserve the original database while inspecting a failure; use a fresh temporary database for each independent experiment.

## Scope and extension projects

This reference has a single durable store, trusted local callers, fixed inventory, no wall-clock leases, no physical GPU operations, no distributed quorum, and no fairness guarantee. Published JSON is the toy effect itself. A real device agent must check fences where the physical effect is committed; copying the check into a remote client is insufficient. SQLite storage and the runtime are trusted components.

Extension A: add a drain policy for wide jobs and state its liveness assumptions. Extension B: put the effect sink in another process/store and design the fence-installation handshake before connecting real work. Extension C: write a TLA+ or Lean/Veil model and a checked refinement relation; do not relabel the bounded Python explorer as such a proof. Extension D: add authenticated tenant identity, retention, and backup recovery, explaining how each changes the contract.

Files: `starter.py` scaffold; `ledger.py` solution; `test_ledger.py` acceptance suite; `model.py` bounded model and intentional mutant; `demo.py` reproducible walkthrough; `server.py` local HTTP adapter.
