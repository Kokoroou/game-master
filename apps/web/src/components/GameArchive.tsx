/**
 * Ván đã lưu (ADR 0005): ván xong được tự lưu lên máy chủ 7 ngày dạng ký hiệu gọn GMN1; người chơi đánh dấu yêu thích,
 * tải tệp `.gmn` để giữ lâu và nhập lại tệp để xem. Tệp JSON cũ (`GameRecord`) vẫn mở được.
 *
 * Gắn vào /play ở hai chỗ: cuối bảng lịch sử (có `record` của ván đang chơi) và bước "Ván mới" (chỉ danh sách + nhập).
 */
import { useEffect, useRef, useState } from 'react';
import type { SeatKind } from '../engine/bots';
import type { CoreRecord } from '../engine/record';
import { isGameId } from '../engine/specs';
import {
  coreRecordText,
  deleteArchived,
  exportUrl,
  getArchived,
  importNotation,
  listArchive,
  recordKey,
  saveToArchive,
  serverCanSave,
  setFavorite,
  type ArchivedGame,
} from '../lib/archive';
import { INTL_TAG, type Locale } from '../i18n';
import { play, type PlayDict } from '../i18n/play';
import { ICON, StepIcon } from './play/icons';
import { gameTitle } from './play/settings';

interface Props {
  userId: string;
  /** Ván đang chơi; khi đã kết thúc (`finished`) thì tự lưu một lần. */
  record?: CoreRecord | null;
  finished?: boolean;
  seats?: readonly SeatKind[];
  /** Mở một ván để xem lại: chuỗi JSON `CoreRecord` (cùng định dạng tệp JSON cũ). */
  onOpen: (recordJson: string) => void;
  locale?: Locale;
}

type SaveState = { key: string; state: 'saving' | 'saved' | 'error'; id?: string; text: string };

/** Ván đã lưu hoặc vừa mở để xem (không tự lưu lại). Dùng chung giữa các lần gắn component trong một trang. */
const knownKeys = new Set<string>();

/** Mở ván và đánh dấu để không tự lưu trùng khi xem lại tới cuối. */
function openAndMark(onOpen: (json: string) => void, json: string) {
  try {
    const rec = JSON.parse(json) as CoreRecord;
    if (Array.isArray(rec.moves)) knownKeys.add(recordKey(rec));
  } catch {
    // JSON hỏng: để /play báo lỗi.
  }
  onOpen(json);
}

const dateFmt = (locale: Locale) =>
  new Intl.DateTimeFormat(INTL_TAG[locale], { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

function title(g: ArchivedGame, locale: Locale): string {
  const name = isGameId(g.gameId) ? gameTitle(g.gameId, locale) : g.gameId;
  return `${name} · ${play[locale].nPlayers(g.players)}`;
}

function resultText(g: ArchivedGame, userId: string, L: PlayDict): string {
  if (g.winner === null) return L.draw;
  const seat = g.seats?.[g.winner];
  if (seat?.userId === userId) return L.youWon;
  if (seat && seat.botLevel !== null) return L.botWon;
  return L.seatWon(g.winner + 1);
}

function daysLeft(g: ArchivedGame): number {
  return Math.max(0, Math.ceil((g.expiresAt - Date.now()) / 86_400_000));
}

export default function GameArchive({ userId, record = null, finished = false, seats = [], onOpen, locale = 'vi' }: Props) {
  const L = play[locale];
  const [save, setSave] = useState<SaveState | null>(null);
  const [open, setOpen] = useState(false);
  const [games, setGames] = useState<ArchivedGame[] | null>(null);
  const [ttl, setTtl] = useState(7);
  const [msg, setMsg] = useState<{ error: boolean; text: string } | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  async function refresh() {
    try {
      const out = await listArchive();
      setGames(out.games);
      setTtl(out.ttlDays);
    } catch (e) {
      setMsg({ error: true, text: L.listFailed((e as Error).message) });
    }
  }

  const unsupported = !!record && !serverCanSave(record.game);
  const recKey = record && finished && !unsupported ? recordKey(record) : null;

  function saveCurrent(key: string) {
    if (!record) return;
    knownKeys.add(key);
    setSave({ key, state: 'saving', text: L.saving });
    saveToArchive(record, seats, userId)
      .then((out) => {
        setSave({ key, state: 'saved', id: out.id, text: L.savedFor(ttl) });
        if (open) void refresh();
      })
      .catch((e: Error) => setSave({ key, state: 'error', text: L.saveFailed(e.message) }));
  }

  // Tự lưu ván vừa xong (một lần cho mỗi ván; lỗi thì để người chơi bấm thử lại).
  useEffect(() => {
    if (recKey && !knownKeys.has(recKey)) saveCurrent(recKey);
  }, [recKey]);

  useEffect(() => {
    if (open && games === null) void refresh();
  }, [open]);

  async function openArchived(g: ArchivedGame) {
    setMsg(null);
    try {
      const out = await getArchived(g.id);
      openAndMark(onOpen, coreRecordText(out.record, out.seats));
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
        openAndMark(onOpen, text); // tệp JSON cũ: mở trực tiếp, engine trên máy kiểm từng nước
        return;
      }
      // Máy chủ kiểm bằng engine rồi lưu thành bản ghi mới (cũng hết hạn sau 7 ngày).
      const out = await importNotation(text, true);
      openAndMark(onOpen, coreRecordText(out.record));
      setMsg({ error: false, text: L.importedFor(ttl) });
      if (open) void refresh();
    } catch (e) {
      setMsg({ error: true, text: L.openFailed((e as Error).message) });
    }
  }

  const current = save && record && save.key === recordKey(record) ? save : null;
  const shown = games ?? [];
  const favorites = shown.filter((g) => g.favorite).length;

  return (
    <div className="archive">
      {unsupported && finished && <p className="hint">{L.archiveUnsupported}</p>}
      {current && (
        <p className={current.state === 'error' ? 'error' : 'hint'} role="status">
          {current.text}{' '}
          {current.state === 'error' && (
            <button type="button" className="btn btn-sm" onClick={() => saveCurrent(current.key)}>
              {L.retry}
            </button>
          )}
          {current.state === 'saved' && current.id && (
            <a className="btn btn-sm" href={exportUrl(current.id)} download>
              {L.downloadGmnFile}
            </a>
          )}
        </p>
      )}
      <div className="file-actions">
        <button type="button" className="btn btn-sm" aria-expanded={open} onClick={() => setOpen((x) => !x)}>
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
            <ul>
              {shown.map((g) => (
                <li key={g.id}>
                  <span>
                    <strong>{title(g, locale)}</strong> · {resultText(g, userId, L)} · {L.nMoves(g.moveCount)} ·{' '}
                    {dateFmt(locale).format(g.createdAt)} · {L.daysLeft(daysLeft(g))}
                  </span>
                  <span className="archive-actions">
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
