import type { ReactNode } from 'react';

/** Thanh tiêu đề của trang Chơi: cùng khung với `ui/PageBar.astro`, dùng được trong React. */
export default function PlayBar({ title, note, children }: { title: string; note?: string; children?: ReactNode }) {
  return (
    <div className="page-bar">
      <div className="wrap">
        <div className="page-bar-row">
          <h1>
            {title} {note && <span className="bar-note">{note}</span>}
          </h1>
          {children}
        </div>
      </div>
    </div>
  );
}
