"""Exercise entry point. Preserve the approved method contracts in README.md.

Begin by implementing claim. Then replace inherited methods one at a time
with your own code and keep the independent acceptance tests unchanged.
The inherited implementation supplies storage plumbing, not proof evidence.
"""
from ledger import Ledger as ReferenceStorage


class Ledger(ReferenceStorage):
    def claim(self, tenant, request_key):
        # TODO: serialize capacity, tenant limit, device assignment,
        # generation increment, and request outcome in one transaction.
        # Respect Active retries and terminal Cancelled/Released states.
        raise NotImplementedError("Implement the claim transition")
