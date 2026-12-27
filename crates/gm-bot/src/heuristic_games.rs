// Chỉ chứa danh sách `bot.json` đi kèm. `research/bot-ratings/run.py` không tính file này vào mã bản build (nội dung
// từng game đã được tính riêng), nên đừng thêm logic vào đây.

/// `(game id, bot.json)` of every built-in game that has a heuristic.
pub const BUILTIN_BOTS: &[(&str, &str)] = &[
    ("kalah", include_str!("../../../games/kalah/bot.json")),
    (
        "o-an-quan",
        include_str!("../../../games/o-an-quan/bot.json"),
    ),
    (
        "dots-and-boxes",
        include_str!("../../../games/dots-and-boxes/bot.json"),
    ),
    (
        "nine-mens-morris",
        include_str!("../../../games/nine-mens-morris/bot.json"),
    ),
    ("reversi", include_str!("../../../games/reversi/bot.json")),
    ("draughts", include_str!("../../../games/draughts/bot.json")),
    ("co-ganh", include_str!("../../../games/co-ganh/bot.json")),
    ("oware", include_str!("../../../games/oware/bot.json")),
    (
        "breakthrough",
        include_str!("../../../games/breakthrough/bot.json"),
    ),
    (
        "fox-and-hounds",
        include_str!("../../../games/fox-and-hounds/bot.json"),
    ),
    (
        "alquerque",
        include_str!("../../../games/alquerque/bot.json"),
    ),
    ("fanorona", include_str!("../../../games/fanorona/bot.json")),
    (
        "fox-and-geese",
        include_str!("../../../games/fox-and-geese/bot.json"),
    ),
    (
        "bagh-chal",
        include_str!("../../../games/bagh-chal/bot.json"),
    ),
    ("tafl", include_str!("../../../games/tafl/bot.json")),
    ("chess", include_str!("../../../games/chess/bot.json")),
    ("xiangqi", include_str!("../../../games/xiangqi/bot.json")),
    ("shatranj", include_str!("../../../games/shatranj/bot.json")),
    ("makruk", include_str!("../../../games/makruk/bot.json")),
    ("congkak", include_str!("../../../games/congkak/bot.json")),
    (
        "royal-game-of-ur",
        include_str!("../../../games/royal-game-of-ur/bot.json"),
    ),
];
