import type { GameId } from '../../engine/specs';
import GameThumb from '../play/GameThumb';
import '../../styles/thumbs.css';

/**
 * Huy hiệu biểu tượng của một game có trong engine. Có `label` thì là ảnh có tên; không thì là trang trí.
 * Để chọn game, đặt trong `<button class="game-tile" aria-label title aria-pressed>` (hoặc `<a>`).
 * Trang theo slug Hướng dẫn (kể cả game chưa có luật) dùng `GameArt`.
 */
export default function GameBadge({ gameId, size = 44, label }: { gameId: GameId; size?: number; label?: string }) {
  return (
    <span className="game-badge" style={{ width: size, height: size }} {...(label ? { role: 'img', 'aria-label': label, title: label } : { 'aria-hidden': true })}>
      <GameThumb gameId={gameId} />
    </span>
  );
}
