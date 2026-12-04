'use client'

import { useEffect, useState } from 'react'
import {
  applyDesktopTheme,
  isDesktopDark,
  readDesktopTheme,
  THEME_CHANGE_EVENT,
} from '@/lib/desktop-theme'
import styles from './ThemeSwitch.module.css'

const DOT = <circle cx={50} cy={50} r={50} />
const STAR_PATH =
  'M 0 10 C 10 10,10 10 ,0 10 C 10 10 , 10 10 , 10 20 C 10 10 , 10 10 , 20 10 C 10 10 , 10 10 , 10 0 C 10 10,10 10 ,0 10 Z'

/** Sun/moon light–dark switch for the desktop header. */
export default function ThemeSwitch() {
  const [dark, setDark] = useState(false)

  useEffect(() => {
    const sync = () => setDark(isDesktopDark(readDesktopTheme()))
    sync()
    // Follow changes made on the Settings page or by the operating system.
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    window.addEventListener(THEME_CHANGE_EVENT, sync)
    media.addEventListener('change', sync)
    return () => {
      window.removeEventListener(THEME_CHANGE_EVENT, sync)
      media.removeEventListener('change', sync)
    }
  }, [])

  return (
    <label className={styles.switch} title={dark ? 'Switch to light mode' : 'Switch to dark mode'}>
      <input
        className={styles.input}
        type="checkbox"
        role="switch"
        aria-label="Dark mode"
        checked={dark}
        onChange={(event) => {
          setDark(event.target.checked)
          applyDesktopTheme(event.target.checked ? 'Dark' : 'Light')
        }}
      />
      <div className={`${styles.slider} ${styles.round}`} aria-hidden="true">
        <div className={styles.sunMoon}>
          <svg className={`${styles.moonDot} ${styles.moonDot1}`} viewBox="0 0 100 100">
            {DOT}
          </svg>
          <svg className={`${styles.moonDot} ${styles.moonDot2}`} viewBox="0 0 100 100">
            {DOT}
          </svg>
          <svg className={`${styles.moonDot} ${styles.moonDot3}`} viewBox="0 0 100 100">
            {DOT}
          </svg>
          <svg className={`${styles.lightRay} ${styles.lightRay1}`} viewBox="0 0 100 100">
            {DOT}
          </svg>
          <svg className={`${styles.lightRay} ${styles.lightRay2}`} viewBox="0 0 100 100">
            {DOT}
          </svg>
          <svg className={`${styles.lightRay} ${styles.lightRay3}`} viewBox="0 0 100 100">
            {DOT}
          </svg>
          <svg className={`${styles.cloudDark} ${styles.cloud1}`} viewBox="0 0 100 100">
            {DOT}
          </svg>
          <svg className={`${styles.cloudDark} ${styles.cloud2}`} viewBox="0 0 100 100">
            {DOT}
          </svg>
          <svg className={`${styles.cloudDark} ${styles.cloud3}`} viewBox="0 0 100 100">
            {DOT}
          </svg>
          <svg className={`${styles.cloudLight} ${styles.cloud4}`} viewBox="0 0 100 100">
            {DOT}
          </svg>
          <svg className={`${styles.cloudLight} ${styles.cloud5}`} viewBox="0 0 100 100">
            {DOT}
          </svg>
          <svg className={`${styles.cloudLight} ${styles.cloud6}`} viewBox="0 0 100 100">
            {DOT}
          </svg>
        </div>
        <div className={styles.stars}>
          {[styles.star1, styles.star2, styles.star3, styles.star4].map((position) => (
            <svg key={position} className={`${styles.star} ${position}`} viewBox="0 0 20 20">
              <path d={STAR_PATH} />
            </svg>
          ))}
        </div>
      </div>
    </label>
  )
}
