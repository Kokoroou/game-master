import { useId } from 'react';
import type { Locale } from '../../i18n';
import { online } from '../../i18n/online';

export type PlayMode = 'local' | 'online';

/** Chuyển giữa chơi với bot / trên cùng thiết bị và chơi với người trực tuyến (bước "trước ván" của /play). */
export default function ModeTabs({ mode, onChange, locale }: { mode: PlayMode; onChange: (m: PlayMode) => void; locale: Locale }) {
  const T = online[locale];
  const uid = useId();
  return (
    <fieldset className="seg mode-tabs">
      <legend className="sr-only">{T.modeLabel}</legend>
      {(
        [
          ['local', T.modeLocal],
          ['online', T.modeOnline],
        ] as const
      ).map(([m, label]) => (
        <label key={m}>
          <input type="radio" name={`${uid}-mode`} checked={mode === m} onChange={() => onChange(m)} />
          <span>{label}</span>
        </label>
      ))}
    </fieldset>
  );
}
