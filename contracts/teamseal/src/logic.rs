use alloc::{borrow::ToOwned, collections::BTreeSet, string::String, vec::Vec};
use serde::{de::DeserializeOwned, Deserialize, Serialize};
use sha2::{Digest, Sha256};

#[cfg(test)]
#[path = "tests.rs"]
mod tests;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Error {
    Unauthorized,
    InvalidInput,
    Storage,
}

#[cfg(target_arch = "wasm32")]
impl Error {
    pub(crate) fn message(self) -> &'static str {
        match self {
            Self::Unauthorized => "unauthorized",
            Self::InvalidInput => "invalid input",
            Self::Storage => "storage unavailable",
        }
    }
}

#[derive(Clone, Copy)]
pub(crate) enum Operation {
    Seal,
    Check,
    Reveal,
}

pub(crate) struct Caller<'a> {
    pub subject: Option<&'a [u8]>,
    pub authenticated: Option<&'a [u8]>,
    pub delegated: bool,
}

pub(crate) trait Store {
    fn get(&self, key: &[u8]) -> Result<Option<Vec<u8>>, Error>;
    fn put(&mut self, key: &[u8], value: &[u8]) -> Result<(), Error>;
    fn delete(&mut self, key: &[u8]) -> Result<(), Error>;
}

type Did = [u8; 20];
type Revision = [u8; 32];
const MAX_INPUT_BYTES: usize = 8192;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct CheckInput {
    peer_did: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct RevealInput {
    peer_did: String,
    consent: bool,
}

#[derive(Deserialize, Serialize)]
struct PairConsent {
    revisions: [Revision; 2],
    allowed: [bool; 2],
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Profile {
    role: String,
    skills: BTreeSet<String>,
    timezone_minutes: i16,
    languages: BTreeSet<String>,
    contact: String,
}

// Decode arrays without deduplication first, so limits apply to submitted items.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct ProfileInput {
    role: String,
    skills: Vec<String>,
    timezone_minutes: i16,
    languages: Vec<String>,
    contact: String,
}

#[derive(Deserialize, Serialize)]
struct SealedProfile {
    revision: Revision,
    profile: Profile,
}

fn text(value: &str, max: usize) -> Result<&str, Error> {
    let trimmed = value.trim();
    if trimmed.is_empty() || value.len() > max || value.chars().any(char::is_control) {
        return Err(Error::InvalidInput);
    }
    Ok(trimmed)
}

fn tags(items: Vec<String>, max_items: usize) -> Result<BTreeSet<String>, Error> {
    if items.len() > max_items {
        return Err(Error::InvalidInput);
    }
    items
        .iter()
        .map(|item| Ok(text(item, 64)?.to_lowercase()))
        .collect()
}

fn parse_profile(input: &[u8]) -> Result<Profile, Error> {
    let input: ProfileInput = parse(input)?;
    if !(-720..=840).contains(&input.timezone_minutes) {
        return Err(Error::InvalidInput);
    }
    Ok(Profile {
        role: text(&input.role, 96)?.to_lowercase(),
        skills: tags(input.skills, 32)?,
        timezone_minutes: input.timezone_minutes,
        languages: tags(input.languages, 16)?,
        contact: text(&input.contact, 512)?.to_owned(),
    })
}

fn parse<T: DeserializeOwned>(input: &[u8]) -> Result<T, Error> {
    serde_json::from_slice(input).map_err(|_| Error::InvalidInput)
}

fn encode<T: Serialize>(value: &T) -> Result<Vec<u8>, Error> {
    serde_json::to_vec(value).map_err(|_| Error::Storage)
}

fn read<T: DeserializeOwned>(store: &impl Store, key: &[u8]) -> Result<Option<T>, Error> {
    store
        .get(key)?
        .map(|data| serde_json::from_slice(&data).map_err(|_| Error::Storage))
        .transpose()
}

fn profile_key(did: Did) -> Vec<u8> {
    [b"p:".as_slice(), &did].concat()
}

fn peer_did(value: &str, subject: Did) -> Result<Did, Error> {
    let hex = value.strip_prefix("did:t3n:").ok_or(Error::InvalidInput)?;
    if hex.len() != 40 || !hex.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f')) {
        return Err(Error::InvalidInput);
    }
    let mut peer = [0; 20];
    hex::decode_to_slice(hex, &mut peer).map_err(|_| Error::InvalidInput)?;
    if peer == subject {
        return Err(Error::InvalidInput);
    }
    Ok(peer)
}

