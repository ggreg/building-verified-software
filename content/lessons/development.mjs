const f=(title,state,note,status='pending',edge=[0,1])=>({title,state,note,status,edge});
export default [
{
 id:'p40',objective:'Make a green verification job mean that the intended obligations actually ran and passed.',invariant:'Success requires all declared checks, the expected model revision, and valid verdicts—not merely process exit zero.',roles:['Model revision','CI runner','Evidence report'],
 hints:['Delete the input file. Does the runner fail, or silently check nothing?','A deliberately broken model should fail for the expected property, not for a syntax error.','Also require an ordinary successful action to be reachable. An impossible grant can make a safety theorem vacuous.'],
 explanation:['Verification has a control plane too: file selection, tool invocation, timeout handling, result parsing, and reporting. An empty test set or an unrecognized solver response can accidentally produce a green badge. A proof of an unreachable action can pass while the system does nothing useful.','Declare the required obligation IDs and model digest before execution. Parse outcomes into Proved, RefutedWithWitness, Inconclusive, and ToolError. A successful baseline run requires the exact obligation set and no inconclusive result. Keep the commands, versions, and relevant witnesses in the evidence bundle.','Add mutation controls: remove a capacity guard and require the intended safety check to find a witness. Add a cover check showing that a normal grant is reachable. These controls test the evidence pipeline’s sensitivity; they do not replace the proof or establish that every possible specification defect is detected.'],
 code:`baseline = run_and_parse(model_digest, required_checks)
require(set(baseline.ids) == set(required_checks))
require(all(r.kind == "Proved" for r in baseline))
mutant = run_and_parse(remove_capacity_guard(model), ["capacity"])
require(mutant[0].kind == "RefutedWithWitness")
require(validate_witness(mutant[0].trace))
cover = check_reachable(model, "successful_grant")
require(cover.kind == "WitnessFound")
# Timeout, missing output, or parser failure is never Proved.`,
 checks:['Delete the model file and force a timeout; both must fail evidence collection.','Remove the capacity guard; require a capacity witness rather than an unrelated tool error.','Disable all grant actions; the reachability control must fail even if safety remains true.'],boundary:'Controls demonstrate selected failure detection and nonvacuity. Tool correctness, solver assumptions, and the relevance of the specification remain separate review questions.',
 broken:[f('Input silently omitted',['model not loaded','runs zero obligations','empty report'],'A process can exit successfully without checking the intended model.'),f('Runner reads exit code',['mutant irrelevant','exit code = 0','no check IDs'],'The summary ignores coverage.'),f('False green badge',['broken revision','pipeline passes','no evidence'],'Success is disconnected from the requested property.','danger',[1,2])],
 fixed:[f('Declare obligations',['known digest','capacity + cover required','expected IDs'],'The runner knows what evidence must exist.'),f('Validate exact results',['baseline checked','mutant has witness','cover has witness'],'Different result kinds remain distinct.'),f('Accept evidence bundle',['revision bound','all controls passed','inspectable reports'],'Missing checks cannot silently count as proofs.','safe',[1,2])]
},
{
 id:'p42',objective:'Reject a “proof fix” that changes the meaning of a lookup operation.',invariant:'The candidate result satisfies the original first-match contract for every input in the original domain.',roles:['Approved contract','Candidate patch','Independent oracle'],
 hints:['A theorem saying every returned hit is valid permits returning no hit forever. What does None certify?','Use a one-element hit to reject always-miss and a repeated value to distinguish first-match from last-match.','Review changes to preconditions and theorem statements separately from changes to proof bodies.'],
 explanation:['A valid proof can establish the wrong theorem. If the old lookup contract said None means no match exists and Some(i) means i is the first match, a replacement that proves only “reported hits are valid” is weaker. Returning None for every input then satisfies the new theorem.','Keep an independent approved contract. A hit must be in bounds, equal the target, and have no earlier match. A miss must establish that the target is absent. To accept a changed contract, check that it implies the original one over the original admitted input domain; adding an exclusionary precondition can otherwise hide failing inputs.','Executable examples are useful regression witnesses, while a proof of the full contract addresses arbitrary inputs within its assumptions. Freeze the oracle and fixtures outside the patch’s convenient edit boundary. Review axioms and admitted proof placeholders as well as the theorem’s surface type.'],
 code:`def approved_lookup_contract(xs, target, result):
    if result is None:
        return all(x != target for x in xs)
    i = result
    return (0 <= i < len(xs)
            and xs[i] == target
            and all(xs[j] != target for j in range(i)))

assert not approved_lookup_contract([7], 7, None)
assert not approved_lookup_contract([7, 7], 7, 1)
assert approved_lookup_contract([7, 7], 7, 0)`,
 checks:['Use [7] with target 7 against an always-miss implementation.','Use [7, 7] against a last-match implementation.','Compare theorem types, input domains, and axiom dependencies before reviewing proof length.'],boundary:'Passing these examples is not a universal proof. The independent contract must itself match the product’s intended behavior.',
 broken:[f('Original promise',['first hit or proven absence','proof currently fails','oracle expects index 0'],'The implementation has an obligation on both result branches.'),f('Patch weakens theorem',['miss case erased','returns None always','[7] still has a hit'],'The new statement makes the counterexample disappear.'),f('Proof passes wrong contract',['original unmet','green theorem','oracle rejects None'],'Proof validity does not imply requirement preservation.','danger',[1,2])],
 fixed:[f('Freeze original contract',['hit + miss obligations','candidate under review','independent fixtures'],'The reference behavior stays outside the patch.'),f('Challenge both branches',['first occurrence required','test None and last hit','minimal witnesses'],'Small counterexamples expose weakening.'),f('Accept only implication',['original domain retained','proof targets full contract','same observable behavior'],'A repair changes the implementation or proof, not the approved promise.','safe',[1,2])]
},
{
 id:'p43',objective:'Distinguish a missing inductive invariant from a reachable ownership bug.',invariant:'A device is idle exactly when unowned, and each nonidle device has at most one holder.',roles:['Candidate invariant','Transition system','Proof obligation'],
 hints:['Induction considers every state satisfying the invariant, including states that might be unreachable. Can your invariant admit an inconsistent idle flag?','Try a take from idle=true while an owner already exists. A weak invariant may allow this artificial predecessor.','Now remove the real assignment that clears idle on take. Does the same shape become reachable from initialization?'],
 explanation:['An inductive proof asks whether every state satisfying I remains in I after each transition. If I says only “at most one holder,” it can admit a state with one holder and idle=true. A take action guarded by idle can then add another holder. The failed proof step need not be a reachable system bug.','Strengthen the invariant with the relation between idle and ownership. Show it holds initially and is preserved by take and release. Take requires no holder and clears idle as it installs the owner; release requires the matching owner and restores idle as it removes ownership. Prove the clauses together because each supports the others.','If the implementation actually forgets to clear idle, the inconsistent state is reachable after one take, and a second take can create double ownership. That is a transition defect, not something to hide with a stronger assertion. The final review also connects modeled atomic actions to real transactions and checks the proof’s dependencies.'],
 code:`I(state) = for_every_device(
    (state.idle[d] == (state.holders[d] == set()))
    and len(state.holders[d]) <= 1)

take(d, client):
    require(state.idle[d])
    atomically:
        state.idle[d] = False
        state.holders[d] = {client}
release(d, client):
    require(state.holders[d] == {client})
    atomically: state.holders[d], state.idle[d] = set(), True`,
 checks:['Ask the prover for a predecessor satisfying only the weak invariant; inspect whether it is reachable.','Explore from initialization with “clear idle” removed; require a concrete two-take violation.','Audit theorem dependencies and the adapter that maps store transactions to model actions.'],boundary:'The displayed invariant is for a deliberately small ownership model. Finite exploration, unbounded induction, and implementation refinement provide different evidence.',
 broken:[f('Weak predecessor allowed',['one-holder clause true','idle = true; holder A','predecessor may be unreachable'],'The invariant omitted a relation needed by take.'),f('Take B is enabled',['weak premise accepted','idle guard passes','successor has A and B'],'Inductiveness fails even without a reachable trace.'),f('Classify the failure',['need stronger relation','reachability not yet shown','not yet a production bug'],'A proof counterexample is not automatically an execution counterexample.','danger',[1,2])],
 fixed:[f('Add coherence clause',['idle iff unowned','initially empty and idle','initial case holds'],'The inconsistent predecessor is excluded.'),f('Preserve together',['take clears idle','one atomic ownership update','step case holds'],'The operation establishes both clauses.'),f('Audit real transitions',['release restores idle','adapter preserves atomicity','stated guarantee'],'If clear-idle is missing in reality, fix the transition rather than the theorem.','safe',[1,2])]
}
];
