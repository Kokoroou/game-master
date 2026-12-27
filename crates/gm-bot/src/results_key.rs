//! The key under which the games of a scale are kept: results with another key are not mixed in.

use crate::heuristic::BUILTIN_BOTS;

/// Hashes of the `bot.json` files in use when the results key started to cover them. Their scales
/// keep the plain spec hash, so games already played still count. Never add or edit a line: a file
/// that differs (or a new game) gets a key of its own.
const PLAIN: &[(&str, &str)] = &[
    (
        "alquerque",
        "a6c22bf2634e98d7045a7bad9de79d8e4080de73559f2a0194118e0660c42f7b",
    ),
    (
        "bagh-chal",
        "74e6a83dab59b81fabbc337aa8fce78e12a8c5ea8897ecf393bb61d6af327033",
    ),
    (
        "breakthrough",
        "00d2cae2bda5dcb33050abc29ba4d411a69df4279a6a940ce5ff0c442342cbef",
    ),
    (
        "chess",
        "80647389aeeebd0525ccf9d07109675dc9b2dbbb088bd4bbf26850cd4748adfd",
    ),
    (
        "co-ganh",
        "4097ea73950d46c93a93a6b21928142a2e5d50f3b8aae7e85c19b77b722b3e25",
    ),
    (
        "congkak",
        "18e2ccf3db25a577507f2a882568897c9303551399cbf4f933398822b65872cf",
    ),
    (
        "dots-and-boxes",
        "cb6a14a6e952fa4f5fa19acf75f9c2ea9a8d43b8d2659ce4692c4a5ff0c23111",
    ),
    (
        "draughts",
        "09c35f917242a1d25c32901e690bfc17a65bf741d41c5235b3e74406efd57456",
    ),
    (
        "fanorona",
        "899a11731abe1f2851ba6e07c7bdb9bbf4a0bf26f372057d7040b9fcb1161e7b",
    ),
    (
        "fox-and-geese",
        "e4aa32f1436d04c7c2dc849c0408fe23f76174f0a6d7b07f58df19b38284c83a",
    ),
    (
        "fox-and-hounds",
        "5b56fa4b06578ce6fef05ff12ae47cdab26eaefb801c79047abfc3eb16b67f91",
    ),
    (
        "kalah",
        "adaf0dc0ff3893b6b3cda4e4b9fde715b14c29ca09c83f7b619780be0df00c8d",
    ),
    (
        "makruk",
        "151f026a4aab17c8d4c1461105f8247e003365335bc75761eff4f67daa35f6f8",
    ),
    (
        "nine-mens-morris",
        "eda360e42a6712b2ebe45d14e24c30e580fbecb71ff9ff247191e7bb626f3fc9",
    ),
    (
        "o-an-quan",
        "d80ec2e744366c714ca79cf922b1469d42df53081cba0a86044ac51cc38abd73",
    ),
    (
        "oware",
        "620c8c6e6e0e4467d80b785f3d1b415ca2c371789bd0d7e77e19a3c60265ee11",
    ),
    (
        "reversi",
        "ad54d5f8533ebfae9ccb682d8d00e4a24373d367d4b66edf356b684a8f580399",
    ),
    (
        "royal-game-of-ur",
        "16f969c6bf21be44364477f1b0c92cf223f1331b13a147e88687c9c353df9240",
    ),
    (
        "shatranj",
        "43d7d2366330b18c50cbe7191f3d19b16bb10cae636947d289ddb0be74d0e82f",
    ),
    (
        "tafl",
        "b4fcf48ee663813385423925e6fff867eac1cc2bbcf15afa89458403f0a0b35d",
    ),
    (
        "xiangqi",
        "cd444cf0a459b74bbc7d885fd184c755bec9661686b7aa074c67fb155a59963d",
    ),
];

/// The spec hash, or a hash of it and of the heuristic when `bot.json` is not the one in [`PLAIN`].
pub(crate) fn results_key(game: &str, spec_hash: &str) -> String {
    match BUILTIN_BOTS.iter().find(|(id, _)| *id == game) {
        Some((_, file)) => key_of(game, spec_hash, file),
        None => spec_hash.to_string(),
    }
}

fn key_of(game: &str, spec_hash: &str, bot_json: &str) -> String {
    let value = serde_json::from_str(bot_json).expect("built-in bot.json is valid JSON");
    let bot = gm_core::json_hash(&value);
    if PLAIN.contains(&(game, bot.as_str())) {
        return spec_hash.to_string();
    }
    gm_core::json_hash(&serde_json::json!([spec_hash, bot]))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn games_played_before_the_key_keep_their_spec_hash() {
        assert_eq!(results_key("chess", "abc"), "abc");
        assert_eq!(results_key("mnk", "abc"), "abc");
    }

    #[test]
    fn another_heuristic_gets_another_key() {
        let changed = key_of("chess", "abc", r#"{"changed": true}"#);
        assert_ne!(changed, "abc");
        assert_eq!(changed.len(), 64);
        assert_eq!(key_of("tic", "abc", "{}"), key_of("tac", "abc", "{}"));
    }
}
