const f=(title,state,note,status='pending',edge=[0,1])=>({title,state,note,status,edge});
export default [
{
 id:'p1',objective:'Preserve every acknowledged worker addition when reconcilers update the same pool.',invariant:'Every accepted add remains in membership until a later authorized removal.',roles:['Reconciler A','Worker pool','Reconciler B'],
 hints:['Represent membership as a set. Two successful writes that both report eleven workers need not include both new workers.','Carry the version used to construct each replacement into its write precondition.','After a conflict, recompute the change from a fresh snapshot. Retrying the old replacement repeats the mistake.'],
 explanation:['A replacement computed from version 7 is an edit of that specific state. If A adds worker X and B adds worker Y from the same version, applying both replacements unconditionally loses one addition. Both inputs can be valid and both responses successful while the intended history is impossible.','Use conditional replacement against the observed version. The winner produces a new version; the loser receives a conflict. The loser then rereads, adds its worker to the updated membership, and submits a new replacement. Retrying only the network call with the old body is insufficient.','The proof tracks accepted operations, not just the reported size. When a successful add commits, its worker joins the current set; no unrelated update can erase it because that update must incorporate the current version. Explicit removal remains allowed and must be distinguished from accidental loss.'],
 code:`while True:
    current, version = read_pool(pool_id)
    desired = current.workers | {worker_id}
    result = replace_if_version(pool_id, desired, version)
    if result.committed:
        return result.version
    if not result.conflict:
        raise result.error
    # Re-read and recompute; do not replay the stale body.`,
 checks:['Let both reconcilers read version 7 before either writes, then commit in both orders.','Repeat an add of the same worker; set membership must remain idempotent.','Record accepted add/remove identities and compare the resulting set, not only its cardinality.'],boundary:'The version condition must cover the resource being changed. A successful pool update does not itself prove that a physical worker has started.',
 broken:[f('Read same version',['add X to v7','10 workers, v7','add Y to v7'],'Each replacement contains eleven workers.'),f('A commits',['success','11 including X','old body ready'],'B still holds its version-7 plan.'),f('B overwrites',['X acknowledged','11 including Y','success'],'X is missing without a removal.','danger',[2,1])],
 fixed:[f('Read same version',['expected v7','10 workers, v7','expected v7'],'Both carry a write precondition.'),f('A commits; B conflicts',['success','11 incl. X, v8','version conflict'],'No stale replacement is accepted.', 'pending',[2,1]),f('B recomputes',['X retained','12 incl. X and Y, v9','success'],'Fresh state includes A’s accepted addition.','safe',[2,1])]
},
{
 id:'p35',objective:'Make a delayed release harmless after the same client reacquires the same device.',invariant:'A release changes ownership only when its grant incarnation equals the current incarnation.',roles:['Client A','Device ledger','Delayed release'],
 hints:['Try release(A, device) after A has already obtained a second grant. Client and device identity still match.','Introduce a grant generation that changes on every allocation, including same-client reallocation.','Compare the generation and remove ownership in one atomic operation. Keep generation durable through restart.'],
 explanation:['This is an ABA-shaped failure: the visible owner starts as A, becomes empty, then becomes A again. A release addressed only to A and the device cannot distinguish the first grant from the second. Even one client and one device are enough to expose it.','Give each grant a nonrepeating incarnation and carry it on every release. A release for generation 1 can remove only generation 1. If generation 2 is current, the comparison fails and nothing changes. Compare and update together; a check made earlier against a snapshot is not sufficient.','Generation state must outlive individual grants. Deleting a grant must not reset its counter, and restoring a backup must not resurrect an old token as current authority. A history property records whether any old release ever removed a newer grant, even if subsequent actions repair the visible state.'],
 code:`# Conditional update; one durable linearization point.
changed = execute("""
  UPDATE devices SET owner = NULL
  WHERE device_id = :device
    AND owner = :client
    AND generation = :generation
""", ticket)
return "released" if changed == 1 else "stale_or_already_released"
# The generation is retained and incremented on every new grant.`,
 checks:['Grant A/1, release A/1, grant A/2, then replay release A/1. A/2 must survive.','Restart between the two grants and confirm the counter still advances.','Race release and reallocation; require an explanation consistent with one atomic ordering.'],boundary:'Generation comparison prevents stale operations, not forged tokens. Client identity and authorization still need trusted validation.',
 broken:[f('First grant ends',['A, grant 1','free','release 1 duplicated'],'One copy of the release remains delayed.'),f('Same client returns',['A, grant 2','owner = A','release 1 ready'],'Owner identity has returned to the same value.'),f('Old release matches A',['new job running','owner = empty','accepted'],'The new grant disappears.','danger',[2,1])],
 fixed:[f('First grant ends',['A, grant 1','generation = 1','release 1 delayed'],'The counter is retained after release.'),f('Same client returns',['A, grant 2','generation = 2','ticket generation 1'],'The incarnations are distinct.'),f('Old release rejected',['grant 2 intact','generation = 2','1 ≠ 2'],'Generation comparison and mutation are atomic.','safe',[2,1])]
},
{
 id:'p36',objective:'Tell a real controller/model mismatch apart from a trace that is incomplete or out of scope.',invariant:'Only a complete, ordered, interpretable window may receive a conformance verdict.',roles:['Controller','Event stream','Replay checker'],
 hints:['What initial state does replay start from? Pair the checkpoint with the exact stream cursor.','A missing event can make a legal transition look impossible. Give gaps an outcome distinct from a violation.','Decide whether the trace records decisions, attempts, or observed results. Check only the property visible in that projection.'],
 explanation:['Replay is an evidence pipeline. A state machine can reject a trace because the controller violated a rule, because a middle event was lost, or because the decoder misunderstood a new event kind. Treating these as one red or green result hides important information.','Use a checkpoint tied to an ordered cursor and resource identity. Validate continuity, schema version, and event kind before applying transitions. An unknown kind or gap produces “incomplete evidence,” not “verified” and not a counterexample to the controller. The checkpoint itself must be trusted or checked against a suitable source.','Define the abstraction function from implementation events to model actions. A watch of resulting states may erase rejected attempts, internal retries, or transient effects. A successful replay then establishes conformance only for that observation boundary. Keep the qualifying-window denominator so aggressive filtering cannot make coverage look complete.'],
 code:`state, expected = load_checkpoint_with_cursor()
for event in stream:
    if event.cursor != expected or not known_schema(event):
        return IncompleteEvidence(event)
    action = decode_for_resource(event, checkpoint.resource_id)
    if action is Unknown:
        return IncompleteEvidence(event)
    if not model.enabled(state, action):
        return Mismatch(state, action, event.cursor)
    state = model.step(state, action)
    expected = next_cursor(expected)
return ConformsWithinObservedWindow()`,
 checks:['Drop an event, duplicate an event, and introduce an unknown kind; report the appropriate evidence gap.','Insert a known forbidden action in a complete window; return a concrete mismatch witness.','Report validated windows divided by all eligible windows, with exclusions visible.'],boundary:'A valid projected trace does not prove unobserved implementation behavior. Cursor succession here is an explicit stream contract, not an assumption valid for every watch API.',
 broken:[f('Legal controller history',['add, remove, add','event 12 dropped','starts at event 11'],'The observed sequence is incomplete.'),f('Checker sees jump',['controller legal','11 then 13','illegal transition?'],'A missing premise looks like a model violation.'),f('Binary verdict',['blamed incorrectly','gap ignored','“controller bug”'],'The evidence does not support that conclusion.','danger',[1,2])],
 fixed:[f('Bind checkpoint',['resource R','checkpoint / cursor 11','expected next 12'],'The replay window has an explicit starting point.'),f('Detect discontinuity',['status unknown','received 13','expected 12'],'Validate the stream before interpreting the action.'),f('Report evidence gap',['no false verdict','gap at 12','incomplete'],'Repair observation before judging the controller.','safe',[1,2])]
},
{
 id:'p8',objective:'Reject work from a controller that resumes after another generation takes authority.',invariant:'After the sink adopts generation g, it accepts no effect from a generation below g.',roles:['Paused leader','Effect sink','New leader'],
 hints:['Pause immediately after the old leader’s last lease check. What prevents time from passing before its write arrives?','Move the authority check to the receiver that commits the effect.','Distinguish election from fence installation. What must the new leader do before it starts serving?'],
 explanation:['A lease check is a statement about one observation of time. The process can pause after that check, or its request can be delayed in transit. By the time the write reaches a resource, a new controller may already be active. Valid request structure and an earlier unexpired lease do not establish current authority.','The resource stores a monotonic fencing generation. A new leader first advances that resource’s fence, then performs work bearing its generation. Each effect atomically checks the active generation at the sink. Old requests are rejected even if they were sent while the old lease appeared valid.','The guarantee begins when the sink installs the fence, not necessarily when an election elsewhere completes. If several independent sinks are involved, their adoption times differ and the protocol must define which combined outcomes are permitted. Fencing is an enforcement mechanism, not a substitute for consensus over generation issuance.'],
 code:`# Trusted authority supplies monotonically increasing generations.
def activate(generation):
    atomically:
        require(generation > sink.active_generation)
        sink.active_generation = generation

def apply(command, generation):
    atomically:
        require(generation == sink.active_generation)
        commit_effect(command)`,
 checks:['Pause the old leader after its final lease check, install the new fence, then deliver the old write.','Delay an already-sent request across the fence installation boundary.','Crash and restart the sink; require its active generation to remain durable.'],boundary:'Assumes authenticated generation issuance and an atomic check at every relevant sink. Multiple sinks and clock-based expiry add their own protocol obligations.',
 broken:[f('Old lease looks valid',['checks generation 7','accepts any schema','not active yet'],'The old process pauses after checking.'),f('New leader starts',['still paused','no fence stored','generation 8'],'Election alone did not change sink behavior.'),f('Old write arrives',['generation 7 write','effect accepted','generation 8 active'],'The sink cannot distinguish superseded authority.','danger')],
 fixed:[f('New leader activates',['paused, gen 7','fence advances to 8','generation 8'],'Fence installation precedes service.'),f('Old request arrives',['generation 7','compares 7 with 8','authorized'],'The decisive check is at the receiver.'),f('Reject stale effect',['rejected','state unchanged','generation 8'],'A process pause cannot bypass the sink’s check.','safe')]
},
{
 id:'p7',objective:'Eliminate circular waits in multi-resource worker placement.',invariant:'Every task acquires resources in one common strictly increasing rank order.',roles:['Job A','Host + network','Job B'],
 hints:['Draw an edge from every held resource to every awaited resource. Can these edges form a directed cycle?','Pick one global order; per-job orders do not compose.','Include hidden acquisitions in callbacks, cleanup, and remote services. One unranked resource can restore the cycle.'],
 explanation:['The deadlock consists of a cycle: A holds host and waits for network; B holds network and waits for host. Neither request is malformed. The problem is the order of blocking operations, not the validity of individual resource identifiers.','Assign each resource a common rank and permit a task to wait only for a higher-ranked resource than any it currently holds. A cycle would imply rank(r₁) < rank(r₂) < … < rank(r₁), which is impossible. Alternatively, acquire the complete gang atomically, accepting a different contention and implementation cost.','The argument excludes this class of circular wait. It does not prove that a task will be scheduled, that a resource will become free, or that retries are fair. A hierarchy followed by top-level code but bypassed during rollback is not a hierarchy over the whole execution.'],
 code:`# Protocol sketch; rank order is globally defined.
def acquire_next(held, requested):
    require(requested.rank > max_rank(held, default=-1))
    token = wait_and_acquire(requested)
    return held + [token]

# Both jobs take host(rank 10), then network(rank 20).
# Release in reverse order; cleanup cannot acquire lower ranks.`,
 checks:['Force both jobs to pause after their first acquisition and inspect their wait graph.','Add a cleanup callback that requests a lower-ranked resource; reject it or redesign its scope.','Separately test starvation under contention; a cycle-free graph does not establish fair service.'],boundary:'Ranks must cover every blocking resource in the dependency graph. Failures of external services and unbounded holders remain outside the deadlock argument.',
 broken:[f('Opposite first locks',['holds host','host busy / net busy','holds network'],'Both have partial progress.'),f('Each waits for other',['waits network','host ↔ network','waits host'],'The wait graph contains a cycle.'),f('No transition enabled',['blocked','circular wait','blocked'],'Neither job can release its prerequisite naturally.','danger',[2,1])],
 fixed:[f('Common order',['requests host first','host rank 10','requests host first'],'One job wins; the other waits without holding network.'),f('A advances',['holds host + net','network rank 20','waits host'],'All wait edges increase in rank.'),f('A releases; B runs',['finished','resources available','acquires in order'],'The circular-wait schedule is eliminated.','safe',[2,1])]
},
{
 id:'p14',objective:'Keep one vote per term true across crashes, not just within one process lifetime.',invariant:'A voter durably records at most one candidate for each term.',roles:['Candidate X','Shared voter','Candidate Y'],
 hints:['Two majorities intersect, but what promise does the shared voter need to keep?','Crash after replying yes and before persisting the vote. Can recovery authorize another yes?','Persist the term and selected candidate before acknowledging. Treat repeated requests for that same vote idempotently.'],
 explanation:['Quorum intersection is a mathematical fact about sets. It becomes an election safety argument only when an intersecting voter cannot support two candidates in the same term. If the voter forgets its first reply after a crash, two otherwise well-formed certificates can both appear valid.','Persist the term and vote as one durable decision before sending the acknowledgement. A retry for the same candidate and term may receive the same yes. A competing candidate in that term receives no. A higher term may reset the candidate choice only together with a durable term advance.','Distinct voters and a fixed configuration are part of the certificate’s meaning. Changing membership requires a separate quorum protocol. Even a unique elected leader per term does not prevent an older-term process from sending writes; the resources still need fencing.'],
 code:`with voter.durable_transaction():
    require(request.term >= state.term)
    if request.term > state.term:
        state.term, state.voted_for = request.term, None
    require(state.voted_for in (None, request.candidate))
    state.voted_for = request.candidate
    persist(state)
# Acknowledge only after durable commit.
return Vote(term=request.term, candidate=request.candidate)`,
 checks:['Crash before and after the persistence barrier; only durable decisions may have produced yes replies.','Repeat the same vote request and ensure the answer is stable.','Build two proposed majority certificates for the same term; the shared voter must block the conflicting one.'],boundary:'This is the fixed-membership, non-Byzantine vote-durability obligation. It is not the complete election or replicated-log protocol.',
 broken:[f('First yes sent',['has vote from S','vote only in RAM','seeking votes'],'S replies before persisting.'),f('S crashes',['certificate X possible','forgets vote','same term request'],'The restarted state allows another candidate.'),f('Second yes sent',['quorum includes S','votes twice in term','quorum includes S'],'Intersection no longer prevents two winners.','danger',[2,1])],
 fixed:[f('Persist X first',['awaits reply','term 9 → X on disk','seeking votes'],'The durable record precedes the response.'),f('S restarts',['has durable yes','loads term 9 → X','asks in term 9'],'Recovery preserves the exclusion.'),f('Reject conflicting vote',['certificate can stand','one vote retained','no from S'],'The shared member cannot support both majorities.','safe',[2,1])]
}
];
