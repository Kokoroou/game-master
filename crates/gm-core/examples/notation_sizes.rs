//! In ví dụ ký hiệu GMN1 và so độ dài với JSON của GameRecord: `cargo run -p gm-core --release --example notation_sizes`.

use gm_core::notation::{ChanceMode, EncodeOptions, encode};
use gm_core::playout::random_playout;
use gm_core::{Game, GameRecord, RuleSpec, Variant};

fn main() {
    let specs = [
        (
            "mnk",
            include_str!("../../../games/mnk/spec.json"),
            Variant::default(),
            2u8,
        ),
        (
            "ludo",
            include_str!("../../../games/ludo/spec.json"),
            Variant::default(),
            4,
        ),
        (
            "ludo",
            include_str!("../../../games/ludo/spec.json"),
            Variant::default(),
            2,
        ),
    ];
    for (id, json, variant, players) in specs {
        let spec: RuleSpec = serde_json::from_str(json).unwrap();
        let game = Game::new(&spec, &variant).unwrap();
        let mut sums = [0usize; 4];
        let n = 200u64;
        for seed in 1..=n {
            let (end, moves) = random_playout(&game, seed, players).unwrap();
            let record = GameRecord::new(&end, moves).unwrap();
            let json_len = serde_json::to_string(&record).unwrap().len();
            let o = |chance, pretty| EncodeOptions {
                chance,
                pretty,
                ..Default::default()
            };
            let seeded = encode(&spec, &record, &o(ChanceMode::Auto, false)).unwrap();
            let explicit = encode(&spec, &record, &o(ChanceMode::Explicit, false)).unwrap();
            let pretty = encode(&spec, &record, &o(ChanceMode::Explicit, true)).unwrap();
            for (i, l) in [json_len, seeded.len(), explicit.len(), pretty.len()]
                .iter()
                .enumerate()
            {
                sums[i] += l;
            }
            if seed == 1 {
                println!(
                    "== {id} {players} người, seed 1: {} nước trong record",
                    record.moves.len()
                );
                println!("-- seed/auto ({} ký tự):\n{seeded}", seeded.len());
                println!(
                    "-- tường minh ({} ký tự):\n{}",
                    explicit.len(),
                    &explicit[..explicit.len().min(400)]
                );
                println!(
                    "-- pretty (đầu):\n{}",
                    pretty.lines().take(4).collect::<Vec<_>>().join("\n")
                );
            }
        }
        let avg = |i: usize| sums[i] as f64 / n as f64;
        println!(
            "TB {n} ván {id} {players}p: JSON {:.0} | seed {:.0} | tường minh {:.0} | pretty {:.0} ký tự\n",
            avg(0),
            avg(1),
            avg(2),
            avg(3)
        );
    }
}
