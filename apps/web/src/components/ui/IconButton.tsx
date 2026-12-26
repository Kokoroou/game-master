import type { AnchorHTMLAttributes, ButtonHTMLAttributes, Ref } from 'react';
import Icon, { type IconName } from './Icon';

interface Base {
  icon: IconName;
  /** Tên của nút: thành `aria-label` và `title`, vì trên nút không có chữ. */
  label: string;
  size?: 'md' | 'sm';
  variant?: 'primary' | 'danger' | 'danger-solid' | 'ghost';
  filled?: boolean;
  className?: string;
}
type AsButton = Base & { href?: undefined; ref?: Ref<HTMLButtonElement> } & Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'aria-label' | 'title' | 'children'>;
type AsLink = Base & { href: string; ref?: Ref<HTMLAnchorElement> } & Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'aria-label' | 'title' | 'children' | 'href'>;

/** Nút chỉ có biểu tượng (44×44, hoặc 36×36 với `size="sm"`); có `href` thì là liên kết. */
export default function IconButton({ icon, label, size = 'md', variant, filled = false, className, ...rest }: AsButton | AsLink) {
  const cls = ['btn', 'btn-icon', size === 'sm' && 'btn-sm', variant && `btn-${variant}`, className].filter(Boolean).join(' ');
  const inner = <Icon name={icon} size={size === 'sm' ? 18 : 20} filled={filled} />;
  if (rest.href !== undefined) return <a {...rest} className={cls} aria-label={label} title={label}>{inner}</a>;
  return <button type="button" {...rest} className={cls} aria-label={label} title={label}>{inner}</button>;
}
