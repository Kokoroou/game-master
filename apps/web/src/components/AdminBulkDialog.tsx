import { useEffect, useId, useRef, useState } from 'react';
import { fmt, type Locale } from '../i18n';
import { account } from '../i18n/account';
import type { AdminUser } from '../lib/admin';
import Icon from './ui/Icon';
import IconButton from './ui/IconButton';

export type BulkKind = 'ban' | 'delete';

interface Props {
  locale: Locale;
  kind: BulkKind;
  /** Các tài khoản đủ điều kiện, đúng những tài khoản sẽ bị khoá / xoá. */
  users: AdminUser[];
  /** Số tài khoản đã chọn nhưng không đủ điều kiện. */
  skipped: number;
  /** Có giá trị khi đang chạy: không đóng được nữa. */
  progress: { done: number; total: number } | null;
  onCancel: () => void;
  onConfirm: (reason: string) => void;
}

/** Xác nhận khoá hoặc xoá hàng loạt. Xoá thì phải gõ đúng số tài khoản. */
export default function AdminBulkDialog({ locale, kind, users, skipped, progress, onCancel, onConfirm }: Props) {
  const t = account[locale];
  const ref = useRef<HTMLDialogElement>(null);
  const [text, setText] = useState('');
  const titleId = useId();
  const inputId = useId();
  const n = users.length;
  const ready = kind === 'ban' || text.trim() === String(n);
  useEffect(() => ref.current?.showModal(), []);

  return (
    <dialog
      ref={ref}
      className="setup-dialog admin-dialog"
      aria-labelledby={titleId}
      onCancel={(e) => progress && e.preventDefault()}
      onClose={onCancel}
    >
      <div className="dialog-head">
        <h2 id={titleId}>{fmt(kind === 'ban' ? t.bulkBan : t.bulkDelete, { n })}</h2>
        <IconButton size="sm" variant="ghost" icon="close" label={t.cancel} disabled={!!progress} onClick={() => ref.current?.close()} />
      </div>
      <p>{kind === 'ban' ? t.bulkBanIntro : t.bulkDeleteIntro}</p>
      <ul className="admin-names">
        {users.map((u) => (
          <li key={u.id}>
            <strong>{u.displayName}</strong>
            {u.emails.length > 0 && <span className="admin-note">{u.emails.join(', ')}</span>}
          </li>
        ))}
      </ul>
      {skipped > 0 && <p className="hint">{fmt(t.bulkSkipped, { n: skipped })}</p>}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (ready && !progress) onConfirm(text.trim());
        }}
      >
        <div className="field">
          <label htmlFor={inputId}>{kind === 'ban' ? t.banReasonLabel : fmt(t.bulkTypeCount, { n })}</label>
          <input
            id={inputId}
            value={text}
            autoComplete="off"
            disabled={!!progress}
            {...(kind === 'delete' ? { inputMode: 'numeric' as const, maxLength: 4 } : { maxLength: 500 })}
            onChange={(e) => setText(e.target.value)}
          />
        </div>
        <div className="btn-row">
          <button type="submit" className="btn btn-danger-solid" disabled={!ready || !!progress}>
            <Icon name={kind === 'ban' ? 'lock' : 'trash'} size={18} />
            {fmt(kind === 'ban' ? t.bulkBan : t.bulkDelete, { n })}
          </button>
          <button type="button" className="btn" disabled={!!progress} onClick={() => ref.current?.close()}>{t.cancel}</button>
          <span role="status">{progress && fmt(t.bulkProgress, progress)}</span>
        </div>
      </form>
    </dialog>
  );
}
