const f=(title,state,note,status='pending',edge=[0,1])=>({title,state,note,status,edge});
export default [
{
 id:'p4',objective:'Allow repeated delivery and computation while accepting one output for each logical task.',invariant:'At most one durable publication is accepted for a task incarnation.',roles:['Worker A','Output store','Worker B'],
 hints:['Which event matters: delivery, computation, acknowledgement, or publication? These counts need not be equal.','A visibility timeout makes another delivery possible. It does not revoke already-running computation.','Put uniqueness at the output sink using a stable task identity, then make recovery query that decision.'],
 explanation:['A timeout cannot establish whether the first worker is dead, slow, or already finished. Therefore a second delivery may overlap the first. Preventing all duplicate computation is a stronger requirement than making the externally visible effect unique.','Give the task an incarnation and publish under a unique key for that incarnation. Workers can produce temporary candidates independently; a conditional insert selects the accepted output. A losing worker reads the winner’s record and acknowledges according to the queue contract. If conflicting outputs are possible, define first-writer-wins or reject the conflict explicitly.','The uniqueness proof is about the sink’s accepted publications. A receipt tied to one delivery remains useful for acknowledgement, but it is not an authorization to overwrite the winner. If publication triggers another external action, that action needs its own idempotency boundary.'],
 code:`candidate = compute(task.payload)
result = output_store.put_if_absent(
    key=(task.id, task.incarnation),
    value=immutable_digest(candidate))
if result.inserted:
    accepted = result.value
else:
    accepted = output_store.get(task.id, task.incarnation)
acknowledge(this_delivery_receipt)
return accepted`,
 checks:['Expire A’s visibility, let B publish, then resume A. There must be one accepted output.','Crash after publication and before acknowledgement; redelivery must recover the same output.','Reuse the human-readable task name with a new incarnation; the old output must not satisfy the new task.'],boundary:'Assumes an atomic unique publication key. This permits duplicate computation and temporary outputs; it does not provide exactly-once execution.',
 broken:[f('A starts',['computing J','no output','idle'],'The delivery timer runs independently.'),f('Timeout redelivers',['still computing','no output','computing J'],'Two computations are now allowed.'),f('Both publish',['published A','two accepted effects','published B'],'A queue receipt did not coordinate the output sink.','danger',[2,1])],
 fixed:[f('Two attempts compute',['candidate A','unique key J/1','candidate B'],'Both target the same logical publication key.'),f('B publishes first',['still computing','J/1 → digest B','accepted'],'The sink creates one durable winner.', 'pending',[2,1]),f('A discovers winner',['returns digest B','J/1 unchanged','completed'],'The second insert cannot create another effect.','safe')]
},
{
 id:'p9',objective:'Retry an uncertain operation without accidentally creating a second logical operation.',invariant:'One logical key binds one canonical payload and one durable result within the supported deduplication scope.',roles:['Client retry','Operation ledger','Created resource'],
 hints:['Keep the logical request ID constant across attempts. A new UUID on every retry defeats deduplication.','Reuse the same key with a different payload. Should the service replay, overwrite, or reject?','What survives after the deduplication record expires? A permanent guarantee needs a permanent business identity.'],
 explanation:['A lost reply is ambiguous: the operation may have committed. Retrying with a new key converts uncertainty into a new request and can create a second resource. A stable logical identity lets the server answer the original question again.','Atomically bind the key to a canonical payload digest and stored result. A matching retry replays that result; a conflicting digest is rejected. Do not implement this as an in-memory “seen” check before the effect, because concurrent calls and crashes can split the two steps.','Retention is part of the contract. Once a deduplication record is discarded, the server may be unable to distinguish an old retry from a new request. A client that needs a longer horizon must use a durable business-level uniqueness key or reconcile the existing resource before retrying.'],
 code:`with store.transaction():
    prior = results.get((account, operation, key))
    if prior:
        require(prior.digest == canonical_digest(payload))
        return prior.result
    result = create_effect_in_this_transaction(payload)
    results.insert(key, canonical_digest(payload), result)
return result
# External effects require their own idempotent protocol.`,
 checks:['Commit, drop the reply, and retry the original key; return the same resource ID.','Race identical keys with different payloads; accept one binding and reject the conflict.','Expire the dedup record and document the remaining business-level duplicate defense.'],boundary:'The local sketch assumes the effect and result share a transaction. Provider-specific retention windows and parameter rules must be read from the actual API contract.',
 broken:[f('First attempt commits',['key K1','K1 → resource R1','R1 exists'],'The success reply is lost.'),f('Client makes new key',['retry with K2','no K2 record','R1 remains'],'Transport retry is mistaken for new intent.'),f('Second effect created',['receives R2','K2 → resource R2','R1 and R2'],'Two logical identities permit two effects.','danger')],
 fixed:[f('First attempt commits',['key K','K → digest / R1','R1 exists'],'The result is durable even if the reply is lost.'),f('Client retries same key',['same digest','K already bound','R1 exists'],'The server validates payload equality.'),f('Replay original result',['receives R1','no new effect','only R1'],'The retry resolves uncertainty without repeating the effect.','safe')]
},
{
 id:'p38',objective:'Recover a crash at every publication boundary without exposing incomplete or duplicate job output.',invariant:'A visible job manifest names a complete immutable output set and has one accepted publication identity.',roles:['Attempt A','Manifest pointer','Recovery attempt'],
 hints:['Separate writing data objects from publishing the pointer readers follow. Which one is the visible commit?','Crash after the pointer commit but before job acknowledgement. Recovery must discover success, not recompute it as a new effect.','Use a job-version identity in the publication key. Temporary object names can be attempt-specific.'],
 explanation:['A job can leave many legitimate intermediate artifacts: an empty temporary prefix, complete data without a manifest, a published manifest without an acknowledgement, or a fully acknowledged result. The recovery policy should map each state to a safe next action.','Write immutable, attempt-scoped objects first and validate their completeness. Publish a manifest through a conditional create under the stable job-version key. Only that pointer is visible to readers. Losing attempts may leave garbage, but they cannot replace the accepted manifest.','On restart, first read the publication record. If it exists, verify and return it. If it does not, an attempt may complete its candidate and compete to publish. Garbage collection must avoid deleting objects referenced by any retained manifest, including those created by another attempt.'],
 code:`key = (dataset_id, job_version)
if manifest_store.exists(key):
    return manifest_store.read(key)
objects = write_immutable_parts(attempt_id, inputs)
require(all_expected_parts_verified(objects))
manifest = immutable_manifest(objects)
winner = manifest_store.create_if_absent(key, manifest)
return winner  # existing winner is also a successful recovery
# Acknowledge the job only after this durable decision.`,
 checks:['Inject a crash before data, after data, after pointer commit, and before acknowledgement.','Run two attempts with distinct temporary prefixes and require one accepted manifest.','Garbage-collect losing candidates while checking that every published object remains readable.'],boundary:'The object store must provide the durability and visibility required by readers. “One manifest” does not automatically make downstream notifications unique.',
 broken:[f('A writes partial data',['2 of 3 parts','points to mutable prefix','not running'],'Readers can observe an incomplete result.'),f('A crashes',['stopped','partial pointer visible','restarts job'],'Recovery has no stable commit record.'),f('Recovery republishes',['old artifacts remain','two conflicting outputs','new attempt succeeds'],'A completion counter cannot repair publication semantics.','danger',[2,1])],
 fixed:[f('Stage complete candidate',['3 verified parts','no visible pointer','may also compute'],'Partial artifacts are not reader-visible.'),f('Publish once; lose reply',['committed then crashed','job/v1 → manifest A','starts recovery'],'The pointer is the durable commit decision.'),f('Recover committed result',['stopped','same pointer','returns manifest A'],'Recovery queries before creating a new publication.','safe',[2,1])]
},
{
 id:'p41',objective:'Give cancellation a precise outcome when it races with job claiming.',invariant:'After successful cancellation, no claim is accepted for that job incarnation.',roles:['Cancel handler','Job row','Claim handler'],
 hints:['“No job runs twice” still permits a cancelled job to run once. Add the new customer-visible property explicitly.','Race two handlers that both read Waiting. Local phase checks do not serialize their writes.','Make both operations conditional transitions from Waiting. If claim won, return a distinct “too late / stop requested” result.'],
 explanation:['Cancellation changes the specification, not merely the state enum. A user who receives “cancelled” expects a guarantee about future work. Returning that word when the job was already claimed silently weakens the contract.','Use atomic conditional transitions Waiting → Cancelled and Waiting → Claimed. Whichever commits first wins. If cancellation wins, a later claim cannot match Waiting. If claim wins, cancellation returns TooLate or a separate cooperative-stop outcome. Neither is equivalent to successful pre-start cancellation.','Bind operations to a job incarnation so cancellation of an old job name cannot cancel a new job. The reference observer must keep cancelled states in its history; erasing them before validation discards the evidence needed to test the promise.'],
 code:`def cancel(job_id, incarnation):
    if compare_and_set(job_id, incarnation, "Waiting", "Cancelled"):
        return Cancelled()
    state = read(job_id, incarnation)
    if state == "Cancelled": return Cancelled()  # idempotent retry
    return TooLateOrNotFound()

def claim(job_id, incarnation):
    return compare_and_set(job_id, incarnation, "Waiting", "Claimed")`,
 checks:['Force both handlers to read Waiting; test both commit orders and inspect their returned outcomes.','Repeat successful cancellation and ensure it never revives the job.','Cancel an old incarnation after reusing its display name; the new job must survive.'],boundary:'A cooperative stop after claim needs a separate protocol. This sketch promises only that successful pre-start cancellation prevents subsequent claims.',
 broken:[f('Both read Waiting',['plans Cancelled','Waiting','plans Claimed'],'Both local checks pass.'),f('Cancel acknowledges',['“cancelled”','Cancelled','stale plan ready'],'The caller now relies on the promise.'),f('Claim overwrites',['promise broken','Claimed','work starts'],'A local phase enum did not protect the shared transition.','danger',[2,1])],
 fixed:[f('Both attempt CAS',['Waiting → Cancelled','Waiting','Waiting → Claimed'],'Both compete at the same atomic row.'),f('Cancel wins',['“cancelled”','Cancelled','CAS loses'],'Only one transition can consume Waiting.'),f('Claim rejected',['promise holds','Cancelled','no start'],'The terminal state cannot be overwritten by a stale plan.','safe',[2,1])]
},
{
 id:'p13',objective:'Commit an input position with its output, and identify effects outside that transaction.',invariant:'A committed input offset has its corresponding visible output; each downstream effect has a stable deduplication identity.',roles:['Processor','Transactional log','Webhook sink'],
 hints:['Write the participant list of the transaction. Is the webhook actually in that list?','Crash after output but before offset commit, then after transaction commit but before webhook acknowledgement.','Use a transactional outbox intent and an idempotent receiver for the external effect. Retry delivery until acknowledged.'],
 explanation:['A processing transaction can group records and consumer offsets inside its supported system boundary. It does not automatically include an arbitrary HTTP service. Saying “the processor is transactional” without naming the participants makes the strongest claimed guarantee ambiguous.','Inside the transaction, produce the output, record the next input offset, and write an outbox intent for the webhook. Observers must use the isolation required to hide aborted transactional records. An independent dispatcher delivers committed intents and can retry after crashes.','The webhook receiver deduplicates using the outbox identity. If it performs the effect and loses its reply, the dispatcher retries the same identity and recovers the same result. Without a participating receiver, an outbox supplies reliable attempts but cannot by itself prove at-most-once effects.'],
 code:`with log.transaction():
    produce(output_topic, transform(input_record))
    produce(outbox_topic, Intent(id=input_identity, payload=webhook))
    commit_consumer_offset(partition, next_offset)
# Dispatcher reads committed intents only.
for intent in committed_outbox:
    reply = sink.apply_idempotently(intent.id, intent.payload)
    if reply.confirmed:
        mark_delivery_complete(intent.id)`,
 checks:['Abort after producing output but before commit; a committed-isolation reader must not see it.','Lose the webhook reply after its effect; redelivery must use the same intent ID.','Disable receiver deduplication deliberately and show the resulting duplicate external effect.'],boundary:'This is a protocol sketch with an explicit transactional log and idempotent sink. It is not a claim that arbitrary Kafka and HTTP operations share one transaction.',
 broken:[f('Log transaction commits',['offset advanced','output visible','no webhook yet'],'The webhook is outside the log transaction.'),f('Webhook executes',['reply lost','commit retained','effect applied'],'The dispatcher cannot see whether the effect happened.'),f('Retry repeats effect',['retry without stable key','unchanged','two effects'],'Transactional offsets did not protect the external sink.','danger',[0,2])],
 fixed:[f('Commit output and intent',['offset advanced','output + intent T','not yet delivered'],'The outbox intent survives processor crashes.'),f('Deliver T; lose reply',['retry remains pending','T retained','T applied once'],'The sink durably binds T to its result.'),f('Redeliver T',['gets stored result','mark delivered','same effect'],'Retries are safe because the receiver participates.','safe',[0,2])]
}
];
