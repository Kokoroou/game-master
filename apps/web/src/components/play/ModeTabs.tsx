import { useId } from 'react';
import type { Locale } from '../../i18n';
import { online } from '../../i18n/online';
import Icon from '../ui/Icon';
import IconChoice from './IconChoice';

export type PlayMode = 'local' | 'online';

/** Chuyển giữa chơi với bot / trên cùng thiết bị và chơi với người trực tuyến (bước "trước ván" của /play). */
export default function ModeTabs({ mode, onChange, locale }: { mode: PlayMode; onChange: (m: PlayMode) => void; locale: Locale }) {
  const T = online[locale];
  return (
    <IconChoice
      legend={T.modeLabel}
      name={`${useId()}-mode`}
      look="bar"
      value={mode}
      onChange={onChange}
      options={[
        { value: 'local', label: T.modeLocal, icon: <Icon name="bot" /> },
        { value: 'online', label: T.modeOnline, icon: <Icon name="globe" /> },
      ]}
    />
  );
}
