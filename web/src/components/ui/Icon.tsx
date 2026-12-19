const paths = {
  dashboard: 'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  briefcase: 'M3 7h18v13H3z M8 7V4h8v3 M3 12h18 M10 12v2h4v-2',
  user: 'M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0z M4 21v-2a4 4 0 0 1 4-4h8a4 4 0 0 1 4 4v2',
  users: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2 M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0z M22 21v-2a4 4 0 0 0-3-4 M17 3a4 4 0 0 1 0 8',
  logout: 'M10 17l5-5-5-5 M15 12H3 M13 3h6a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-6',
  file: 'M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z M14 3v6h6 M8 13h8 M8 16h6',
  clipboard: 'M8 5H5v16h14V5h-3 M8 3h8v4H8z M8 12h8 M8 16h6',
  calendar: 'M4 6h16v14H4z M8 3v6 M16 3v6 M4 11h16 M8 15h1 M12 15h1 M16 15h1',
  check: 'm5 12 4 4L19 6',
  clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z M12 7v5l3 2',
  info: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z M12 11v5 M12 8h.01',
  alert: 'M10.3 4.5 3 17a2 2 0 0 0 1.7 3h14.6a2 2 0 0 0 1.7-3L13.7 4.5a2 2 0 0 0-3.4 0z M12 9v4 M12 16h.01',
  close: 'm6 6 12 12 M18 6 6 18',
  chevronRight: 'm9 6 6 6-6 6',
  arrowRight: 'M4 12h15 m-6-6 6 6-6 6',
  arrowLeft: 'M20 12H5 m6-6-6 6 6 6',
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0z m-2 5 5 5',
  pin: 'M20 10c0 5-8 11-8 11s-8-6-8-11a8 8 0 0 1 16 0z M15 10a3 3 0 1 1-6 0 3 3 0 0 1 6 0z',
  building: 'M4 21h16 M6 21V4h12v17 M10 8h.01 M14 8h.01 M10 12h.01 M14 12h.01 M10 16h.01 M14 16h.01',
  upload: 'M12 16V4 m-5 5 5-5 5 5 M4 15v5h16v-5',
  download: 'M12 4v12 m-5-5 5 5 5-5 M4 16v4h16v-4',
  lock: 'M5 10h14v11H5z M8 10V7a4 4 0 0 1 8 0v3 M12 14v3',
  mail: 'M3 5h18v14H3z m0 1 9 7 9-7',
  eye: 'M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6z M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0z',
  eyeOff: 'm3 3 18 18 M10 6a13 13 0 0 1 12 6 14 14 0 0 1-3 3.5 M6 7a15 15 0 0 0-4 5s3.5 6 10 6c1.5 0 2.8-.3 4-.7 M10 10a3 3 0 0 0 4 4',
  settings: 'M12 3v2 M12 19v2 M3 12h2 M19 12h2 M5.6 5.6 7 7 m10 10 1.4 1.4 M5.6 18.4 7 17M17 7l1.4-1.4 M19 12a7 7 0 1 1-14 0 7 7 0 0 1 14 0z M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0z',
  sliders: 'M4 6h5 m4 0h7 M4 12h10 m4 0h2 M4 18h2 m4 0h10 M9 4v4 m5 2v4 M6 16v4',
  sparkles: 'm12 3 1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z M19 14v6 m-3-3h6',
  chart: 'M3 3v18h18 M8 16v-4 M13 16V7 M18 16V9',
  plus: 'M12 5v14 M5 12h14',
  message: 'M4 4h16v12H9l-5 4z M8 8h8 M8 12h6',
  shield: 'M12 3 4 6v5c0 5 3.6 8.6 8 10 4.4-1.4 8-5 8-10V6z m-4 9 3 3 5-5',
  list: 'M8 6h12 M8 12h12 M8 18h12 M4 6h.01 M4 12h.01 M4 18h.01',
  edit: 'm13 6 5 5 M4 20l5-1 11-11-5-5L4 14z',
  userMinus: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2 M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0z M16 10h6',
  userPlus: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2 M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0z M19 8v6 M16 11h6',
  key: 'M15 12a5 5 0 1 1 5 5l-2-2-6 6H8v-4l6-6 M18 9h.01',
  refresh: 'M20 10a8 8 0 0 0-14-4L3 9 M3 4v5h5 M4 14a8 8 0 0 0 14 4l3-3 M21 20v-5h-5',
  archive: 'M3 4h18v5H3z M5 9v11h14V9 M10 13h4',
  send: 'M3 4 21 12 3 20l3-8-3-8z M6 12h15',
  more: 'M5 12h.01 M12 12h.01 M19 12h.01',
  filter: 'M3 5h18l-7 8v5l-4 2v-7z',
  sun: 'M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0z M12 2v2 M12 20v2 M2 12h2 M20 12h2 M5 5l1.5 1.5 M17.5 17.5 19 19 M5 19l1.5-1.5 M17.5 6.5 19 5',
  moon: 'M20 15a8 8 0 0 1-11-11 8 8 0 1 0 11 11z',
  monitor: 'M3 4h18v13H3z M12 17v4 M8 21h8',
  menu: 'M4 6h16 M4 12h16 M4 18h16',
  chevronDown: 'm6 9 6 6 6-6',
  chevronLeft: 'm15 6-6 6 6 6',
  trash: 'M4 7h16 M9 7V4h6v3 M6 7l1 13h10l1-13 M10 10v7 M14 10v7',
  eyeCheck: 'M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6z m7 0 2 2 4-4',
  minus: 'M5 12h14',
  listChecks: 'm3 6 2 2 3-4 M11 6h9 M4 13h3 M11 13h9 M4 20h3 M11 20h9',
} as const

export type IconName = keyof typeof paths

export function Icon({ name, size = 18 }: { readonly name: IconName; readonly size?: number }) {
  return (
    <svg aria-hidden="true" focusable="false" width={size} height={size} viewBox="0 0 24 24"
      fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round">
      <path d={paths[name]} />
    </svg>
  )
}
