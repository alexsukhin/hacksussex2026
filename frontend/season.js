// Water the crops used, against the water they got.
import { $, fmt, plural, shortDay } from './format.js';

export function drawSeason(s) {
  const weeks = s.weeks.filter((w) => w.days === 7);
  $('season-table').hidden = weeks.length < 2;
  if (weeks.length < 2) {
    $('season-text').textContent = 'The chart starts after two full weeks of crops and weather.';
    $('chart').replaceChildren();
    return;
  }
  $('season-text').textContent = summary(s);
  drawChart(weeks);
  $('season-table').lastElementChild.innerHTML = `<table>
    <thead><tr><th scope="col">Week of, in mm</th><th scope="col">Crops used</th><th scope="col">Irrigation</th><th scope="col">Rain</th></tr></thead>
    <tbody>${weeks.map((w) => `<tr><th scope="row">${shortDay(w.week)}</th><td>${fmt(w.crop_use_mm, 1)}</td><td>${fmt(w.irrigation_mm, 1)}</td><td>${fmt(w.rain_mm, 1)}</td></tr>`).join('')}</tbody></table>`;
}

function summary(s) {
  const compared = s.avoided_m3 >= 0 ? `${fmt(s.avoided_m3)} m³ less` : `${fmt(-s.avoided_m3)} m³ more`;
  return (
    `${fmt(s.pumped_m3)} m³ pumped since ${shortDay(s.start)}. That is an estimated ${compared} than replacing ` +
    'all the water the crops used and ignoring the rain.' +
    (s.avoided_gbp == null ? '' : ` At your water price the difference is about £${fmt(s.avoided_gbp)}.`) +
    (s.avoided_kwh == null ? '' : ` Pumping it would take about ${fmt(s.avoided_kwh)} kWh.`) +
    (s.missing_weather_days ? ` ${plural(s.missing_weather_days, 'day')} without weather not counted.` : '')
  );
}

function drawChart(weeks) {
  const narrow = $('chart').clientWidth < 600;
  const [W, H] = narrow ? [360, 230] : [1032, 250];
  const left = 30, right = 4, top = 12, bottom = 28;
  const highest = Math.max(...weeks.map((w) => Math.max(w.crop_use_mm, w.rain_mm + w.irrigation_mm)));
  const step = highest > 40 ? 20 : 10;
  const max = Math.ceil(highest / step) * step;
  const slot = (W - left - right) / weeks.length;
  const bar = Math.min(24, slot * 0.6);
  const x = (i) => left + slot * (i + 0.5);
  const y = (mm) => top + (H - top - bottom) * (1 - mm / max);
  const labelEvery = Math.ceil(weeks.length / (narrow ? 4 : 10));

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
