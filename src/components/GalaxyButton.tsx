/* From Uiverse.io by zaby_4213 - https://uiverse.io/zaby_4213/tough-lionfish-7
   MIT License, Copyright (c) zaby_4213 (Ferro) */

import type { ButtonHTMLAttributes, ReactNode } from 'react'

/**
 * The "galaxy" button (Uiverse "tough-lionfish-7"): a dark button with a
 * rotating nebula glow and drifting stars, in its original colours. Used for
 * "Convert to deal" on desktop and phone. Styles: `.galaxy-btn` in styles.css.
 */
export function GalaxyButton({
  children,
  className = '',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { children: ReactNode }) {
  return (
    <button type="button" className={`galaxy-btn ${className}`} {...props}>
      <span className="galaxy-btn__content">
        <span className="galaxy-btn__text">{children}</span>
        <svg className="galaxy-btn__icon" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
          <path fill="none" d="M0 0h24v24H0z" />
          <path
            d="M13 14h-2a8.999 8.999 0 0 0-7.968 4.81A10.136 10.136 0 0 1 3 18C3 12.477 7.477 8 13 8V3l10 8-10 8v-5z"
            fill="currentColor"
          />
        </svg>
      </span>
      <span className="galaxy-btn__glow" aria-hidden="true" />
      <span className="galaxy-btn__stars" aria-hidden="true" />
    </button>
  )
}
