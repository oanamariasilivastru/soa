import type { ReactNode } from 'react';
import { initials } from '../../shared/format';
import { ICONS, type IconName } from '../../shared/icons';

export function Icon({ name }: { name: IconName }) {
  return (
    <svg className="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {ICONS[name].map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  );
}

export function Avatar({ name }: { name: string }) {
  return <span className="avatar" aria-hidden="true">{initials(name)}</span>;
}

export function CardHeader({ icon, title, children }: { icon: IconName; title: string; children?: ReactNode }) {
  return (
    <header className="card-header">
      <div className="card-title">
        <span className="icon-tile">
          <Icon name={icon} />
        </span>
        <h2>{title}</h2>
      </div>
      {children}
    </header>
  );
}
