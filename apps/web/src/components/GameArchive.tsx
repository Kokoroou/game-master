/**
 * Ván đã lưu (ADR 0005): ván được /play tự lưu lên máy chủ 7 ngày dạng ký hiệu gọn GMN1 (`lib/autosave.ts`); ở đây người
 * chơi xem danh sách, đánh dấu yêu thích, tải tệp `.gmn` để giữ lâu và nhập lại tệp để xem. Tệp JSON cũ (`GameRecord`)
 * vẫn mở được. Gắn vào /play ở cuối bảng lịch sử và bước "Ván mới".
 */
import { useEffect, useRef, useState } from 'react';
import { botName } from '../engine/botNames';
import { LEVELS } from '../engine/bots';
import { isGameId } from '../engine/specs';
import {
  coreRecordText,
  deleteArchived,
  exportUrl,
  getArchived,
  importNotation,
  listArchive,
  setFavorite,
  type ArchivedGame,
} from '../lib/archive';
import { INTL_TAG, type Locale } from '../i18n';
import { play, type PlayDict } from '../i18n/play';
import { ICON, StepIcon } from './play/icons';
import { gameTitle } from './play/settings';

/** Ván đã có trên máy chủ; chơi tiếp thì ghi vào cùng bản ghi. */
export interface SavedRef {
  id: string;
  /** Thời gian nghĩ đã ghi của từng ghế (ms). */
  thinkMs: number[];
}

/** `/play#saved` (mục "Đã lưu" ở thanh điều hướng) mở sẵn danh sách. */
export const SAVED_HASH = '#saved';

interface Props {
  userId: string;
  /** Đổi giá trị khi vừa lưu xong một ván, để tải lại danh sách đang mở. */
  savedKey?: number;
  /** Mở một ván để xem lại: chuỗi JSON `CoreRecord` (cùng định dạng tệp JSON cũ); `saved` khi ván đã có trên máy chủ. */
  onOpen: (recordJson: string, saved?: SavedRef) => void;
  locale?: Locale;
}

