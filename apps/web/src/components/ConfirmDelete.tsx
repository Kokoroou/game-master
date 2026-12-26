import { useId, useState } from 'react';
import { fmt, type Locale } from '../i18n';
import { account } from '../i18n/account';
import Icon from './ui/Icon';

const norm = (s: string) => s.normalize('NFC').replace(/\s+/g, ' ').trim();

/** Xác nhận xoá tài khoản: phải gõ đúng tên hiển thị thì nút mới bật. Máy chủ kiểm lại tên. */
export default function ConfirmDelete({ locale, name, busy, onDelete }: { locale: Locale; name: string; busy: boolean; onDelete: (typed: string) => void }) {
  const t = account[locale];
  const [typed, setTyped] = useState('');
  const id = useId();
  const match = norm(typed) === norm(name);
  return (
    <form
      className="confirm-delete"
      onSubmit={(e) => {
        e.preventDefault();
        if (match && !busy) onDelete(typed);
      }}
    >
      <div className="field">
        <label htmlFor={id}>{fmt(t.deleteTypeName, { name })}</label>
        <input id={id} value={typed} maxLength={80} autoComplete="off" spellCheck={false} onChange={(e) => setTyped(e.target.value)} />
      </div>
      <button type="submit" className="btn btn-danger-solid" disabled={busy || !match}>
        <Icon name="trash" size={18} />
        {busy ? t.deleting : t.deleteButton}
      </button>
    </form>
  );
}
