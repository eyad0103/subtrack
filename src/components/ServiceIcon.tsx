import { useState } from 'react';
import type { Subscription } from '../lib/types';
import { initials } from '../lib/format';

export function ServiceIcon({ sub, size = 36 }: {
  sub: Pick<Subscription, 'name' | 'color' | 'icon'>;
  size?: number;
}) {
  const [failedIcon, setFailedIcon] = useState<string | null>(null);
  const showImage = !!sub.icon && failedIcon !== sub.icon;
  return (
    <span
      className="sub-logo"
      style={{
        width: size,
        height: size,
        background: sub.color + '22',
        color: sub.color,
        borderColor: sub.color + '33',
      }}
    >
      {showImage
        ? <img src={sub.icon} alt="" className="sub-logo-img" onError={() => setFailedIcon(sub.icon ?? null)} />
        : initials(sub.name)}
    </span>
  );
}
