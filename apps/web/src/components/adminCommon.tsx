/** Phần dùng chung của các mục trong trang quản trị: từ điển kèm định dạng, ô ngày, biểu tượng thao tác, vòng chờ xoá, thanh số liệu. */
import { useId, useMemo, type ReactNode } from 'react';
import { isGameId } from '../engine/specs';
import { fmt, INTL_TAG, type Locale } from '../i18n';
import { account } from '../i18n/account';
import { adminApi } from '../i18n/adminApi';
import { gameName } from '../i18n/gameNames';
import { adminHistory } from '../i18n/adminHistory';
import { AdminApiError, adminFetch, banWait, formatTime, type Ban } from '../lib/admin';
import Donut, { type VizColor } from './ui/Donut';
import GameBadge from './ui/GameBadge';
import Icon, { type IconName } from './ui/Icon';
import Meter from './ui/Meter';

/** Từ điển và hàm gọi API/định dạng đã gắn ngôn ngữ. */
export function useAdminL(locale: Locale) {
  return useMemo(() => {
    const t = account[locale];
    const nf = new Intl.NumberFormat(INTL_TAG[locale]);
    const errorText = (e: unknown) => (e instanceof AdminApiError ? e.message : t.adminGenericError);
    return {
      t,
      api: <T,>(path: string, init: { method?: string; body?: unknown } = {}) => adminFetch<T>(path, { ...init, locale }),
      num: (n: number) => nf.format(n),
      time: (ms: number | null | undefined) => formatTime(ms, locale),
      game: (id: string) => gameName(id, locale),
      action: (a: string) => t.actions[a] ?? adminApi[locale].actions[a] ?? (a === 'game.delete' ? adminHistory[locale].action : a),
      errorText,
      /** Lỗi của thao tác khoá / xoá: máy chủ chỉ trả tiếng Việt nên dịch theo mã. */
      userErrorText: (e: unknown) => (e instanceof AdminApiError ? t.userErrors[e.code] : undefined) ?? errorText(e),
    };
  }, [locale]);
}

export function DateField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input id={id} type="date" value={value} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}

/** Tên game kèm biểu tượng bàn cờ; id lạ thì chỉ có tên. */
export function GameName({ id, name, size = 28 }: { id: string; name: string; size?: number }) {
  return (
    <span className="admin-named">
      {isGameId(id) && <GameBadge gameId={id} size={size} />}
      <span>{name}</span>
    </span>
  );
}

const ACTION_ICONS: Record<string, IconName> = {
  'user.ban': 'lock',
  'user.unban': 'unlock',
  'user.sign-out': 'logout',
  'user.delete': 'trash',
  'bots.update': 'sliders',
  'bots.api.update': 'sliders',
  'bots.ratings': 'upload',
  'bots.lots.cancel': 'unlock',
  'bots.lots.reset-build': 'refresh',
  'api-key.revoke': 'key',
  'api-session.delete': 'trash',
  'api-quota.set': 'sliders',
  'game.delete': 'trash',
};

/** Một thao tác trong nhật ký: biểu tượng và tên. */
export function ActionName({ action, name }: { action: string; name: string }) {
  return (
    <span className="admin-named">
      <Icon name={ACTION_ICONS[action] ?? 'edit'} size={18} className="admin-dim" />
      <span>{name}</span>
    </span>
  );
}

/** Vòng "đã khoá n trên 30 ngày"; đủ ngày thì vòng kín và có biểu tượng thùng rác. */
export function BanWait({ ban, now, locale }: { ban: Ban; now: number; locale: Locale }) {
  const t = account[locale];
  const { days, total, ready } = banWait(ban, now);
  const label = fmt(ready ? t.waitReady : t.waitDays, { n: days, max: total });
  return (
    <span className="admin-named" title={label}>
      <Donut size={28} thickness={5} max={total} label={label} segments={[{ value: days, color: ready ? 'danger' : 'warn' }]} />
      <span aria-hidden="true">{ready ? <Icon name="trash" size={18} /> : `${days}/${total}`}</span>
    </span>
  );
}

/** Màu theo phần đã dùng của hạn mức. Số chính xác luôn đứng cạnh, màu không đứng một mình. */
export const quotaColor = (value: number, max: number): VizColor => (value >= max ? 'danger' : value >= max * 0.8 ? 'warn' : 'accent');

export interface BarRow {
  key: string;
  gameId: string;
  label: string;
  value: number;
  max: number;
  text: string;
}

/** Thanh ngang theo game: biểu tượng, tên, thanh, số. */
export function GameBars({ rows }: { rows: BarRow[] }) {
  return (
    <ul className="admin-bars">
      {rows.map((r) => (
        <li key={r.key}>
          <GameName id={r.gameId} name={r.label} />
          <Meter value={r.value} max={r.max} label={r.label} valueText={r.text} />
          <span className="admin-num" aria-hidden="true">{r.text}</span>
        </li>
      ))}
    </ul>
  );
}

/** Ô số liệu lớn. */
export function Tile({ icon, label, value, children }: { icon: IconName; label: string; value: string; children?: ReactNode }) {
  return (
    <div className="card">
      <dt><Icon name={icon} size={18} /> {label}</dt>
      <dd>{value}{children}</dd>
    </div>
  );
}
