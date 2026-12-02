/** 75 → "1 min", 4500 → "1 h 15 min", 20 → "20 s" */
export const fmtWatch = (s: number) => (s < 60 ? `${s} s` : s < 3600 ? `${Math.floor(s / 60)} min` : `${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} min`);
