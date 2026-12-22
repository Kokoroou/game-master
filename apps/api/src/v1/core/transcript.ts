import type { HistoryEntry, LoadedGame, Session, StateView } from "../ports";

/**
 * GMN1 của phiên, ghép từ mã của từng nước thay vì để engine mã hoá lại cả ván ở mỗi phản hồi (chi phí tăng theo độ dài
 * ván). Mã luôn cách nhau bằng dấu cách; `M<n>` luôn có, kể cả khi ván đã xong, để biết trước số nước lúc đọc lại.
 * Nước bắt buộc không ghi trong movetext (ADR 0005).
 */
export function transcriptOf(game: LoadedGame, session: Session, view: StateView): string {
  const result = view.terminal ? (view.winner === null ? " W-" : ` W${view.winner}`) : "";
  const body = movetextOf(session.prefix, session.history);
  return `${game.header(session.players)}${result} M${session.history.length}\n${body}${body ? "\n" : ""}`;
}

function movetextOf(prefix: Session["prefix"], history: HistoryEntry[]): string {
  const codes = history.slice(prefix.ply).flatMap(([, code, forced]) => (forced || code === null ? [] : [code]));
  return [prefix.text, ...codes].filter(Boolean).join(" ");
}

/** Phần movetext của một transcript, bỏ chú thích và xuống dòng. */
export function movetextBody(text: string): string {
  return text
    .split("\n")
    .slice(1)
    .map((line) => line.replace(/;.*$/, ""))
    .join(" ")
    .trim()
    .replace(/\s+/g, " ");
}
