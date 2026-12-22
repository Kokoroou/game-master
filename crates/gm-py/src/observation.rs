//! Trạng thái dưới dạng vector số nguyên có độ dài cố định, làm đầu vào cho mạng học máy.
//!
//! Độ dài và thứ tự chỉ phụ thuộc game (sau khi giải biến thể) và số người chơi. Giá trị là số thô, theo
//! ghế tuyệt đối; chuẩn hoá và đổi góc nhìn là việc của mã huấn luyện.

use gm_core::State;

/// `(tên, giá trị)` của từng phần tử, theo thứ tự cố định:
/// `current_player` (-1 khi hết ván), `phase`, `chance` (chỉ số sự kiện may rủi đang chờ, -1 = không),
/// `last_cell` (-1 = không), rồi `owner[c]` và `piece[c]` của mọi ô (-1 = trống; `piece` là chỉ số trong
/// `spec.components.pieces`), biến chung, biến theo người, mảng, và tiến độ quân đi theo đường (-1 = chưa ra).
///
/// Không gồm seed, số nước đã đi và lịch sử thế cờ (luật lặp thế): hai trạng thái có cùng vector vẫn có
/// thể khác nhau ở các phần đó.
pub fn observe(state: &State) -> Vec<(String, i64)> {
    let snap = state.snapshot();
    let spec = state.game().spec();
    let index = |found: Option<usize>| found.map_or(-1, |i| i as i64);
    let mut out = vec![
        (
            "current_player".to_string(),
            snap.current_player.map_or(-1, i64::from),
        ),
        (
            "phase".to_string(),
            index(spec.turn.phases.iter().position(|p| p.id == snap.phase)),
        ),
        (
            "chance".to_string(),
            index(
                snap.chance
                    .as_ref()
                    .and_then(|c| spec.chance.iter().position(|e| &e.id == c)),
            ),
        ),
        (
            "last_cell".to_string(),
            snap.last_cell.map_or(-1, i64::from),
        ),
    ];
    let cells = &snap.board.cells;
    for (i, c) in cells.iter().enumerate() {
        out.push((
            format!("owner[{i}]"),
            c.as_ref().map_or(-1, |c| i64::from(c.owner)),
        ));
    }
    for (i, c) in cells.iter().enumerate() {
        out.push((
            format!("piece[{i}]"),
            index(
                c.as_ref()
                    .and_then(|c| spec.components.pieces.iter().position(|p| p.id == c.piece)),
            ),
        ));
    }
    for (name, v) in &snap.vars.global {
        out.push((format!("global.{name}"), *v));
    }
    for (name, vals) in snap.vars.per_player.iter().chain(&snap.vars.arrays) {
        for (i, v) in vals.iter().enumerate() {
            out.push((format!("{name}[{i}]"), *v));
        }
    }
    for p in &snap.pieces {
        out.push((
            format!("progress.{}[{}][{}]", p.kind, p.owner, p.index),
            i64::from(p.progress),
        ));
    }
    out
}

#[cfg(test)]
mod tests {
    use super::observe;
    use gm_core::builtin::BUILTIN;
    use gm_core::{Game, State, Variant};

    /// Mọi game: tên và độ dài không đổi suốt ván, tên không trùng.
    #[test]
    fn layout_is_fixed_during_a_game() {
        for (id, spec) in BUILTIN {
            let game = Game::from_json(spec, &Variant::default()).unwrap();
            let players = game.player_range().0;
            let names = |s: &State| -> Vec<String> {
                observe(s).into_iter().map(|(name, _)| name).collect()
            };
            let mut state = State::new(&game, 1, players).unwrap();
            let first = names(&state);
            let mut unique = first.clone();
            unique.sort();
            unique.dedup();
            assert_eq!(unique.len(), first.len(), "{id}: duplicate names");
            for step in 0..60 {
                if state.is_terminal() {
                    break;
                }
                let legal = state.legal_moves();
                let mv = state.sample_chance().unwrap_or(legal[step % legal.len()]);
                state = state.apply(&mv).unwrap();
                assert_eq!(names(&state), first, "{id} step {step}");
            }
        }
    }

    #[test]
    fn values_of_a_tictactoe_position() {
        let (_, spec) = BUILTIN.iter().find(|(id, _)| *id == "mnk").unwrap();
        let game = Game::from_json(spec, &Variant::preset("tictactoe")).unwrap();
        let start = State::new(&game, 1, 2).unwrap();
        let mv = start.legal_moves()[4];
        let obs = observe(&start.apply(&mv).unwrap());
        let get = |name: &str| obs.iter().find(|(n, _)| n == name).unwrap().1;
        assert_eq!(get("current_player"), 1);
        assert_eq!(get("phase"), 0);
        assert_eq!(get("chance"), -1);
        assert_eq!(get("last_cell"), 4);
        assert_eq!((get("owner[4]"), get("piece[4]")), (0, 0));
        assert_eq!((get("owner[0]"), get("piece[0]")), (-1, -1));
    }
}
