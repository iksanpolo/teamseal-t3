use super::*;
use serde_json::{json, Value};
use std::collections::BTreeMap;

const ALICE: [u8; 20] = [0xaa; 20];
const BOB: [u8; 20] = [0xbb; 20];
const AGENT: [u8; 20] = [0xcc; 20];

#[derive(Default)]
struct Memory(BTreeMap<Vec<u8>, Vec<u8>>);

impl Store for Memory {
    fn get(&self, key: &[u8]) -> Result<Option<Vec<u8>>, Error> {
        Ok(self.0.get(key).cloned())
    }
    fn put(&mut self, key: &[u8], value: &[u8]) -> Result<(), Error> {
        self.0.insert(key.to_vec(), value.to_vec());
        Ok(())
    }
    fn delete(&mut self, key: &[u8]) -> Result<(), Error> {
        self.0.remove(key);
        Ok(())
    }
}

fn direct(who: &[u8]) -> Caller<'_> {
    Caller {
        subject: Some(who),
        authenticated: Some(who),
        delegated: false,
    }
}

fn agent_for(who: &[u8]) -> Caller<'_> {
    Caller {
        subject: Some(who),
        authenticated: Some(&AGENT),
        delegated: true,
    }
}

fn profile(contact: &str) -> Value {
    json!({"role":"Developer", "skills":["Rust", "Testing"], "timezone_minutes":60,
           "languages":["en"], "contact":contact})
}

fn request<S: Store>(s: &mut S, c: Caller<'_>, op: Operation, v: Value) -> Result<Value, Error> {
    run(s, c, op, Some(v.to_string().as_bytes()))
        .map(|bytes| serde_json::from_slice(&bytes).unwrap())
}

#[test]
fn self_seals_without_echoing_private_profile() {
    let mut s = Memory::default();
    let input = profile("private@example.test");
    assert_eq!(
        request(&mut s, direct(&ALICE), Operation::Seal, input.clone()),
        Ok(json!({"sealed":true}))
    );
    assert_eq!(s.0.len(), 1);
    assert!(s.0.keys().next().unwrap().ends_with(&ALICE));
    assert_eq!(
        request(&mut s, agent_for(&BOB), Operation::Seal, input),
        Err(Error::Unauthorized)
    );
    assert_eq!(s.0.len(), 1);
}

fn did(raw: &[u8]) -> String {
    format!("did:t3n:{}", hex::encode(raw))
}

fn seal_both(s: &mut Memory) {
    request(
        s,
        direct(&ALICE),
        Operation::Seal,
        profile("alice@example.test"),
    )
    .unwrap();
    request(
        s,
        direct(&BOB),
        Operation::Seal,
        profile("bob@example.test"),
    )
    .unwrap();
}

#[test]
fn check_requires_both_seals_and_uses_delegated_subject() {
    let mut s = Memory::default();
    let check = json!({"peer_did": did(&BOB)});
    request(
        &mut s,
        direct(&BOB),
        Operation::Seal,
        profile("bob@example.test"),
    )
    .unwrap();
    request(
        &mut s,
        direct(&AGENT),
        Operation::Seal,
        profile("agent@example.test"),
    )
    .unwrap();
    assert_eq!(
        request(&mut s, agent_for(&ALICE), Operation::Check, check.clone()),
        Ok(json!({"score":0,"matched":false}))
    );
    request(
        &mut s,
        direct(&ALICE),
        Operation::Seal,
        profile("alice@example.test"),
    )
    .unwrap();
    assert_eq!(
        request(&mut s, agent_for(&ALICE), Operation::Check, check),
        Ok(json!({"score":100,"matched":true}))
    );
    assert_eq!(
        request(
            &mut s,
            agent_for(&ALICE),
            Operation::Check,
            json!({"peer_did":did(&[0xdd;20])})
        ),
        Ok(json!({"score":0,"matched":false}))
    );
    assert_eq!(s.0.len(), 3);
}

#[test]
fn check_scores_normalized_profiles_symmetrically() {
    let mut s = Memory::default();
    seal_both(&mut s);
    let bob = json!({"role":" Developer ","skills":[" rUsT ","RUST","Design"],"timezone_minutes":240,"languages":["EN"],"contact":"secret"});
    request(&mut s, direct(&BOB), Operation::Seal, bob).unwrap();
    let expected = Ok(json!({"score":66,"matched":false})); // 20 + floor(40/3) + 8 + 25
    assert_eq!(
        request(
            &mut s,
            direct(&ALICE),
            Operation::Check,
            json!({"peer_did":did(&BOB)})
        ),
        expected
    );
    assert_eq!(
        request(
            &mut s,
            direct(&BOB),
            Operation::Check,
            json!({"peer_did":did(&ALICE)})
        ),
        expected
    );
}