export const dateFmt = (locale: Locale) =>
  new Intl.DateTimeFormat(INTL_TAG[locale], { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

export function title(g: ArchivedGame, locale: Locale): string {
  const name = isGameId(g.gameId) ? gameTitle(g.gameId, locale) : g.gameId;
  return `${name} · ${play[locale].nPlayers(g.players)}`;
}

export function resultText(g: ArchivedGame, userId: string, L: PlayDict): string {
  if (!g.finished) return L.unfinished;
  if (g.winner === null) return L.draw;
  const seat = g.seats?.[g.winner];
  if (seat?.userId === userId) return L.youWon;
  if (seat && seat.botLevel !== null) return L.botWon;
  return L.seatWon(g.winner + 1);
}

/** " · Chess GM Bot 1.1 (Dễ)"; nhiều bot giống nhau gộp thành "×3". */
export function botsText(g: ArchivedGame, locale: Locale): string {
  if (!isGameId(g.gameId)) return '';
  const count = new Map<string, number>();
  for (const s of g.seats ?? []) {
    const level = s.botLevel === null ? undefined : LEVELS[s.botLevel];
    if (!level) continue;
    const name = botName(g.gameId, g.variant, level, s.botVersion, locale);
    count.set(name, (count.get(name) ?? 0) + 1);
  }
  return [...count].map(([name, n]) => ` · ${name}${n > 1 ? ` ×${n}` : ''}`).join('');
}

function daysLeft(g: ArchivedGame): number {
  return Math.max(0, Math.ceil((g.expiresAt - Date.now()) / 86_400_000));
}

export default function GameArchive({ userId, savedKey = 0, onOpen, locale = 'vi' }: Props) {
  const L = play[locale];
  const [open, setOpen] = useState(false);
  const [games, setGames] = useState<ArchivedGame[] | null>(null);
  const [ttl, setTtl] = useState(7);
  const [msg, setMsg] = useState<{ error: boolean; text: string } | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);

  async function refresh() {
    try {
      const out = await listArchive();
      setGames(out.games);
      setTtl(out.ttlDays);
    } catch (e) {
      setMsg({ error: true, text: L.listFailed((e as Error).message) });
    }
  }

  useEffect(() => {
    if (open) void refresh();
  }, [open, savedKey]);

  useEffect(() => {
    const onHash = () => {
      if (location.hash !== SAVED_HASH) return;
      // Xoá dấu đã dùng để lần gắn sau không tự mở, và bấm lại mục đó vẫn có tác dụng.
      history.replaceState(history.state, '', location.pathname + location.search);
      setOpen(true);
      toggle.current?.scrollIntoView({ block: 'center' });
      toggle.current?.focus();
    };
    onHash();
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  async function openArchived(g: ArchivedGame) {
    setMsg(null);
    try {
      const out = await getArchived(g.id);
      onOpen(coreRecordText(out.record, out.seats), { id: g.id, thinkMs: (out.seats ?? []).map((s) => s.thinkMs ?? 0) });
    } catch (e) {
      setMsg({ error: true, text: (e as Error).message });
    }
  }

  async function toggleFavorite(g: ArchivedGame) {
    try {
      const out = await setFavorite(g.id, !g.favorite);
      setGames((list) => list?.map((x) => (x.id === g.id ? out : x)) ?? null);
    } catch (e) {
      setMsg({ error: true, text: (e as Error).message });
    }
  }

  async function remove(g: ArchivedGame) {
    try {
      await deleteArchived(g.id);
      setGames((list) => list?.filter((x) => x.id !== g.id) ?? null);
    } catch (e) {
      setMsg({ error: true, text: (e as Error).message });
    }
  }

  async function importFile(file: File) {
    setMsg(null);
    try {
      const text = await file.text();
      if (text.trimStart().startsWith('{')) {
        onOpen(text); // tệp JSON cũ: mở trực tiếp, engine trên máy kiểm từng nước
        return;
      }
      // Máy chủ kiểm bằng engine rồi lưu thành bản ghi mới (cũng hết hạn sau 7 ngày).
      const out = await importNotation(text, true);
      onOpen(coreRecordText(out.record), out.id ? { id: out.id, thinkMs: [] } : undefined);
      setMsg({ error: false, text: L.importedFor(ttl) });
      if (open) void refresh();
    } catch (e) {
      setMsg({ error: true, text: L.openFailed((e as Error).message) });
    }
  }

  const shown = games ?? [];
  const favorites = shown.filter((g) => g.favorite).length;

  return (
    <div className="archive">
      <div className="file-actions">
        <button ref={toggle} type="button" className="btn btn-sm" aria-expanded={open} onClick={() => setOpen((x) => !x)}>
          <StepIcon d={ICON.archive} />
          {L.savedGames}
          {games ? ` (${games.length})` : ''}
        </button>
        <button type="button" className="btn btn-sm" onClick={() => fileInput.current?.click()}>
          <StepIcon d={ICON.openFile} />
          {L.openFile}
        </button>
        <input
          ref={fileInput}
          className="sr-only"
          type="file"
          accept=".gmn,text/plain,application/json,.json"
          tabIndex={-1}
          aria-label={L.openFileLabel}
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) void importFile(f);
          }}
        />
      </div>
      {msg && <p className={msg.error ? 'error' : 'hint'} role={msg.error ? 'alert' : 'status'}>{msg.text}</p>}
      {open && (
        <div className="archive-list">
          <p className="hint">
            {L.keptFor(ttl, favorites)}
          </p>
          {games === null ? (
            <p className="hint" role="status">{L.loading}</p>
          ) : shown.length === 0 ? (
            <p className="hint">{L.noSavedGames}</p>
          ) : (
            <ul className="row-list">
              {shown.map((g) => (
                <li key={g.id}>
                  <span>
                    <strong>{title(g, locale)}</strong>
                    {botsText(g, locale)} · {resultText(g, userId, L)} · {L.nMoves(g.moveCount)} ·{' '}
                    {dateFmt(locale).format(g.createdAt)} · {L.daysLeft(daysLeft(g))}
                  </span>
                  <span className="btn-row btn-row-tight">
                    <button
                      type="button"
                      className="btn btn-sm"
                      aria-pressed={g.favorite}
                      aria-label={g.favorite ? L.unfavorite : L.favorite}
                      onClick={() => void toggleFavorite(g)}
                    >
                      {g.favorite ? '★' : '☆'}
                    </button>
                    <button type="button" className="btn btn-sm" onClick={() => void openArchived(g)}>{L.view}</button>
                    <a className="btn btn-sm" href={exportUrl(g.id)} download>{L.downloadGmn}</a>
                    <button type="button" className="btn btn-sm" aria-label={L.removeLabel} onClick={() => void remove(g)}>{L.remove}</button>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
