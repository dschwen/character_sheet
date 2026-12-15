/** Line icons for buttons, drawn on a 24 by 24 grid. Sheet data names them by key. */
export const iconPaths = {
  open: "M13 5h6v6m0-6-9 9m7-1v5a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1h5",
  edit: "m13.5 6.5 4 4M5 19l1-5L16.5 3.5a1.4 1.4 0 0 1 2 0l2 2a1.4 1.4 0 0 1 0 2L10 18l-5 1Z",
  download: "M12 3v12m-4-4 4 4 4-4M5 16v4h14v-4",
  upload: "M12 16V4m-4 4 4-4 4 4M5 16v4h14v-4",
  delete: "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5m4-5v5",
  unassign: "M12 5H6v14h6m2-3 4-4-4-4m-3 4h7",
  plus: "M12 5v14M5 12h14",
  minus: "M5 12h14",
  "new-character": "M14 19a5 5 0 0 0-10 0M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7m9-3v6m-3-3h6",
  d20: "M12 2.5 20.5 7.3v9.4L12 21.5l-8.5-4.8V7.3Zm0 0-5 11h10Zm-8.5 4.8L7 13.5m13.5-6.2L17 13.5M7 13.5l5 8 5-8",
} as const;

export type IconName = keyof typeof iconPaths;
export const iconNames = Object.keys(iconPaths) as [IconName, ...IconName[]];
