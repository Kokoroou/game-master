import type { GameId } from '../../engine/specs';
import { GAME_THUMB } from '../../lib/gameThumbs';
import LineageThumb from '../guide/LineageThumb';

/** Hình đại diện của một game ở màn chọn game của /play; cỡ hiển thị do CSS quyết định. */
export default function GameThumb({ gameId }: { gameId: GameId }) {
  return <LineageThumb thumb={GAME_THUMB[gameId]} />;
}