#[test]
fn check_rejects_self_malformed_dids_and_subject_overrides_without_echoing() {
    let mut s = Memory::default();
    for input in [
        json!({"peer_did":did(&ALICE)}),
        json!({"peer_did":"secret@example.test"}),
        json!({"peer_did":format!("did:t3n:{}", hex::encode_upper(BOB))}),
        json!({"peer_did":did(&BOB), "subject":did(&AGENT)}),
    ] {
        assert_eq!(
            request(&mut s, agent_for(&ALICE), Operation::Check, input),
            Err(Error::InvalidInput)
        );
    }
}

fn reveal_args(peer: &[u8], consent: bool) -> Value {
    json!({"peer_did":did(peer), "consent":consent})
}

fn reveal(s: &mut Memory, who: &[u8], peer: &[u8], consent: bool) -> Value {
    request(
        s,
        direct(who),
        Operation::Reveal,
        reveal_args(peer, consent),
    )
    .unwrap()
}

#[test]
fn reveal_returns_only_other_contact_after_reciprocal_self_consent() {
    let mut s = Memory::default();
    seal_both(&mut s);
    assert_eq!(
        reveal(&mut s, &ALICE, &BOB, true),
        json!({"revealed":false})
    );
    assert_eq!(
        request(
            &mut s,
            agent_for(&BOB),
            Operation::Reveal,
            reveal_args(&ALICE, true)
        ),
        Err(Error::Unauthorized)
    );
    assert_eq!(
        reveal(&mut s, &ALICE, &BOB, true),
        json!({"revealed":false})
    );
    assert_eq!(
        reveal(&mut s, &BOB, &ALICE, true),
        json!({"revealed":true,"contact":"alice@example.test"})
    );
    assert_eq!(
        reveal(&mut s, &ALICE, &BOB, true),
        json!({"revealed":true,"contact":"bob@example.test"})
    );
}

#[test]
fn reveal_revoke_removes_only_callers_consent() {
    let mut s = Memory::default();
    seal_both(&mut s);
    reveal(&mut s, &ALICE, &BOB, true);
    reveal(&mut s, &BOB, &ALICE, true);
    assert_eq!(
        reveal(&mut s, &ALICE, &BOB, false),
        json!({"revealed":false})
    );
    assert_eq!(
        reveal(&mut s, &BOB, &ALICE, true),
        json!({"revealed":false})
    );
    assert_eq!(
        reveal(&mut s, &ALICE, &BOB, true),
        json!({"revealed":true,"contact":"bob@example.test"})
    );
}

#[test]
fn reveal_reseal_requires_reconfirmation_from_both_even_if_unchanged() {
    let mut s = Memory::default();
    seal_both(&mut s);
    reveal(&mut s, &ALICE, &BOB, true);
    reveal(&mut s, &BOB, &ALICE, true);
    request(
        &mut s,
        direct(&ALICE),
        Operation::Seal,
        profile("alice-new@example.test"),
    )
    .unwrap();
    assert_eq!(
        reveal(&mut s, &BOB, &ALICE, true),
        json!({"revealed":false})
    );
    request(
        &mut s,
        direct(&BOB),
        Operation::Seal,
        profile("bob@example.test"),
    )
    .unwrap();
    assert_eq!(
        reveal(&mut s, &ALICE, &BOB, true),
        json!({"revealed":false})
    );
    assert_eq!(
        reveal(&mut s, &BOB, &ALICE, true),
        json!({"revealed":true,"contact":"alice-new@example.test"})
    );
}

#[test]
fn reveal_never_carries_preseal_consent_forward() {
    let mut s = Memory::default();
    request(
        &mut s,
        direct(&ALICE),
        Operation::Seal,
        profile("alice@example.test"),
    )
    .unwrap();
    assert_eq!(
        reveal(&mut s, &ALICE, &BOB, true),
        json!({"revealed":false})
    );
    assert_eq!(s.0.len(), 1);
    request(
        &mut s,
        direct(&BOB),
        Operation::Seal,
        profile("bob@example.test"),
    )
    .unwrap();
    assert_eq!(
        reveal(&mut s, &BOB, &ALICE, true),
        json!({"revealed":false})
    );
    assert_eq!(
        request(
            &mut s,
            direct(&ALICE),
            Operation::Reveal,
            reveal_args(&ALICE, true)
        ),
        Err(Error::InvalidInput)
    );
}
