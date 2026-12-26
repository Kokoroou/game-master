/**
 * Bản tiếng Anh cho phần phả hệ lấy từ `games/catalog.json` (chỉ có tiếng Việt). Tên game mặc định lấy tiêu đề trang
 * hướng dẫn tiếng Anh; `CATALOG_NAMES_EN` chỉ cần cho game chưa có trang đó mà tên có dấu.
 */
export const CATALOG_NAMES_EN: Record<string, string> = {
  'to-tom': 'To tom',
  chan: 'Chan',
  monopoly: 'Monopoly',
};

/** Ghi chú quan hệ, khoá `<id game>~<id đích>` theo `games/catalog.json`. */
export const CATALOG_NOTES_EN: Record<string, string> = {
  'renju~gomoku': 'Adds forbidden moves for the first player to reduce the advantage; played on a 15×15 board',
  'quarto~tic-tac-toe': 'Same goal of making a line, but both players share one set of pieces and your opponent picks the piece you place',
  'bao~mancala': 'An East African mancala',
  'congkak~mancala': 'A Southeast Asian mancala',
  'royal-game-of-ur~backgammon': 'Both are two-player race games driven by random throws; no claim that one led to the other',
  'snakes-and-ladders~game-of-the-goose': 'Both are pure dice-and-move games with reward and penalty squares',
  'yunnori~pachisi': 'Same style of racing several pieces home and capturing; no claim of a shared origin',
  'chess~shatranj': 'Modern chess grew out of shatranj after it reached Europe',
  'chess960~chess': 'The back-rank pieces are shuffled at the start; otherwise the rules of chess',
  'co-up~xiangqi': 'All pieces but the generals start face down in shuffled positions and move by their starting square until revealed',
  'janggi~xiangqi': 'Very close to xiangqi, on the same 9×10 board but without the river',
  'jungle~luzhanqi': 'Both compare piece ranks on capture; Jungle keeps pieces face up',
  'draughts~alquerque': 'Alquerque is usually regarded as an ancestor of draughts',
  'international-draughts~draughts': 'The same draughts group: a 10×10 board with 20 pieces each instead of 8×8 with 12',
  'fanorona~alquerque': 'Alquerque is usually regarded as an ancestor of fanorona',
  'chinese-checkers~halma': 'A modern, simpler version of Halma on a star-shaped board',
  'nine-mens-morris~tic-tac-toe': "Both line up three pieces; Nine Men's Morris also moves pieces and removes the opponent's",
  'fox-and-hounds~fox-and-geese': 'The same group of fox games: one side has one piece, the other has many',
  'bagh-chal~fox-and-geese': 'Both are uneven hunt games; no claim of a shared origin',
  'luzhanqi~stratego': "Both hide piece ranks and hunt the opponent's flag",
  'mastermind~cluedo': 'Both find a hidden answer by ruling things out with each reply',
  'contract-bridge~whist': 'A member of the whist family with an auction to set the contract',
  'hearts~whist': 'In the whist group, but you avoid taking the penalty cards',
  'spades~whist': 'A member of the whist family; spades are always trumps and each side bids its tricks first',
  'tam-cuc~xiangqi': 'A 32-card deck with the names and counts of a xiangqi set; the play is entirely different',
  'big-two~tien-len': 'The same style of playing ever higher cards, with 2 as the highest',
  'dou-dizhu~tien-len': 'The same climbing style; here two players team up against one "landlord"',
  'president~tien-len': 'Described as a Western version of Asian climbing games, Tien Len among them',
  'uno~crazy-eights': 'A dedicated deck, developed from the crazy eights family',
  'gin-rummy~rummy': 'Rummy for two players',
  'canasta~rummy': 'A rummy game with two decks; believed to be a variant of 500 rum',
  'phom~rummy': 'The same sets and runs, drawing and discarding one card a turn; no source for its lineage found yet',
  'chan~to-tom': 'Uses the to tom deck with 5 ranks removed, 100 cards left',
  'mahjong~rummy': 'The same draw, discard and meld style; mahjong uses tiles instead of cards',
  'riichi-mahjong~mahjong': 'Adds riichi (a bet declared on a waiting hand) and dora (bonus tiles)',
  'rummikub~rummy': 'Makes sets and runs like rummy',
  'rummikub~mahjong': 'Played with tiles instead of cards, like mahjong',
  'mau-binh~texas-holdem': 'The same poker hand ranking, but 13 cards arranged into three hands with no betting round',
  'koi-koi~scopa': 'Both capture face-up table cards with cards from hand; the deck and scoring differ entirely',
  'go-stop~koi-koi': 'The same flower cards and the same choice to stop or go on; sources say each influenced the other, order unclear',
};
