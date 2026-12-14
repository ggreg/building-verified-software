const f=(title,state,note,status='pending',edge=[0,1])=>({title,state,note,status,edge});
export default [
{
 id:'p2',objective:'Move credits without exposing a partial transfer or a mixed-time account total.',invariant:'Every promised atomic observation sees balances whose sum is 45.',roles:['Source account','Transaction boundary','Destination account'],
 hints:['Debit and credit must succeed or fail together. Now ask whether the reader also uses one snapshot.','Read the source before commit and the destination after commit. Both values are committed, but do they belong together?','Protect both the write pair and the report’s read boundary. Atomic writes alone are not an atomic report.'],
 explanation:['The transfer takes the pair (35, 10) to (15, 30). Both are valid snapshots totaling 45. A debit-only intermediate state totals 25; a reader mixing the old source with the new destination totals 65. The latter is possible even when no writer ever committed a partial transfer.','Write the debit and credit in one transaction, with an affordability check protected against concurrent spending. Read both balances through one consistent snapshot or one suitable query. Define the reporting contract explicitly; a dashboard that intentionally combines observations from different times must not promise conservation in each displayed pair.','The transfer proof has two parts. Each committed state preserves the sum because the same amount is subtracted and added. The observer proof says the returned pair corresponds to one such state. Neither part alone establishes the whole user-visible claim.'],
 code:`with store.write_transaction():
    balances = lock_accounts_in_stable_order(source, destination)
    require(amount >= 0 and balances[source] >= amount)
    balances[source] -= amount
    balances[destination] += amount
    save_both(balances)
# The report also has an explicit snapshot boundary.
with store.consistent_read_snapshot():
    return read_pair(source, destination)`,
 checks:['Crash or abort after debit but before credit; the transaction must leave the original pair.','Pause a report between its two reads while the transfer commits; require one coherent pair.','Race two transfers that each appear affordable from the same source snapshot.'],boundary:'Conservation excludes external minting, burning, fees, and conversions unless modeled as named flows. The reader must use the promised isolation.',
 broken:[f('Report reads old source',['35 observed','before commit','10 actual'],'The first value is valid at its own instant.'),f('Transfer commits',['15 actual','atomic write pair','30 actual'],'The store is still consistent.'),f('Report reads new destination',['35 retained','reported total = 65','30 observed'],'Mixing snapshots breaks the report contract.','danger',[2,1])],
 fixed:[f('Open report snapshot',['35','snapshot S','10'],'Both reads share one observation point.'),f('Transfer commits elsewhere',['15 current','snapshot S retained','30 current'],'The report does not mix its values with the new state.'),f('Return coherent pair',['35 reported','total = 45','10 reported'],'A later report can instead return 15 and 30.','safe',[2,1])]
},
{
 id:'p11',objective:'Prevent two individually valid maintenance plans from jointly removing too many replicas.',invariant:'At least two zones remain active after every committed maintenance transaction.',roles:['Maintenance A','Active-zone set','Maintenance B'],
 hints:['Start with three zones and let two transactions disable different rows. Row-level write conflicts may not overlap.','The common dependency is the count predicate, not the target row. What serializes decisions over that predicate?','Use a shared guard record or serializable transactions, and retry the entire decision after an abort.'],
 explanation:['Each operator reads three active zones and concludes that removing one leaves two. Their writes touch different rows, so detecting only overlapping writes can permit both. The combined state has one active zone even though each plan was valid for its own snapshot.','One concrete solution is to lock a common maintenance guard, then read the current roster and decide while holding that lock. Every path that changes membership must participate. Another is a serializable transaction with a full retry on serialization failure; the retry must re-evaluate the eligibility predicate.','After one removal commits, the next decision sees two active zones and refuses another removal. The invariant is preserved because the common decision point establishes active_count > 2 immediately before each accepted decrease. A repair controller that changes rows outside this discipline reopens the proof obligation.'],
 code:`with store.transaction():
    lock_row("maintenance-guard", cluster_id)
    active = read_active_zones(cluster_id)
    require(target in active and len(active) > 2)
    disable_zone(target)
# All membership-changing paths lock the same guard.
# Alternatively: SERIALIZABLE + retry the whole transaction.`,
 checks:['Make both transactions read the same three-zone roster and disable different zones.','Repeat with the shared guard; the second must reread two and reject.','Include automated repair and emergency maintenance paths in the participation audit.'],boundary:'The property counts the modeled active states. Actual health, correlated outages, and delayed probes require a richer model.',
 broken:[f('Both see three',['remove zone A','A, B, C active','remove zone B'],'Each snapshot plan leaves two.'),f('First removal commits',['success','B, C active','old predicate = 3'],'The writes target different rows.'),f('Second removal commits',['success','only C active','success'],'The shared predicate was never serialized.','danger',[2,1])],
 fixed:[f('A locks guard',['holds guard','A, B, C active','waits guard'],'Only one maintenance decision proceeds.'),f('A commits',['zone A disabled','B, C active','acquires guard'],'B now reads the new roster.'),f('B rejects removal',['done','two active preserved','insufficient redundancy'],'The invariant governs the current commit, not an old snapshot.','safe',[2,1])]
},
{
 id:'p12',objective:'Make a cache honor read-after-write expectations or explicitly expose weaker freshness.',invariant:'A successful read requiring revision r has applied the relevant coherent stream through at least r.',roles:['Writer','Watch cache','Reader'],
 hints:['Place the read invocation after the write response. A stale value then cannot be explained as a read that happened earlier.','Attach a required revision to the read and an applied watermark to the cache. The watermark must cover the same stream.','Wait for the barrier, fall back to an authoritative read, or return a freshness timeout. Never silently treat timeout as success.'],
 explanation:['A watch-fed cache can lag behind the authoritative store. If a write finishes before a read begins, returning the old value violates a promised read-after-write relationship. An overlapping read is different: it may be explainable as occurring before the write. Invocation and response times matter.','Return a revision token from the write. A read that needs that write waits until the cache has applied the relevant stream through that revision, then reads within a coherent cache snapshot. If continuity is lost, reestablish the snapshot and cursor before trusting the watermark.','A high revision number by itself is not evidence that all needed updates were applied. It might come from another stream or a checkpoint with a gap. The barrier certifies the specified observation boundary; more general linearizability requires handling all operations and their real-time order.'],
 code:`def read_at_least(key, required_revision, deadline):
    while cache.applied_revision < required_revision:
        require(cache.stream_is_contiguous)
        if deadline_reached(deadline):
            return authoritative_read(key)  # or explicit timeout
        wait_for_watch_progress()
    with cache.snapshot_lock:
        require(cache.applied_revision >= required_revision)
        return cache.value(key), cache.applied_revision`,
 checks:['Commit revision 41, withhold its watch event, then issue a read requiring 41.','Restart the watch with a known gap and ensure the cache does not certify freshness from a later isolated revision.','Test an overlapping read separately from a read invoked after write success.'],boundary:'A per-stream revision barrier is not automatically a proof of whole-service linearizability. The authoritative fallback must itself offer the required consistency.',
 broken:[f('Write returns',['revision 41 committed','applied = 40','not invoked yet'],'Real-time order puts the later read after this write.'),f('Read consults cache',['done','old value at 40','requires 41'],'Watch delivery is delayed.'),f('Old value returned',['new value durable','still at 40','stale success'],'The advertised freshness contract is violated.','danger',[1,2])],
 fixed:[f('Carry revision token',['returns revision 41','applied = 40','requests at least 41'],'The requirement is explicit.'),f('Wait or fall back',['done','barrier not reached','no stale success'],'The API may wait, fail clearly, or consult authority.'),f('Return after apply',['done','applied = 41','gets new value'],'The returned snapshot satisfies the barrier.','safe',[1,2])]
},
{
 id:'p15',objective:'Recover a single Paxos decision by preserving the value constrained by prior accepted ballots.',invariant:'All chosen proposals for one instance carry the same value.',roles:['Replica R1','New proposer','Replica R2'],
 hints:['A majority of replies is evidence, not permission to choose an arbitrary value. Inspect their accepted ballot numbers.','Make blue accepted only at ballot 1 on R1, then red chosen at ballot 2 on R2 and R3. A later quorum can contain both colors.','After durable promises from a phase-one quorum, use the value with the highest accepted ballot reported, if any.'],
 explanation:['Consider a fixed three-voter instance. R1 alone accepted blue at ballot 1. R2 and R3 later chose red at ballot 2. A new proposer hears from R1 and R2, so the replies contain both colors. Choosing the oldest reported value can create a conflicting chosen proposal.','The proposer must preserve the value of the highest accepted ballot in its phase-one quorum. Here that is red at ballot 2. Durable promises stop lower ballots from proceeding through that quorum after the recovery step. This selection rule is coupled to the acceptors’ promise discipline.','The miniature example isolates value recovery. It does not implement multi-instance replication, configuration changes, or proposer progress. Read the full protocol before treating a few lines of selection code as a consensus implementation.'],
 code:`# Selection step only, after valid phase-one promises.
responses = collect_distinct_quorum(instance, new_ballot)
require(all(r.promised_ballot == new_ballot for r in responses))
accepted = [r.accepted for r in responses if r.accepted is not None]
if accepted:
    value = max(accepted, key=lambda pair: pair.ballot).value
else:
    value = fresh_proposed_value
send_phase_two(instance, new_ballot, value)
# Chosen only after the required acceptance quorum.`,
 checks:['Feed reports (1, blue) and (2, red); the selection must be red.','Inject a delayed lower-ballot accept after a higher promise; the acceptor must reject it.','Track historical chosen values even when current acceptor records are overwritten.'],boundary:'Assumes fixed membership, distinct ballots, durable acceptor state, and non-Byzantine participants. The sketch implements only the selection obligation.',
 broken:[f('Mixed valid history',['accepted blue / 1','red / 2 chosen by R2,R3','accepted red / 2'],'Blue was never chosen; red was.'),f('Wrong recovery rule',['reports blue / 1','selects oldest: blue','reports red / 2'],'The quorum contains the needed evidence but the proposer ignores its order.'),f('Conflicting choice',['accepts blue / 3','blue / 3 chosen','accepts blue / 3'],'History now contains chosen red and chosen blue.','danger')],
 fixed:[f('Same mixed history',['accepted blue / 1','new ballot 3','accepted red / 2'],'A valid phase-one quorum supplies durable promises.'),f('Select highest accepted',['ballot 1','selects red / 2','ballot 2'],'The newer accepted value constrains the proposal.'),f('Preserve the decision',['accepts red / 3','red remains chosen','accepts red / 3'],'The recovered proposal agrees with prior choice.','safe')]
},
{
 id:'p16',objective:'Distinguish replicated bytes, commit evidence, and safe membership changes.',invariant:'Every committed log entry survives all later legal leaders.',roles:['Old entry X','Commit evidence','Conflicting candidate'],
 hints:['An entry from an older term being on a majority is not the usual direct-commit condition. Check its term against the current leader term.','A current-term entry replicated to the proper quorum can protect the preceding prefix.','An empty learner is not automatically a voter. Which configuration authorizes each quorum and promotion?'],
 explanation:['In a fixed five-voter example, a term-2 entry X can reach three replicas during term 4 while a term-3 conflicting suffix remains on another replica. Counting copies of X alone can mark it committed too early. A later eligible leader can still replace that uncommitted prefix.','Use the protocol’s current-term direct-commit rule, together with its election and log-matching rules. Once a current-term entry is committed, the preceding prefix is covered. The rule is a component of Raft’s safety argument, not a standalone check that turns any replication system into Raft.','Promotion adds another question: which voting configuration defines the quorum? Catch-up is necessary operational evidence, but it does not replace the configuration-change protocol. The animation holds membership fixed to explain commit evidence; learner promotion is an explicit extension exercise.'],
 code:`# Fixed-membership Raft commit-rule sketch.
for index in candidate_indices_descending():
    replicated = count_distinct_voters_with_match_index_at_least(index)
    if (log[index].term == current_term
            and replicated >= quorum_size(current_configuration)):
        commit_index = max(commit_index, index)
        break
# Membership changes require their own configuration protocol.
# A learner is excluded from this voter count until valid promotion.`,
 checks:['Create an older-term entry on a majority without a current-term commit marker; do not infer direct commitment.','Replicate a current-term entry to the valid quorum and verify prefix preservation through subsequent elections.','Label every acknowledgement with its configuration; reject mixed or invented voter sets.'],boundary:'The three frames summarize a fixed-membership counterexample, not a full Raft simulator. Reconfiguration, snapshots, and learner promotion require additional models.',
 broken:[f('Older entry spreads',['X from term 2','leader term 4; 3 of 5 copies','Y from term 3 exists'],'X has majority replication but is not a current-term entry.'),f('Count-only commit',['X labeled committed','term condition omitted','eligible conflicting suffix'],'The service has promised too much.'),f('Later leader replaces X',['X lost','claimed commit contradicted','Y wins legal election'],'The earlier promise was invalid.','danger',[2,1])],
 fixed:[f('Do not commit X yet',['X from term 2','leader term 4','Y from term 3 exists'],'Old-term copy count is insufficient.'),f('Replicate term-4 marker',['X precedes marker','current-term quorum','candidate constrained'],'The marker supplies the missing commit evidence.'),f('Commit protected prefix',['X committed with prefix','election + matching rules','must preserve prefix'],'Under the full protocol, later leaders retain the committed prefix.','safe')]
},
{
 id:'p17',objective:'Make duplicate and reordered counter updates converge without pretending delivery is guaranteed.',invariant:'Merging the same set of valid per-actor states yields the same counter value.',roles:['Replica A','Merge operation','Replica B'],
 hints:['Adding received totals double-counts retransmissions. Find an operation that is idempotent.','Store one monotonic total per actor and merge each component by maximum.','If B’s update never reaches A, can algebra alone make A include it? State the delivery assumption separately.'],
 explanation:['A grow-only counter assigns one component to each actor. An actor increments only its own component. The observable total is the sum of components; merging takes the maximum of each component. Repeated delivery of the same state cannot add the same increment twice.','Componentwise maximum is commutative, associative, and idempotent. Therefore order, batching, and duplicate state delivery do not change the merged result. If replicas eventually receive all relevant states, their observations converge. Permanent message loss removes that premise.','Actor identity is part of correctness. Two independent writers reusing an actor identity can overwrite one another’s contribution under max. The construction also does not enforce application invariants such as a global upper quota; convergence and admission safety are different properties.'],
 code:`def merge(left, right):
    actors = left.keys() | right.keys()
    return {a: max(left.get(a, 0), right.get(a, 0)) for a in actors}

def increment(state, my_actor):
    state[my_actor] = state.get(my_actor, 0) + 1

def value(state):
    return sum(state.values())
# Each actor is single-writer; components never decrease.`,
 checks:['Merge A, B, A on one replica and B, A on another; require equal maps and totals.','Withhold B permanently and report that convergence’s delivery assumption is unsatisfied.','Reuse an actor identity from two fresh writers and observe the lost contribution; require stable unique actors.'],boundary:'This is a state-based grow-only counter, not a text CRDT. It demonstrates merge algebra and does not prove a distributed quota invariant.',
 broken:[f('Two actor totals',['A = 2','merge by addition','B = 1'],'The intended total is three.'),f('First deliveries',['A = 2','total = 3','B = 1'],'The first merge happens to look right.'),f('A is redelivered',['A = 2 again','total = 5','unchanged'],'Addition treats retransmitted state as a new effect.','danger')],
 fixed:[f('Keep actor components',['A:2','map {}','B:1'],'The actor identity is preserved.'),f('Merge states',['A:2','map {A:2,B:1}','B:1'],'Maximum combines monotonic components.'),f('Repeat A harmlessly',['A:2 again','total remains 3','B:1'],'max(2,2) = 2 establishes idempotence.','safe')]
}
];
