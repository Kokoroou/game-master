//! Random playouts (level-0 bot), used by simulation, benchmarks and tests.

use rand_chacha::ChaCha8Rng;
use rand_core::{Rng, SeedableRng};

use crate::error::RuleError;
use crate::game::Game;
use crate::moves::Move;
use crate::state::State;

/// Uniform index in `0..n` from a 64-bit draw (multiply-shift; integer-only and portable).
pub fn uniform_index(rng: &mut ChaCha8Rng, n: usize) -> usize {
    ((rng.next_u64() as u128 * n as u128) >> 64) as usize
}

/// RNG for players' random choices; independent of the game's chance stream.
pub fn bot_rng(seed: u64) -> ChaCha8Rng {
    let mut rng = ChaCha8Rng::seed_from_u64(seed);
    rng.set_stream(1);
    rng
}

/// Plays one game where every player picks uniformly among legal moves and chance nodes follow
/// the game seed. Returns the final state and all moves (chance outcomes included).
pub fn random_playout(
    game: &Game,
    seed: u64,
    players: u8,
) -> Result<(State, Vec<Move>), RuleError> {
    let mut state = State::new(game, seed, players)?;
    let mut rng = bot_rng(seed);
    let mut moves = Vec::new();
    while !state.is_terminal() {
        let mv = if state.is_chance_node() {
            state.sample_chance().expect("chance node")
        } else {
            let legal = state.legal_moves();
            legal[uniform_index(&mut rng, legal.len())]
        };
        state.apply_in_place(&mv)?;
        moves.push(mv);
    }
    Ok((state, moves))
}
