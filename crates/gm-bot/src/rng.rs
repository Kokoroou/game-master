//! Seed derivation and integer-only sampling.
//!
//! Every random choice of a bot comes from `ChaCha8Rng` on a stream that the engine does not use
//! (the game's chance stream is stream 0, `gm_core::playout::bot_rng` is stream 1).

use gm_core::{Move, State};
use rand_chacha::ChaCha8Rng;
use rand_core::{Rng, SeedableRng};

/// ChaCha stream of [`crate::RandomBot`].
pub const STREAM_RANDOM: u64 = 2;
/// ChaCha stream of [`crate::MctsBot`].
pub const STREAM_MCTS: u64 = 3;
pub const STREAM_THEORY: u64 = 4;
/// ChaCha stream of [`crate::GreedyBot`].
pub const STREAM_GREEDY: u64 = 5;
/// ChaCha stream of [`crate::AlphaBetaBot`].
pub const STREAM_ALPHABETA: u64 = 6;
/// ChaCha stream of [`crate::ExpectiminimaxBot`].
pub const STREAM_EXPECTIMINIMAX: u64 = 7;
/// ChaCha stream of [`crate::RetroBot`].
pub const STREAM_RETRO: u64 = 8;

/// SplitMix64 finaliser: a bijective mix of 64 bits (pure integer arithmetic).
pub fn mix64(mut z: u64) -> u64 {
    z = z.wrapping_add(0x9e37_79b9_7f4a_7c15);
    z = (z ^ (z >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
    z = (z ^ (z >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
    z ^ (z >> 31)
}

/// Derives a child seed from `seed` and an index (game number, seat, ...).
pub fn derive(seed: u64, index: u64) -> u64 {
    mix64(seed ^ mix64(index.wrapping_add(0x5851_f42d_4c95_7f2d)))
}

/// RNG for one decision of a bot: depends only on the bot seed, the stream and the position
/// (move count and seat), never on earlier calls.
pub fn decision_rng(seed: u64, stream: u64, state: &State) -> ChaCha8Rng {
    let pos = (state.move_count() as u64) << 8 | state.current_player().unwrap_or(0xff) as u64;
    let mut rng = ChaCha8Rng::seed_from_u64(derive(seed, pos));
    rng.set_stream(stream);
    rng
}

/// Uniform index in `0..n` (multiply-shift, integer-only; `n > 0`).
pub fn uniform_index(rng: &mut ChaCha8Rng, n: usize) -> usize {
    ((rng.next_u64() as u128 * n as u128) >> 64) as usize
}

/// Index drawn with probability proportional to `weights` (total > 0), integer-only.
pub fn weighted_index(rng: &mut ChaCha8Rng, weights: &[u32]) -> usize {
    let total: u64 = weights.iter().map(|&w| w as u64).sum();
    let mut pick = ((rng.next_u64() as u128 * total as u128) >> 64) as u64;
    for (i, &w) in weights.iter().enumerate() {
        if pick < w as u64 {
            return i;
        }
        pick -= w as u64;
    }
    unreachable!("pick < total weight")
}

/// A chance outcome drawn from the outcome weights with the bot's own RNG (the bot must not
/// peek at the game's chance stream).
pub fn sample_outcome(rng: &mut ChaCha8Rng, state: &State) -> Move {
    let outs = state.chance_outcomes();
    let weights: Vec<u32> = outs.iter().map(|(_, w)| *w).collect();
    outs[weighted_index(rng, &weights)].0
}
