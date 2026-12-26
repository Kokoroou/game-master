import { useEffect, useState } from 'react';
import Board from '../Board';
import ChessLikeBoard from '../ChessLikeBoard';
import DotsBoard from '../DotsBoard';
import DraughtsBoard from '../DraughtsBoard';
import HarvestBoard from '../HarvestBoard';
import KalahBoard from '../KalahBoard';
import LudoBoard from '../LudoBoard';
import NimBoard from '../NimBoard';
import MorrisBoard from '../MorrisBoard';
import OAnQuanBoard from '../OAnQuanBoard';
import ReversiBoard from '../ReversiBoard';
import SquareRaceBoard from '../SquareRaceBoard';
import HuntBoard from '../HuntBoard';
import StepBoard from '../StepBoard';
import UrBoard from '../UrBoard';
import { snapshotOf, type GameParams, type GameState, type WasmEngine } from '../../engine';
import { isChessLike } from '../../engine/chessLike';
import { boardOf } from '../../engine/mnk';
import { effectiveParams, isGameId, isGridGame, type GameId } from '../../engine/specs';
import { nimStart } from '../../engine/nim';
import { isHuntGame } from '../../engine/hunt';
import { isStepGame } from '../../engine/steps';
import type { Locale } from '../../i18n';

interface Props {
  engine: WasmEngine;
  gameId: GameId;
  /** null khi cỡ bàn tự nhập đang sai: giữ bàn hợp lệ gần nhất. */
  params: GameParams | null;
  names: readonly string[];
  locale: Locale;
}

/** Thế mở đầu của ván sắp bày, do engine dựng; chỉ để nhìn nên không bấm được và ẩn với trình đọc màn hình. */
export default function BoardPreview({ engine, gameId, params, names, locale }: Props) {
  const [state, setState] = useState<GameState | null>(null);
  const players = names.length;
  const key = JSON.stringify(params);

  useEffect(() => {
    if (!params) return;
    let live = true;
    engine.newGame(gameId, params, 0, players).then(
      (s) => live && setState(s),
      // Không dựng được thì bỏ trống; bấm Bắt đầu sẽ báo lỗi cụ thể.
      () => live && setState(null),
    );
    return () => {
      live = false;
    };
  }, [engine, gameId, key, players]);

  return (
    <div className="stage board-preview" aria-hidden="true" inert>
      {state && <Opening state={state} names={names} locale={locale} />}
    </div>
  );
}

const noMove = () => {};

function Opening({ state, names, locale }: { state: GameState; names: readonly string[]; locale: Locale }) {
  const g = state.gameId;
  if (!isGameId(g)) return null;
  const snap = snapshotOf(state);
  const params = effectiveParams(g, state.params);
  const common = { snap, prev: null, lastMove: null, targets: null, onMove: noMove, locale };
  if (isGridGame(g)) {
    return <Board rows={snap.board.rows} cols={snap.board.cols} cells={boardOf(snap)} winLine={null} lastCell={null} interactive={false} onPlace={noMove} locale={locale} />;
  }
  if (g === 'harvest') return <HarvestBoard snap={snap} params={params} names={names} choices={null} onChoose={noMove} rolling={false} locale={locale} />;
  if (g === 'ludo') return <LudoBoard snap={snap} options={[]} onChoose={noMove} safeCells={params['safe_cells'] === 1} lastPiece={null} locale={locale} />;
  if (g === 'nim') return <NimBoard snap={snap} prev={null} start={nimStart(params)} misere={params['misere'] === 1} legal={null} onMove={noMove} locale={locale} />;
  if (g === 'snakes-and-ladders' || g === 'game-of-the-goose') return <SquareRaceBoard game={g} snap={snap} prev={null} locale={locale} />;
  if (g === 'royal-game-of-ur') return <UrBoard snap={snap} prev={null} legal={null} onMove={noMove} locale={locale} />;
  if (g === 'kalah' || g === 'oware' || g === 'congkak') return <KalahBoard game={g} owners={names} {...common} />;
  if (g === 'o-an-quan') return <OAnQuanBoard names={names} owners={names} {...common} />;
  if (g === 'dots-and-boxes') return <DotsBoard rows={params['rows']!} cols={params['cols']!} owners={names} {...common} />;
  if (g === 'nine-mens-morris') return <MorrisBoard snap={snap} lastMove={null} targets={null} onMove={noMove} locale={locale} />;
  if (g === 'reversi') return <ReversiBoard {...common} />;
  if (g === 'draughts') return <DraughtsBoard {...common} />;
  if (isStepGame(g)) return <StepBoard game={g} {...common} />;
  if (isHuntGame(g)) return <HuntBoard game={g} {...common} />;
  if (isChessLike(g)) return <ChessLikeBoard game={g} {...common} />;
  return null;
}
