// Hình đại diện dùng chung của một game. Dùng được trong Astro (không cần `client:*`, không tốn JS) và trong React.
import LineageThumb from '../guide/LineageThumb';
import { ART, artSlug } from './art';
import '../../styles/thumbs.css';
import './gameArt.css';

export interface GameArtProps {
  /** Slug trang Hướng dẫn (`caro`, `phom`) hoặc id game của engine (`mnk`, `reversi`). */
  id: string;
  /** Cạnh hình vuông, px. */
  size?: number;
  /** Có thì hình là ảnh có tên (`role="img"`); không thì là trang trí, trình đọc màn hình bỏ qua. */
  label?: string;
  className?: string;
}

export default function GameArt({ id, size = 72, label, className }: GameArtProps) {
  const slug = artSlug(id);
  if (!slug) return null;
  const art = ART[slug]!;
  return (
    <span
      className={className ? `game-art ${className}` : 'game-art'}
      data-art={slug}
      style={{ width: size, height: size }}
      {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}
    >
      {'thumb' in art ? (
        <LineageThumb thumb={art.thumb} size={size} />
      ) : (
        <svg className="th" width={size} height={size} viewBox="0 0 72 72" aria-hidden="true" focusable="false">
          <rect className="th-paper" x="1" y="1" width="70" height="70" rx="7" />
          {art.draw()}
        </svg>
      )}
    </span>
  );
}
