// The Statistics page: four headline figures, the weekly chart and each field's record.
import { $, dayName, esc, fmt, plural, shortDay } from './format.js';
import { rates } from './setup.js';

const ICONS = {
  water: '<path d="M12 3c4 5 6.500 8 6.500 11.500a6.500 6.500 0 0 1-13 0C5.500 11 8 8 12 3Z"/>',
  cost: '<path d="M17 7.500C16.500 5.300 15 4 13 4c-2.600 0-4.200 1.800-4.200 4.500 0 4 1.700 6-1.800 10.500h10.500M6.500 12.500H14"/>',
  energy: '<path d="M13.500 3 6 13.500h5L10 21l8-11h-5.500Z"/>',
  optimal: '<path d="M12 21V10m0 1c0-4.500-3-7-8-7 0 5 3 7 8 7Zm0 4c0-3.500 2.500-6 8-6 0 4.500-3 6-8 6Z"/>',
};

const figure = (kind, value, label, note) => `
  <div class="figure ${kind}">
    <svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[kind]}</svg>
    <div><strong>${value}</strong><b>${label}</b><span>${note}</span></div>
  </div>`;

function figures(s, options) {
  const { price, energy, example } = rates(options);
  const known = s.weeks.length > 0;
  const less = s.avoided_m3 >= 0;
  const amount = Math.abs(s.avoided_m3);
  const word = less ? 'saved' : 'extra';
  const rate = example ? 'example rate' : 'your rate';
  const unset = 'Add your rate under Configuration';
  const none = '<span class="none">No data yet</span>';

  return (
    figure('water', known ? `${fmt(amount)} m³` : none, `Water ${word}`, 'Estimate, against replacing all the water the crops used') +
    figure('cost', price == null ? '<span class="none">No rate</span>' : known ? `£${fmt(amount * price)}` : none, `Water cost ${word}`,
      price == null ? unset : `Estimate, at ${example ? 'an' : ''} ${rate} of £${fmt(price, 2)} per m³`) +
    figure('energy', energy == null ? '<span class="none">No rate</span>' : known ? `${fmt(amount * energy)} kWh` : none, `Pumping energy ${word}`,
      energy == null ? unset : `Estimate, at ${example ? 'an' : ''} ${rate} of ${fmt(energy, 2)} kWh per m³`) +
    figure('optimal', s.good_days_pct == null ? none : `${s.good_days_pct}%`, 'In the optimal range', 'Share of field days, from the sensor readings')
  );
}

function breakdown(fields) {
  if (!fields.length) return '<p class="quiet">No fields have a crop, planting date and area yet.</p>';
  return fields
    .map((f) => `<div class="record">
      <span><b>${esc(f.name)}</b><small>${esc(f.crop_label)}</small></span>
      <span class="bar fine"><i style="width:${f.good_days_pct ?? 0}%"></i></span>
      <span class="share">${f.good_days_pct == null ? 'No data' : `${f.good_days_pct}%`}</span>
      <span class="pumped">${fmt(f.pumped_m3)} m³</span>
    </div>`)
    .join('');
}

export function drawSeason(s, options) {
  const sameYear = s.start.slice(0, 4) === s.end.slice(0, 4);
  const start = sameYear ? shortDay(s.start) : dayName(s.start, { day: 'numeric', month: 'short', year: 'numeric' });
  $('period-text').textContent = `${start} to ${dayName(s.end, { day: 'numeric', month: 'short', year: 'numeric' })}, from the same calculation as the advice`;
  $('figures').innerHTML = figures(s, options);
  $('breakdown').innerHTML = breakdown(s.fields);

  const weeks = s.weeks.filter((w) => w.days === 7);
  $('season-table').hidden = weeks.length < 2;
  if (weeks.length < 2) {
    $('season-text').textContent = 'The chart starts after two full weeks of crops and weather.';
    $('chart').replaceChildren();
    return;
  }
  $('season-text').textContent =
    `${fmt(s.pumped_m3)} m³ was pumped. Replacing everything the crops used, and ignoring the rain, would have taken ${fmt(s.replace_all_m3)} m³.` +
    (s.missing_weather_days ? ` ${plural(s.missing_weather_days, 'day')} without weather not counted.` : '');
  drawChart(weeks);
  $('season-table').lastElementChild.innerHTML = `<table>
    <thead><tr><th scope="col">Week of, in mm</th><th scope="col">Crops used</th><th scope="col">Irrigation</th><th scope="col">Rain</th></tr></thead>
    <tbody>${weeks.map((w) => `<tr><th scope="row">${shortDay(w.week)}</th><td>${fmt(w.crop_use_mm, 1)}</td><td>${fmt(w.irrigation_mm, 1)}</td><td>${fmt(w.rain_mm, 1)}</td></tr>`).join('')}</tbody></table>`;
}

