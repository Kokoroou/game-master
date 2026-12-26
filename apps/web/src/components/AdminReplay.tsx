/**
 * Xem lại một ván trên trang quản trị: engine phát lại từng nước (`replayMatch`), bàn cờ và lịch sử nước dùng chung với
 * /play, chỉ đọc (không có nước hợp lệ để bấm, không có bot, không tự lưu).
 */
import { useEffect, useMemo, useState } from 'react';
import { createEngine, snapshotOf, type GameState } from '../engine';
import { LEVELS, type SeatKind } from '../engine/bots';
import { botName } from '../engine/botNames';
import { isChessLike } from '../engine/chessLike';
import { boardOf, winLineOf } from '../engine/mnk';
import { replayMatch } from '../engine/matchReplay';
import { nimStart } from '../engine/nim';
import { effectiveParams, isGameId, isGridGame, type GameId } from '../engine/specs';
import { isHuntGame } from '../engine/hunt';
import { isStepGame } from '../engine/steps';
import { buildTurns, type Turn } from '../engine/turns';
import { fmt, type Locale } from '../i18n';
import { adminHistory } from '../i18n/adminHistory';
import { play } from '../i18n/play';
import type { AdminGameDetail } from '../lib/admin';
import Board from './Board';
import ChessLikeBoard from './ChessLikeBoard';
import DotsBoard from './DotsBoard';
import DraughtsBoard from './DraughtsBoard';
import HarvestBoard from './HarvestBoard';
import KalahBoard from './KalahBoard';
import LudoBoard from './LudoBoard';
import MorrisBoard from './MorrisBoard';
import NimBoard from './NimBoard';
import OAnQuanBoard from './OAnQuanBoard';
import ReversiBoard from './ReversiBoard';
import SquareRaceBoard from './SquareRaceBoard';
import HuntBoard from './HuntBoard';
import StepBoard from './StepBoard';
import UrBoard from './UrBoard';
import MoveHistory from './play/MoveHistory';

/** Tên từng ghế: người đang xem, bot (kèm phiên bản) hoặc khách. */
export function seatNames(g: AdminGameDetail | Omit<AdminGameDetail, 'record'>, userName: string, locale: Locale): string[] {
  return Array.from({ length: g.players }, (_, i) => {
    const s = g.seats?.[i];
    if (!s) return play[locale].playerN(i + 1);
    if (s.player) return userName;
    if (s.botLevel === null) return adminHistory[locale].guest;
    const level = LEVELS[s.botLevel] ?? 'medium';
    return isGameId(g.gameId) ? botName(g.gameId, g.variant, level, s.botVersion, locale) : level;
  });
}

interface Replayed {
  gameId: GameId;
  states: GameState[];
  turns: Turn[];
}

