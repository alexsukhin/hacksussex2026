export const DAY = 86400000;
export const $ = (id) => document.getElementById(id);

export const fmt = (n, digits = 0) =>
  Number(n).toLocaleString('en-GB', { minimumFractionDigits: digits, maximumFractionDigits: digits });
export const plural = (n, word) => `${fmt(n)} ${word}${n === 1 ? '' : 's'}`;

export const asDate = (iso) => new Date(`${iso}T12:00:00Z`);
export const toIso = (time) => new Date(time).toISOString().slice(0, 10);
export const dayName = (iso, style) => asDate(iso).toLocaleDateString('en-GB', { timeZone: 'UTC', ...style });
export const shortDay = (iso) => dayName(iso, { day: 'numeric', month: 'short' });

// Anything that came from a person or another service goes through this before it reaches innerHTML.
const escapes = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => escapes[c]);