fn seal(store: &mut impl Store, subject: Did, input: &[u8]) -> Result<Vec<u8>, Error> {
    let profile = parse_profile(input)?;
    let key = profile_key(subject);
    let previous = read::<SealedProfile>(store, &key)?;
    // Hash the previous revision and normalized content so even an identical
    // reseal invalidates existing consent and a different concurrent draft
    // cannot reuse the same revision. The revision never leaves the map.
    let mut digest = Sha256::new();
    digest.update(b"teamseal/profile/v1\0");
    digest.update(subject);
    digest.update(previous.map_or([0; 32], |entry| entry.revision));
    digest.update(encode(&profile)?);
    let revision = digest.finalize().into();
    let entry = SealedProfile { revision, profile };
    store.put(&key, &encode(&entry)?)?;
    encode(&serde_json::json!({"sealed": true}))
}

fn score(a: &Profile, b: &Profile) -> usize {
    let role = if a.role == b.role { 20 } else { 0 };
    let common = a.skills.intersection(&b.skills).count();
    let union = a.skills.len() + b.skills.len() - common;
    let skills = (40 * common).checked_div(union).unwrap_or(0);
    let languages = if a.languages.is_disjoint(&b.languages) {
        0
    } else {
        25
    };
    let timezone = match a.timezone_minutes.abs_diff(b.timezone_minutes) {
        0..=120 => 15,
        121..=240 => 8,
        _ => 0,
    };
    role + skills + languages + timezone
}

fn participants(
    store: &impl Store,
    subject: Did,
    peer: Did,
) -> Result<Option<(SealedProfile, SealedProfile)>, Error> {
    let Some(own) = read(store, &profile_key(subject))? else {
        return Ok(None);
    };
    Ok(read(store, &profile_key(peer))?.map(|other| (own, other)))
}

fn check(store: &impl Store, subject: Did, input: &[u8]) -> Result<Vec<u8>, Error> {
    let args: CheckInput = parse(input)?;
    let peer = peer_did(&args.peer_did, subject)?;
    let score = participants(store, subject, peer)?
        .map_or(0, |(own, peer)| score(&own.profile, &peer.profile));
    encode(&serde_json::json!({"score": score, "matched": score >= 70}))
}

fn reveal(store: &mut impl Store, subject: Did, input: &[u8]) -> Result<Vec<u8>, Error> {
    let args: RevealInput = parse(input)?;
    let peer = peer_did(&args.peer_did, subject)?;
    // One row per pair, shared by both directions, so a concurrent consent
    // or revoke by either member conflicts on the same transactional KV key.
    let (ordered, me) = if subject < peer {
        ([subject, peer], 0)
    } else {
        ([peer, subject], 1)
    };
    let key = [b"c:".as_slice(), &ordered[0], &ordered[1]].concat();
    let previous = read::<PairConsent>(store, &key)?;
    let no_contact = serde_json::json!({"revealed": false});
    if !args.consent {
        if let Some(mut row) = previous {
            row.allowed[me] = false;
            if row.allowed[1 - me] {
                store.put(&key, &encode(&row)?)?;
            } else {
                store.delete(&key)?;
            }
        }
        return encode(&no_contact);
    }

    let Some((own, other)) = participants(store, subject, peer)? else {
        return encode(&no_contact);
    };
    let revisions = if me == 0 {
        [own.revision, other.revision]
    } else {
        [other.revision, own.revision]
    };
    let mut row = previous
        .filter(|row| row.revisions == revisions)
        .unwrap_or(PairConsent {
            revisions,
            allowed: [false; 2],
        });
    row.allowed[me] = true;
    store.put(&key, &encode(&row)?)?;
    if row.allowed[1 - me] {
        encode(&serde_json::json!({"revealed": true, "contact": other.profile.contact}))
    } else {
        encode(&no_contact)
    }
}

pub(crate) fn run(
    store: &mut impl Store,
    caller: Caller<'_>,
    op: Operation,
    input: Option<&[u8]>,
) -> Result<Vec<u8>, Error> {
    let subject: Did = caller
        .subject
        .and_then(|raw| raw.try_into().ok())
        .ok_or(Error::Unauthorized)?;
    let authenticated: Did = caller
        .authenticated
        .and_then(|raw| raw.try_into().ok())
        .ok_or(Error::Unauthorized)?;
    if caller.delegated != (subject != authenticated)
        || (caller.delegated && !matches!(op, Operation::Check))
    {
        return Err(Error::Unauthorized);
    }
    let input = input
        .filter(|raw| raw.len() <= MAX_INPUT_BYTES)
        .ok_or(Error::InvalidInput)?;
    match op {
        Operation::Seal => seal(store, subject, input),
        Operation::Check => check(store, subject, input),
        Operation::Reveal => reveal(store, subject, input),
    }
}