export default function AdminReplay({ game, names, locale }: { game: AdminGameDetail; names: string[]; locale: Locale }) {
  const t = adminHistory[locale];
  const engine = useMemo(() => createEngine(), []);
  const [replayed, setReplayed] = useState<Replayed | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState(0);
  const seats: SeatKind[] = Array.from({ length: game.players }, (_, i) => {
    const level = game.seats?.[i]?.botLevel;
    return level === null || level === undefined ? 'human' : (LEVELS[level] ?? 'medium');
  });

  useEffect(() => {
    let live = true;
    void (async () => {
      const { gameId, variant, players, record } = game;
      if (!isGameId(gameId)) throw new Error(t.unsupported);
      const params = effectiveParams(gameId, { ...(variant.preset ? { preset: variant.preset } : {}), ...variant.params });
      if ((await engine.specHash(gameId, params)) !== record.specHash) throw new Error(t.specMismatch);
      const { states } = await replayMatch(engine, { gameId, params, players, moves: record.moves });
      if (live) setReplayed({ gameId, states, turns: buildTurns(gameId, states, [], locale) });
    })().catch((e: unknown) => live && setError((e as Error).message));
    return () => {
      live = false;
      engine.cancel();
    };
  }, [engine, game]);

  if (error) return <p className="error" role="alert">{error}</p>;
  if (!replayed) return <p role="status">{play[locale].loading}</p>;

  const { gameId: sg, states, turns } = replayed;
  const latest = states.length - 1;
  const state = states[view]!;
  const snap = snapshotOf(state);
  const prev = view > 0 ? snapshotOf(states[view - 1]!) : null;
  const lastMove = state.moves[state.moves.length - 1] ?? null;
  const params = effectiveParams(sg, state.params);
  const noMove = () => {};
  const board = () => {
    const common = { snap, lastMove, targets: null, onMove: noMove, locale };
    if (isGridGame(sg)) {
      return (
        <Board
          rows={snap.board.rows}
          cols={snap.board.cols}
          cells={boardOf(snap)}
          winLine={winLineOf(snap, params['k']!)}
          lastCell={lastMove ? Number(lastMove.args['cell']) : null}
          interactive={false}
          onPlace={noMove}
          dropTargets={sg === 'mnk-gravity' ? new Map<number, number>() : null}
          locale={locale}
        />
      );
    }
    if (sg === 'harvest') return <HarvestBoard snap={snap} params={params} names={names} choices={null} onChoose={noMove} rolling={false} locale={locale} />;
    if (sg === 'ludo') {
      // Quân vừa đi và chủ của nó, để bàn đánh dấu như ở /play.
      let lastPiece: { owner: number; index: number } | null = null;
      for (let i = state.moves.length; i >= 1 && !lastPiece; i--) {
        const m = state.moves[i - 1]!;
        const owner = snapshotOf(states[i - 1]!).current_player;
        if ((m.action === 'enter' || m.action === 'move') && owner !== null) lastPiece = { owner, index: Number(m.args['piece']) };
      }
      return <LudoBoard snap={snap} options={[]} onChoose={noMove} safeCells={params['safe_cells'] === 1} lastPiece={lastPiece} locale={locale} />;
    }
    if (sg === 'nim') return <NimBoard snap={snap} prev={prev} start={nimStart(params)} misere={params['misere'] === 1} legal={null} onMove={noMove} locale={locale} />;
    if (sg === 'snakes-and-ladders' || sg === 'game-of-the-goose') return <SquareRaceBoard game={sg} snap={snap} prev={prev} locale={locale} />;
    if (sg === 'royal-game-of-ur') return <UrBoard snap={snap} prev={prev} legal={null} onMove={noMove} locale={locale} />;
    if (sg === 'kalah' || sg === 'oware' || sg === 'congkak') return <KalahBoard game={sg} prev={prev} owners={names} {...common} />;
    if (sg === 'o-an-quan') return <OAnQuanBoard prev={prev} names={names} owners={names} {...common} />;
    if (sg === 'dots-and-boxes') return <DotsBoard prev={prev} rows={params['rows']!} cols={params['cols']!} owners={names} {...common} />;
    if (sg === 'nine-mens-morris') return <MorrisBoard {...common} />;
    if (sg === 'reversi') return <ReversiBoard prev={prev} {...common} />;
    if (sg === 'draughts') return <DraughtsBoard prev={prev} {...common} />;
    if (isStepGame(sg)) return <StepBoard game={sg} prev={prev} {...common} />;
    if (isHuntGame(sg)) return <HuntBoard game={sg} prev={prev} {...common} />;
    if (isChessLike(sg)) return <ChessLikeBoard game={sg} prev={prev} {...common} />;
    return <p className="error">{t.unsupported}</p>;
  };

  return (
    <div className="play">
      <div className="play-layout has-side">
        <div className="stage">
          <p className="turn-text" role="status">{fmt(t.moveOf, { n: view, total: latest })}</p>
          {board()}
        </div>
        <div className="side">
          <MoveHistory
            id="admin-history"
            gameId={sg}
            seats={seats}
            states={states}
            turns={turns}
            view={view}
            cols={snap.board.cols}
            onView={setView}
            locale={locale}
            neutral
          />
        </div>
      </div>
    </div>
  );
}
