import Icon, { type IconName } from './Icon';

export type Tone = 'accent' | 'ok' | 'warn' | 'danger' | 'neutral';

/** Trạng thái dạng biểu tượng trong hình tròn; luôn có tên cho trình đọc màn hình và khi rê chuột. */
export default function StatusIcon({ icon, tone = 'neutral', label }: { icon: IconName; tone?: Tone; label: string }) {
  return (
    <span className={`status-icon tone-${tone}`} title={label}>
      <Icon name={icon} size={16} label={label} />
    </span>
  );
}
