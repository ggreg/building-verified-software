"""Exhaustively explore a finite stale-release model, not the full service."""
from collections import deque
from dataclasses import dataclass
import json


@dataclass(frozen=True)
class State:
    owner: str = ""
    generation: int = 0
    tickets: tuple = ()
    stale_release_accepted: bool = False


def successors(state, mutant=False, max_generation=2):
    if not state.owner and state.generation < max_generation:
        for client in ("A", "B"):
            gen = state.generation + 1
            ticket = (client, gen)
            yield f"grant({client}, {gen})", State(client, gen, state.tickets + (ticket,))
    for client, generation in state.tickets:
        matches = state.owner == client and (mutant or generation == state.generation)
        if matches:
            bad = state.stale_release_accepted or generation != state.generation
            yield f"release({client}, {generation})", State("", state.generation, state.tickets, bad)


def explore(mutant=False):
    initial = State()
    queue = deque([(initial, [])]); seen = {initial}
    while queue:
        state, trace = queue.popleft()
        if state.stale_release_accepted:
            return {"verdict": "counterexample", "states": len(seen), "trace": trace,
                    "scope": "one device, two clients, at most two grant generations"}
        for action, next_state in successors(state, mutant):
            if next_state not in seen:
                seen.add(next_state); queue.append((next_state, trace + [action]))
    return {"verdict": "no_counterexample_within_bound", "states": len(seen), "trace": [],
            "scope": "one device, two clients, at most two grant generations"}


if __name__ == "__main__":
    good, bad = explore(), explore(mutant=True)
    print(json.dumps({"fixed": good, "mutant": bad}, indent=2))
    if good["verdict"] != "no_counterexample_within_bound" or bad["verdict"] != "counterexample":
        raise SystemExit("Model controls failed")
