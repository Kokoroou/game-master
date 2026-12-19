//! Moves: `{"action": string, "args": {name: integer, ...}}`.
//!
//! Action and argument names are interned so that a [`Move`] is `Copy` and cheap to compare,
//! which matters in random playouts and tree search.

use std::collections::BTreeSet;
use std::fmt;
use std::sync::{Mutex, OnceLock};

use serde::de::{self, MapAccess, Visitor};
use serde::ser::SerializeMap;
use serde::{Deserialize, Deserializer, Serialize, Serializer};

/// Maximum number of arguments of one action.
pub const MAX_ARGS: usize = 4;
/// Maximum length of an interned name.
pub const MAX_NAME_LEN: usize = 64;
/// Upper bound on distinct interned names per process (guards against untrusted input).
const MAX_INTERNED: usize = 16_384;

/// Action id of chance outcomes.
pub const CHANCE_ACTION: &str = "chance";
/// Argument name of chance outcomes.
pub const CHANCE_ARG: &str = "outcome";
/// Action id of the forced pass (when `turn.no_moves = "pass"`).
pub const PASS_ACTION: &str = "pass";

fn interner() -> &'static Mutex<BTreeSet<&'static str>> {
    static INTERNER: OnceLock<Mutex<BTreeSet<&'static str>>> = OnceLock::new();
    INTERNER.get_or_init(|| Mutex::new(BTreeSet::new()))
}

/// An interned identifier.
#[derive(Clone, Copy)]
pub struct Name(&'static str);

impl Name {
    /// Interns `s`. Fails if the name is too long or the interner is full.
    pub fn intern(s: &str) -> Result<Name, String> {
        if s.len() > MAX_NAME_LEN {
            return Err(format!("name longer than {MAX_NAME_LEN} bytes"));
        }
        let mut set = interner().lock().unwrap_or_else(|e| e.into_inner());
        if let Some(existing) = set.get(s) {
            return Ok(Name(existing));
        }
        if set.len() >= MAX_INTERNED {
            return Err("too many distinct names".to_string());
        }
        let leaked: &'static str = Box::leak(s.to_owned().into_boxed_str());
        set.insert(leaked);
        Ok(Name(leaked))
    }

    pub fn as_str(&self) -> &'static str {
        self.0
    }
}

impl PartialEq for Name {
    fn eq(&self, other: &Self) -> bool {
        // Interned: equal strings share one allocation.
        std::ptr::eq(self.0, other.0)
    }
}
impl Eq for Name {}

impl PartialOrd for Name {
    fn partial_cmp(&self, other: &Self) -> Option<std::cmp::Ordering> {
        Some(self.cmp(other))
    }
}
impl Ord for Name {
    fn cmp(&self, other: &Self) -> std::cmp::Ordering {
        self.0.cmp(other.0)
    }
}

impl fmt::Debug for Name {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        fmt::Debug::fmt(self.0, f)
    }
}
impl fmt::Display for Name {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.0)
    }
}

impl Serialize for Name {
    fn serialize<S: Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        s.serialize_str(self.0)
    }
}

impl<'de> Deserialize<'de> for Name {
    fn deserialize<D: Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
        let s = <std::borrow::Cow<'de, str>>::deserialize(d)?;
        Name::intern(&s).map_err(de::Error::custom)
    }
}

/// Up to [`MAX_ARGS`] named integer arguments. Equality ignores order.
#[derive(Clone, Copy)]
pub struct Args {
    len: u8,
    items: [(Name, i64); MAX_ARGS],
}

impl Args {
    pub fn empty() -> Args {
        Args {
            len: 0,
            items: [(Name(""), 0); MAX_ARGS],
        }
    }

    pub fn len(&self) -> usize {
        self.len as usize
    }

    pub fn is_empty(&self) -> bool {
        self.len == 0
    }

    pub fn iter(&self) -> impl Iterator<Item = (Name, i64)> + '_ {
        self.items[..self.len as usize].iter().copied()
    }

    pub fn get(&self, name: Name) -> Option<i64> {
        self.iter().find(|(n, _)| *n == name).map(|(_, v)| v)
    }

    /// Adds an argument; fails on duplicates or when full.
    pub fn push(&mut self, name: Name, value: i64) -> Result<(), String> {
        if self.get(name).is_some() {
            return Err(format!("duplicate argument `{name}`"));
        }
        if self.len as usize >= MAX_ARGS {
            return Err(format!("more than {MAX_ARGS} arguments"));
        }
        self.items[self.len as usize] = (name, value);
        self.len += 1;
        Ok(())
    }
}

impl PartialEq for Args {
    fn eq(&self, other: &Self) -> bool {
        self.len == other.len && self.iter().all(|(n, v)| other.get(n) == Some(v))
    }
}
impl Eq for Args {}

impl fmt::Debug for Args {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_map().entries(self.iter()).finish()
    }
}

impl Serialize for Args {
    fn serialize<S: Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        let mut map = s.serialize_map(Some(self.len()))?;
        for (n, v) in self.iter() {
            map.serialize_entry(n.as_str(), &v)?;
        }
        map.end()
    }
}

impl<'de> Deserialize<'de> for Args {
    fn deserialize<D: Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
        struct ArgsVisitor;
        impl<'de> Visitor<'de> for ArgsVisitor {
            type Value = Args;
            fn expecting(&self, f: &mut fmt::Formatter) -> fmt::Result {
                f.write_str("an object of integer arguments")
            }
            fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<Args, A::Error> {
                let mut args = Args::empty();
                while let Some((k, v)) = map.next_entry::<Name, i64>()? {
                    args.push(k, v).map_err(de::Error::custom)?;
                }
                Ok(args)
            }
        }
        d.deserialize_map(ArgsVisitor)
    }
}

/// A move. JSON: `{"action": "place", "args": {"cell": 4}}`.
#[derive(Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Move {
    pub action: Name,
    #[serde(default = "Args::empty")]
    pub args: Args,
}

impl Move {
    /// Builds a move from string names (interning them).
    pub fn new(action: &str, args: &[(&str, i64)]) -> Result<Move, String> {
        let mut a = Args::empty();
        for (n, v) in args {
            a.push(Name::intern(n)?, *v)?;
        }
        Ok(Move {
            action: Name::intern(action)?,
            args: a,
        })
    }

    /// Value of an argument by name.
    pub fn arg(&self, name: &str) -> Option<i64> {
        self.args
            .iter()
            .find(|(n, _)| n.as_str() == name)
            .map(|(_, v)| v)
    }

    pub fn to_json(&self) -> String {
        serde_json::to_string(self).expect("move serialization cannot fail")
    }
}

impl fmt::Debug for Move {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.to_json())
    }
}

impl fmt::Display for Move {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.to_json())
    }
}
