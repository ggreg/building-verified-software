const f = (title, state, note, status = 'pending', edge = [0,1]) => ({title,state,note,status,edge});
export default [
{
 id:'p3', objective:'Make the last GPU reservable by exactly one job, even when two schedulers act on the same snapshot.', invariant:'For each physical GPU, at most one live grant exists.', roles:['Scheduler A','Claim ledger','Scheduler B'],
 hints:['Write down the device identity, not only the number of free devices. Can two claims both name GPU-7 while the total remains below eight?','Locate the instant when a tentative plan becomes an accepted claim. A prior read cannot reserve anything.','Make the free-to-owned transition conditional and atomic. Return success only after the durable decision.'],
 explanation:['Both schedulers can construct well-typed requests from the same snapshot. A type such as Fin 8 says that index seven is within bounds; it does not say that another scheduler has not already used it. Keep physical identity stable across inventory updates, or an apparently valid index can refer to another device.','The solution is a single commit point that checks availability and installs the owner together. A unique live-claim key per physical device or a compare-and-set on its owner record supplies this boundary. The losing scheduler rereads and replans. Checking first and inserting later leaves the race open.','The invariant holds initially because no grants exist. A grant adds an owner only to a free device; a release removes only its matching grant. Neither action can create a second owner. Physical attachment still needs to honor the same generation: a correct ledger alone cannot stop a stale worker from using hardware.'],
 code:`# Transactional pseudocode; every allocator uses this ledger.
with ledger.transaction():
    prior = lookup_request(tenant, request_id)
    if prior: return require_same_payload(prior, payload)
    gpu = choose_free_physical_device()
    require(gpu is not None)
    grant = insert_unique_live_claim(gpu.id, tenant, request_id)
    save_request_result(request_id, payload, grant)
return grant  # after commit`,
 checks:['Synchronize two claimers just after reading the last free device; require one success and one capacity rejection.','Release the winning grant twice, then retry its original request. It must not allocate again.','Rename or reorder inventory entries and show that physical identity, not array position, remains the key.'],
 boundary:'Assumes every allocator uses the same atomic ledger. Device attachment, authentication, and hardware reset require separate enforcement.',
 broken:[f('Both read free',['sees GPU-7 free','GPU-7 = free','sees GPU-7 free'],'Two valid plans share a stale premise.'),f('A commits',['grant A','GPU-7 = A','plan B unchanged'],'A now has an accepted claim.'),f('B also commits',['grant A','claims = A, B','grant B'],'An unchecked second insert creates two live grants.','danger',[2,1])],
 fixed:[f('Both read free',['sees GPU-7 free','GPU-7 = free','sees GPU-7 free'],'Planning is allowed to race.'),f('A wins the commit',['grant A','GPU-7 = A','waiting to commit'],'Availability is checked inside the write transaction.'),f('B is rejected',['grant A','GPU-7 = A','capacity conflict'],'The same physical key cannot acquire another live owner.','safe',[2,1])]
},
{
 id:'p10',objective:'Give a wide job a path to execution without relying on a lucky gap in small-job arrivals.',invariant:'Once draining begins, free capacity cannot be consumed by later small jobs.',roles:['Wide job','8-GPU pool','Small jobs'],
 hints:['Distinguish “the job would fit if eight GPUs became free” from “eight GPUs eventually become free together.”','A fairness assumption only helps an action that becomes enabled. Which admission rule prevents that?','Close backfill admission while draining for the oldest wide job. State what makes existing holders finish.'],
 explanation:['Utilization can remain excellent while a wide job waits forever. Whenever one device becomes free, admitting a one-GPU job restores full utilization. The eight-GPU action is never enabled, so even strong scheduling fairness does not rescue it.','Use an explicit drain phase for the oldest wide request. New small jobs wait; existing jobs keep their allocations until they finish. Under the assumptions that every existing holder eventually releases and the scheduler eventually acts, the free count reaches eight and the wide job starts. Bounded waiting additionally requires bounds on holder duration and scheduler delay.','Reservation-based backfill can recover utilization, but “finishes before the reservation” is an assumption about runtime estimates or preemption. A missed estimate must trigger a defined policy. The simple drain policy is easier to reason about and makes the utilization tradeoff visible.'],
 code:`# Scheduler pseudocode, serialized with admissions.
oldest = queue.oldest()
if oldest.age >= drain_threshold:
    drain_for = oldest.id
if drain_for:
    if free_slots >= oldest.width:
        allocate_all_or_none(oldest)
        drain_for = None
    else:
        admit_no_later_jobs()
else:
    backfill_only_under_declared_policy()`,
 checks:['Generate an unending stream of one-GPU jobs and verify the wide job starts after drain mode closes admission.','Keep one holder alive forever; the liveness claim must now be reported as outside its assumptions.','Measure both bypass count and wait time, not utilization alone.'],boundary:'This is a liveness argument under terminating holders and scheduler service, not a deadline guarantee under arbitrary failures.',
 broken:[f('Wide request waits',['needs 8','free = 0','arriving'],'The oldest request cannot fit.'),f('One GPU frees',['still needs 8','free = 1','one small job ready'],'A temporary gap appears.'),f('Backfill consumes it',['still waiting','free = 0','admitted'],'Repeat this cycle forever: the wide request is never enabled.','danger',[2,1])],
 fixed:[f('Enter drain mode',['oldest selected','admission closed','queued'],'Stop new work from consuming released capacity.'),f('Existing work drains',['waiting','free = 1 … 8','still queued'],'Finite holders eventually release; no one takes the freed slots.'),f('Start the wide job',['running','8 reserved together','waits its turn'],'Scheduler service now suffices because the action is enabled.','safe')]
},
{
 id:'p5',objective:'Publish checkpoints only from the currently authorized training incarnation.',invariant:'A committed pointer is written by the generation authorized at that commit.',roles:['Old trainer','Model pointer','New trainer'],
 hints:['Try an old trainer that rereads the newest comparison token. Does a fresh token make its authority fresh?','Separate object-version equality from writer-generation equality. Both may be needed.','Store authority and publication state in one conditional decision, or define a protocol that makes the sink enforce authority.'],
 explanation:['A content digest proves which bytes an object contains. A version comparison proves which pointer version a writer observed. Neither fact establishes that the writer is still entitled to publish. A stale trainer can reread the pointer, obtain a fresh version, and overwrite the new trainer unless authority is checked separately.','Store the active generation with the pointer. Publish an immutable, complete checkpoint object first; then conditionally update the pointer using both the observed version and the writer generation. The pointer update is the visible publication event. Unreferenced objects from losing attempts can be collected later.','The proof is local to the commit: generation equality excludes superseded writers, and version equality prevents conflicting updates based on an obsolete pointer. The generation must never be reused after recovery. If authority and the pointer live in different stores, two independent successful writes do not establish this atomic condition.'],
 code:`# Transactional pseudocode; object upload completes first.
checkpoint = put_immutable_and_verify(bytes, digest)
with pointer_store.transaction():
    row = get_model(model_id)
    require(row.generation == writer_generation)
    require(row.version == observed_version)
    require(checkpoint.model == model_id)
    update_pointer(checkpoint.digest, version=row.version + 1)
# Readers use only committed pointers.`,
 checks:['Promote generation 8, then let generation 7 reread and attempt publication with the current pointer version.','Crash after object upload but before pointer publication; readers must retain the previous complete checkpoint.','Restart the authority service and ensure generation numbers do not repeat.'],boundary:'The object store must preserve immutable content and the pointer store must provide the stated atomic check. This does not prove model quality.',
 broken:[f('Authority advances',['generation 7','authority = 8','generation 8'],'The old trainer is paused.'),f('Old trainer rereads',['fresh version 21','version = 21','published new model'],'A fresh version token is not renewed authorization.'),f('Version-only update',['old checkpoint','pointer = old','superseded output'],'The comparison passes even though the writer is stale.','danger')],
 fixed:[f('Authority advances',['generation 7','authority = 8','generation 8'],'The resource records the new generation.'),f('Old trainer rereads',['version 21, gen 7','version 21, gen 8','current owner'],'The request carries both facts.'),f('Fence rejects old writer',['rejected','pointer unchanged','current output'],'Generation equality fails at the commit point.','safe')]
},
{
 id:'p37',objective:'Admit a batch only when its mathematical cost fits the remaining reservation budget.',invariant:'0 ≤ used ≤ cap, and every accepted addition is represented without overflow.',roles:['Batch request','Admission guard','Reservation total'],
 hints:['Try an unsigned addition near its maximum value. A wrapped result can be smaller than either operand.','Can you compare against remaining capacity before performing the addition? First establish that used ≤ cap.','After fixing arithmetic, race two admissions. The guard and increment still need one atomic boundary.'],
 explanation:['A tensor shape can be valid while its storage calculation overflows a machine integer. If a wrapped result is compared to the budget, a huge request may look cheap. Unit confusion, multiplication overflow, and temporary buffers are separate failure modes.','Assuming used ≤ cap, the equivalent guard amount ≤ cap − used avoids an overflowing sum. Perform each size multiplication with checked arithmetic before admission. On acceptance, the guard proves used + amount ≤ cap; because cap is representable, the accepted sum is representable too.','Serialize the guard and reservation update. Two correct arithmetic checks against the same remaining capacity can otherwise both succeed and oversubscribe the budget. Release uses a unique reservation identity so retries cannot subtract twice.'],
 code:`// Rust-style arithmetic core; lock/transaction held by caller.
fn reserve(used: u64, amount: u64, cap: u64) -> Option<u64> {
    if used > cap || amount > cap - used { return None; }
    Some(used + amount) // guarded sum cannot overflow
}
// Before calling: tokens.checked_mul(bytes_per_token)?
// Commit the returned value and reservation ID atomically.`,
 checks:['Use cap = 100, used = 90, amount = 20; reject without changing used.','Use used = u64::MAX − 2 and amount = 10; reject rather than wrapping.','Race two 7-byte admissions with 10 bytes free; accept at most one.'],boundary:'A logical budget is not a complete GPU memory model. Workspace, fragmentation, allocator overhead, and measurement errors need explicit allowances.',
 broken:[f('Near machine limit',['amount = 10','u64 addition','used = MAX − 2'],'All input integers fit individually.'),f('Addition wraps',['amount = 10','sum wraps to 7','cap = MAX'],'The machine result differs from the mathematical sum.'),f('Wrapped check passes',['accepted','7 ≤ MAX','actual cost > cap'],'The guard accepts an impossible reservation.','danger')],
 fixed:[f('Check existing state',['amount = 10','used ≤ cap','used = MAX − 2'],'Establish the subtraction precondition.'),f('Compute headroom',['amount = 10','cap − used = 2','unchanged'],'Subtraction is safe.'),f('Reject before addition',['rejected','10 > 2','unchanged'],'No overflow and no budget change.','safe')]
},
{
 id:'p39',objective:'Preserve tenant isolation in both a prefix-cache key and the model used to verify it.',invariant:'Every cache hit comes from an entry in the caller’s authorized sharing domain.',roles:['Tenant A','Prefix cache','Tenant B'],
 hints:['Construct two states with one occupied entry each: one belongs to A, the other to B. Are they interchangeable for A’s next read?','Keep the policy-relevant distinction in the key and in the abstract state. Occupancy alone loses it.','Derive the sharing domain from trusted authorization, then include model revision and prompt identity.'],
 explanation:['A reduction that keeps only entry count merges states with different permitted behavior. In a one-entry cache, “A owns the entry” permits an A hit, while “B owns the entry” may forbid it. A proof over the merged state can therefore miss the very property it is intended to establish.','The cache key must include a server-derived sharing domain. Allowing a caller to choose a salt is insufficient if that caller can deliberately choose another tenant’s salt. Model revision and token identity also belong in the key so structurally similar requests do not reuse incompatible data.','For a sound symmetry reduction, permute tenants together with all policy labels and ownership relations. Then prove that the transition relation and the isolation observation are preserved. This is a stronger requirement than producing the same hit-rate statistics.'],
 code:`# Pseudocode: domain comes from authenticated server policy.
domain = policy.sharing_domain(authenticated_principal)
key = (domain, model_revision, digest(token_ids))
entry = cache.get(key)
if entry is not None:
    require(entry.domain == domain)
    return entry.value
value = compute_prefix(token_ids)
cache.put(key, Entry(domain=domain, value=value))`,
 checks:['Issue identical prompts as two tenants assigned to distinct domains; neither may reuse the other’s entry.','Compare abstract states with equal counts but different owners; require different read outcomes.','Try a forged domain parameter and confirm the server ignores it in favor of policy.'],boundary:'The property concerns permitted data reuse. Timing, memory-pressure, and other side channels require additional observations and policies.',
 broken:[f('A inserts prefix',['domain A','one occupied entry','domain B'],'The cache stores a result for A.'),f('Model forgets ownership',['domain A','abstract count = 1','same prompt'],'The abstraction retains occupancy only.'),f('B receives A’s entry',['private result','lookup by prompt','unauthorized hit'],'Equal content does not authorize sharing.','danger',[2,1])],
 fixed:[f('A inserts scoped key',['domain A','key = A/model/hash','domain B'],'The policy domain is part of identity.'),f('B looks up its key',['domain A','A entry retained','key = B/model/hash'],'The requests are distinguishable in the model and store.'),f('B computes separately',['isolated','two scoped entries','permitted result'],'A miss preserves the sharing relation.','safe',[2,1])]
},
{
 id:'p18',objective:'Transfer admission rights between regions without creating rights when messages repeat.',invariant:'Available rights + spent rights + rights in transit = 1,000.',roles:['West','Transfer record','East'],
 hints:['An in-flight transfer is neither spendable at the source nor yet spendable at the destination. Where is it counted?','Give every transfer one durable identity. A retry is the same transfer, not another grant.','Subtract before sending, deduplicate on receipt, and do not refund merely because an acknowledgement is missing.'],
 explanation:['Escrow makes disconnected admission possible by partitioning a finite pool of rights. A region can spend its own rights without consulting the others. Transferring rights is the dangerous boundary: crediting twice or refunding a delivered transfer creates capacity from nothing.','For a transfer of 100, West atomically subtracts 100 and creates a durable outbox record. East atomically records the transfer ID and adds 100 exactly once. Until receipt, the proof counts the amount in transit. Acknowledgements may be lost; retrying the same ID is harmless.','For this simplified one-way protocol, do not cancel or refund an uncertain transfer. That sacrifices availability while the outcome is unknown but preserves conservation. A reclaim protocol would need new states and evidence that East cannot later consume the original transfer.'],
 code:`# Two local transactions; reliable retry, not atomic networking.
with west.transaction():
    require(west.free >= amount)
    west.free -= amount
    west.outbox.insert_unique(transfer_id, amount, "East")
# Receiver repeats safely after lost acknowledgements.
with east.transaction():
    if not east.received.contains(transfer_id):
        east.received.insert(transfer_id)
        east.free += verified_amount(transfer_id)`,
 checks:['Deliver one transfer message three times and lose every acknowledgement; credit East once.','Crash West after debit and before send; replay the durable outbox.','Partition the network; require local rejection after each region exhausts its own rights.'],boundary:'Assumes authenticated, immutable transfer payloads and durable ledgers. Global availability is intentionally limited by the placement of rights.',
 broken:[f('Initial split',['free = 600','none','free = 400'],'The sum is 1,000.'),f('Send 100',['free = 500','transfer T = 100','free = 500'],'The first receipt is credited.'),f('Duplicate receipt',['free = 500','T delivered twice','free = 600'],'The total grows to 1,100.','danger',[1,2])],
 fixed:[f('Debit and persist',['free = 500','T in transit = 100','free = 400'],'500 + 100 + 400 conserves the pool.'),f('Receive once',['free = 500','T marked received','free = 500'],'The transit right becomes an East right.'),f('Ignore duplicate',['free = 500','T already received','free = 500'],'The durable receipt prevents another credit.','safe',[1,2])]
},
{
 id:'p6',objective:'Reclaim a cache block safely and eventually once retirement is requested.',invariant:'A retired block admits no new readers; reclamation requires its live-reader count to be zero.',roles:['Existing readers','Cache block','New readers'],
 hints:['A reference count prevents early reclamation. Does it guarantee the count will ever reach zero?','Separate the block’s admission state from its reader count. Which transition closes the gate?','Readers must check the gate and increment the count atomically; retirement must close the same gate.'],
 explanation:['Reference counting is a safety mechanism: it prevents reclaiming a block while readers hold it. A continuous stream of overlapping readers can keep the count positive forever. Waiting harder does not change that schedule.','Use Open, Retiring, and Reclaimed phases. Acquisition atomically checks Open and increments the count. Retirement atomically changes Open to Retiring. Existing readers may finish, but new readers use another block or wait. The last release makes reclamation eligible.','The progress argument uses a decreasing count after the gate closes. If every existing reader eventually releases and the reclamation worker eventually runs, the block reaches Reclaimed. A leaked handle violates an assumption; a timeout that forcibly frees live memory is not a proof-preserving repair.'],
 code:`with block.lock:
    require(block.phase == "Open")
    block.readers += 1
# Retire, serialized with acquisition:
with block.lock:
    block.phase = "Retiring"
# On each release, for the matching generation:
with block.lock:
    block.readers -= 1
    if block.phase == "Retiring" and block.readers == 0:
        block.phase = "Reclaimed"`,
 checks:['Alternate two readers so at least one is always live; show retirement stalls with an open gate.','Close the gate and verify every later acquisition is redirected or rejected.','Replay a release from a previous block generation; it must not decrement the new block.'],boundary:'Requires well-bracketed acquisition/release and generation validation. Writer preference can starve readers unless the surrounding scheduling policy also addresses their progress.',
 broken:[f('Writer waits',['2 live','gate open','arriving'],'Reclamation requires zero live readers.'),f('One reader finishes',['1 live','gate still open','new reader enters'],'The count rises back to two.'),f('Overlap repeats',['1 → 2 → 1','never reaches zero','keep entering'],'Safe but permanently unreclaimable under this schedule.','danger',[2,1])],
 fixed:[f('Request retirement',['2 live','gate closed','redirected'],'Acquisition and closure share a lock.'),f('Readers finish',['2 → 1 → 0','Retiring','no entry'],'No new increments can offset releases.'),f('Reclaim',['0 live','Reclaimed','use new block'],'The safety condition and progress argument now align.','safe')]
},
{
 id:'p44',objective:'Put a narrow, enforceable contract around an AI-proposed compute purchase.',invariant:'Each approved logical action charges at most once and total accepted charges remain within budget.',roles:['AI proposal','Trusted executor','Budget ledger'],
 hints:['Do you need to predict the model’s text, or can you validate every proposed action at one boundary?','Bind approval to a canonical payload and identity. A changed project or amount is a new action.','Combine approval consumption, budget reservation, and durable result recording in one transaction.'],
 explanation:['The generator can be treated as an arbitrary proposer. The useful verification target is the executor that turns a structured proposal into an irreversible effect. A small validated interface reduces the state space without assuming the model is well behaved.','An approval binds project, action digest, maximum amount, expiry, and logical ID. The executor authenticates its issuer, validates that binding, and serializes approval consumption with budget accounting. If the reply is lost, the same logical request returns its stored result rather than charging again.','Choose proof effort by consequence and boundary clarity: the ledger invariant is small and testable, whereas proving all generated prose “safe” lacks a precise observation. If the actual charge occurs in an external service, the local transaction must be connected to that service through an idempotent effect or a protocol with a separately checked contract.'],
 code:`with executor.transaction():
    prior = lookup_result(project, logical_id)
    if prior: return require_same_digest(prior, action_digest)
    approval = verify_signed_approval(token)
    require(approval.project == project)
    require(approval.digest == action_digest)
    require(now < approval.expiry and cost <= approval.max_cost)
    require(not approval.consumed and remaining_budget >= cost)
    consume_approval_and_reserve_budget(approval, cost)
    save_result(logical_id, action_digest, reservation)`,
 checks:['Lose the success reply, retry the same logical ID, and require the same reservation and one charge.','Alter project or cost while retaining the approval; reject before any budget mutation.','Race two approved actions against the final budget unit; only an affordable serial outcome may commit.'],boundary:'The demonstration verifies a local executor contract. Authentication, external billing semantics, and approval policy are separate obligations.',
 broken:[f('One action approved',['action X','approval reusable','budget = 10'],'Approval alone does not deduplicate execution.'),f('First charge succeeds',['reply lost','charge X = 6','budget = 4'],'The caller cannot distinguish success from loss.'),f('Retry charges again',['retry X','second charge = 6','budget = −2'],'A transport retry becomes a duplicate effect.','danger')],
 fixed:[f('Validate proposal',['action X','approval bound to X','budget = 10'],'Project, digest, limit, and expiry are checked.'),f('Commit effect and result',['reply lost','stored result X','budget = 4'],'Deduplication and charge share one boundary.'),f('Replay result',['same result','X already committed','budget = 4'],'A retry does not spend again.','safe')]
}
];
