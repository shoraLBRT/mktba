import { useState } from 'react';
import { UserRound } from 'lucide-react';
import { authorInitial } from '../shared/authorInitial';

type AvatarProps = {
  /** The person's public name; without one the circle holds an icon. */
  name: string | null | undefined;
  url: string | null | undefined;
  /** The picture's text; empty where the name stands beside it. */
  alt?: string;
  /** Side of the box in CSS pixels, reserved whether or not the image loads; the letter takes the text size around. */
  size: number;
};

/**
 * A person's picture in a fixed round box. The address may be whatever the person typed, so it is
 * loaded lazily and without a referrer; while it is missing, still loading or broken the box shows
 * the first letter of the name instead.
 */
export const Avatar = ({ name, url, alt = '', size }: AvatarProps) => {
  const [failed, setFailed] = useState(false);

  return (
    <span
      className="relative flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-[var(--color-border-soft)] font-semibold text-[var(--color-brand-forest)]"
      style={{ width: size, height: size }}
    >
      {name ? <span aria-hidden="true">{authorInitial(name)}</span> : <UserRound size={size / 2} aria-hidden="true" />}
      {url && !failed ? (
        <img
          // An image that failed before hydration never fires `onError` for React: check it once mounted.
          ref={(image) => {
            if (image?.complete && image.naturalWidth === 0) setFailed(true);
          }}
          src={url}
          alt={alt}
          width={size}
          height={size}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className="absolute inset-0 h-full w-full object-cover"
        />
      ) : null}
    </span>
  );
};
