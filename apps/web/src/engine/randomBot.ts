import type { EngineClient, GameState, Move } from './EngineClient';
import { mulberry32, randomInt } from './mulberry32';

/**
 * Bot ngẫu nhiên tất định: cùng seed + cùng số nước đã đi => cùng nước chọn.
 * Hỏi engine qua EngineClient, không tự biết luật.
 */
export async function randomBotMove(engine: EngineClient, state: GameState): Promise<Move> {
  const moves = await engine.legalMoves(state);
  if (moves.length === 0) throw new Error('Không còn nước đi');
  const rng = mulberry32((state.seed * 2654435761 + state.moves.length * 40503) >>> 0);
  const picked = moves[randomInt(rng, moves.length)];
  if (!picked) throw new Error('Không chọn được nước đi');
  return picked;
}