function drawChart(weeks) {
  const W = Math.max(240, $('chart').clientWidth);
  const H = 280;
  const left = 30, right = 4, top = 12, bottom = 28;
  const highest = Math.max(...weeks.map((w) => Math.max(w.crop_use_mm, w.rain_mm + w.irrigation_mm)));
  const step = highest > 40 ? 20 : 10;
  const max = Math.ceil(highest / step) * step;
  const slot = (W - left - right) / weeks.length;
  const bar = Math.min(24, slot * 0.6);
  const x = (i) => left + slot * (i + 0.5);
  const y = (mm) => top + (H - top - bottom) * (1 - mm / max);
  const labelEvery = Math.ceil(weeks.length / Math.max(2, Math.floor(W / 85)));

  let grid = '';
  for (let mm = 0; mm <= max; mm += step) {
    grid += `<line class="grid" x1="${left}" x2="${W - right}" y1="${y(mm)}" y2="${y(mm)}"/>
      <text x="${left - 8}" y="${y(mm) + 5}" text-anchor="end">${mm}</text>`;
  }
  const bars = weeks.map((w, i) => {
    const gap = w.rain_mm > 0.5 && w.irrigation_mm > 0.5 ? 2 : 0;
    const rainTop = y(w.rain_mm);
    const stackTop = y(w.rain_mm + w.irrigation_mm);
    return `<rect x="${x(i) - bar / 2}" width="${bar}" y="${rainTop}" height="${y(0) - rainTop}" fill="var(--sky)"/>
      <rect x="${x(i) - bar / 2}" width="${bar}" y="${stackTop}" height="${Math.max(0, rainTop - stackTop - gap)}" fill="var(--wet-ink)"/>
      ${i % labelEvery ? '' : `<text x="${x(i)}" y="${H - 6}" text-anchor="middle">${shortDay(w.week)}</text>`}`;
  });
  const points = weeks.map((w, i) => `${x(i)},${y(w.crop_use_mm)}`).join(' ');
  const line = (colour, width) => `<polyline points="${points}" fill="none" stroke="${colour}" stroke-width="${width}" stroke-linejoin="round"/>`;
  const hits = weeks.map((_, i) => `<rect class="hit" data-week="${i}" x="${left + slot * i}" width="${slot}" y="${top}" height="${H - top - bottom}"/>`);

  $('chart').innerHTML = `
    <div class="legend">
      <span><i class="stroke" style="background:var(--leaf)"></i>Crops used</span>
      <span><i style="background:var(--wet-ink)"></i>Irrigation</span>
      <span><i style="background:var(--sky)"></i>Useful rain</span>
      <span class="small">mm a week reaching the roots, farm average</span>
    </div>
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Weekly water used by the crops against irrigation and rain. The table below has the same numbers.">
      ${grid}${bars.join('')}${line('var(--card)', 6)}${line('var(--leaf)', 2.5)}${hits.join('')}
    </svg>
    <div id="tip" hidden></div>`;

  const tip = $('tip');
  const svg = $('chart').querySelector('svg');
  svg.onpointermove = svg.onpointerdown = (event) => {
    const hit = event.target.closest('.hit');
    if (!hit) return;
    const w = weeks[hit.dataset.week];
    tip.innerHTML = `Week of ${shortDay(w.week)}<br>Crops used ${fmt(w.crop_use_mm)} mm<br>Irrigation ${fmt(w.irrigation_mm)} mm<br>Rain ${fmt(w.rain_mm)} mm`;
    tip.hidden = false;
    const at = (x(+hit.dataset.week) / W) * svg.clientWidth;
    tip.style.left = `${at > svg.clientWidth / 2 ? at - tip.offsetWidth - 16 : at + 16}px`;
  };
  svg.onpointerleave = () => (tip.hidden = true);
}
