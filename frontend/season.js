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

// What a cubic metre costs to buy and pump, or null without a water price.
function costPerM3({ price, energy, power }) {
  if (price == null) return null;
  return price + (energy ?? 0) * (power ?? 0);
}

function figures(s, options) {
  const own = rates(options);
  const cost = costPerM3(own);
  const compared = s.saved_m3 != null;
  const word = s.saved_m3 < 0 ? 'Extra' : 'Saved';
  const amount = Math.abs(s.saved_m3);
  const at = own.example ? 'Estimate, at example rates' : 'Estimate, at your rates';
  const none = '<span class="none">No data yet</span>';
  const noRate = '<span class="none">No rate</span>';
  const unset = 'Add your rate under Configuration';

  return (
    figure('water', compared ? `${fmt(amount)} m³` : none, `${word} water`, `Estimate, against a fixed ${fmt(s.weekly_schedule_mm)} mm a week`) +
    figure('cost', cost == null ? noRate : compared ? `£${fmt(amount * cost)}` : none, `${word} cost`, cost == null ? unset : `${at} for ${own.energy && own.power ? 'water and pumping' : 'water'}`) +
    figure('energy', own.energy == null ? noRate : compared ? `${fmt(amount * own.energy)} kWh` : none, `${word} pumping energy`, own.energy == null ? unset : at) +
    figure('optimal', s.good_days_pct == null ? none : `${s.good_days_pct}%`, 'In the optimal range', 'Share of field days, from the sensor readings')
  );
}

function basis(s, options) {
  const { price, energy, power, example } = rates(options);
  const parts = [
    price != null && `water at £${fmt(price, 2)} per m³`,
    energy != null && `pumping at ${fmt(energy, 2)} kWh per m³`,
    power != null && `electricity at £${fmt(power, 2)} per kWh`,
  ].filter(Boolean);
  const totals =
    s.saved_m3 == null
      ? 'No crop met both conditions in this period, so there is nothing to compare.'
      : `On those days the schedule would have pumped ${fmt(s.schedule_m3)} m³, and these fields had ${fmt(s.compared_m3)} m³.` +
        (s.saved_m3 < 0 ? ' They had more because the advice follows the weather and the schedule does not.' : '');
  return `<p>Watering by the calendar: ${fmt(s.weekly_schedule_mm)} mm on every field each week while its crop covers the ground, whatever the weather, in the summer half of the year. ${totals}</p>
    <p class="hint">Trials near Dundee put a potato crop's typical need at about 25 mm a week in July and August
      (<a href="https://www.fwi.co.uk/arable/growers-encouraged-to-make-plans-for-irrigation">Farmers Weekly</a>). Using it for every crop is our simplification.
      ${parts.length ? `${example ? 'Example rates' : 'Your rates'}: ${parts.join(', ')}.` : ''}</p>`;
}

function breakdown(fields) {
  if (!fields.length) return '<p class="quiet">No fields have a crop, planting date and area yet.</p>';
  return fields
    .map((f) => `<div class="record">
      <span><b>${esc(f.name)}</b><small>${esc(f.crop_label)}</small></span>
      <span class="bar fine"><i style="width:${f.good_days_pct ?? 0}%"></i></span>
      <span class="share">${f.good_days_pct == null ? 'No data' : `${f.good_days_pct}%`}</span>
      <span class="pumped">${fmt(f.pumped_m3)} m³<small>${f.saved_m3 == null ? '' : `${fmt(Math.abs(f.saved_m3))} ${f.saved_m3 < 0 ? 'extra' : 'saved'}`}</small></span>
    </div>`)
    .join('');
}

export function drawSeason(s, options) {
  const sameYear = s.start.slice(0, 4) === s.end.slice(0, 4);
  const start = sameYear ? shortDay(s.start) : dayName(s.start, { day: 'numeric', month: 'short', year: 'numeric' });
  $('period-text').textContent = `${start} to ${dayName(s.end, { day: 'numeric', month: 'short', year: 'numeric' })}, from the same calculation as the advice`;
  $('figures').innerHTML = figures(s, options);
  $('breakdown').innerHTML = breakdown(s.fields);
  $('basis').innerHTML = basis(s, options);
  $('chart-title').textContent = s.daily ? 'Daily water use' : 'Weekly water use';

  const bars = s.bars.filter((b) => s.daily || b.days === 7);
  $('season-table').hidden = bars.length < 2;
  if (bars.length < 2) {
    $('season-text').textContent = `The chart starts after two full ${s.daily ? 'days' : 'weeks'} of crops and weather.`;
    $('chart').replaceChildren();
    return;
  }
  $('season-text').textContent =
    `${fmt(s.pumped_m3)} m³ was pumped in this period.` +
    (s.missing_weather_days ? ` ${plural(s.missing_weather_days, 'day')} without weather not counted.` : '');
  drawChart(bars, s.daily);
  $('season-table').lastElementChild.innerHTML = `<table>
    <thead><tr><th scope="col">${s.daily ? 'Day' : 'Week of'}, in mm</th><th scope="col">Crops used</th><th scope="col">Irrigation</th><th scope="col">Rain</th></tr></thead>
    <tbody>${bars.map((w) => `<tr><th scope="row">${shortDay(w.start)}</th><td>${fmt(w.crop_use_mm, 1)}</td><td>${fmt(w.irrigation_mm, 1)}</td><td>${fmt(w.rain_mm, 1)}</td></tr>`).join('')}</tbody></table>`;
}

function drawChart(bars, daily) {
  const W = Math.max(240, $('chart').clientWidth);
  const H = 280;
  const left = 30, right = 4, top = 12, bottom = 28;
  const highest = Math.max(...bars.map((w) => Math.max(w.crop_use_mm, w.rain_mm + w.irrigation_mm)));
  const step = [2, 5, 10, 20, 50].find((size) => highest / size <= 5) ?? 100;
  const max = Math.ceil(highest / step) * step;
  const slot = (W - left - right) / bars.length;
  const bar = Math.min(24, slot * 0.6);
  const x = (i) => left + slot * (i + 0.5);
  const y = (mm) => top + (H - top - bottom) * (1 - mm / max);
  const labelEvery = Math.ceil(bars.length / Math.max(2, Math.floor(W / 85)));

  let grid = '';
  for (let mm = 0; mm <= max; mm += step) {
    grid += `<line class="grid" x1="${left}" x2="${W - right}" y1="${y(mm)}" y2="${y(mm)}"/>
      <text x="${left - 8}" y="${y(mm) + 5}" text-anchor="end">${mm}</text>`;
  }
  const columns = bars.map((w, i) => {
    const gap = w.rain_mm > 0.5 && w.irrigation_mm > 0.5 ? 2 : 0;
    const rainTop = y(w.rain_mm);
    const stackTop = y(w.rain_mm + w.irrigation_mm);
    return `<rect x="${x(i) - bar / 2}" width="${bar}" y="${rainTop}" height="${y(0) - rainTop}" fill="var(--sky)"/>
      <rect x="${x(i) - bar / 2}" width="${bar}" y="${stackTop}" height="${Math.max(0, rainTop - stackTop - gap)}" fill="var(--wet-ink)"/>
      ${i % labelEvery ? '' : `<text x="${x(i)}" y="${H - 6}" text-anchor="middle">${shortDay(w.start)}</text>`}`;
  });
  const points = bars.map((w, i) => `${x(i)},${y(w.crop_use_mm)}`).join(' ');
  const line = (colour, width) => `<polyline points="${points}" fill="none" stroke="${colour}" stroke-width="${width}" stroke-linejoin="round"/>`;
  const hits = bars.map((_, i) => `<rect class="hit" data-bar="${i}" x="${left + slot * i}" width="${slot}" y="${top}" height="${H - top - bottom}"/>`);

  $('chart').innerHTML = `
    <div class="legend">
      <span><i class="stroke" style="background:var(--leaf)"></i>Crops used</span>
      <span><i style="background:var(--wet-ink)"></i>Irrigation</span>
      <span><i style="background:var(--sky)"></i>Useful rain</span>
      <span class="small">mm a ${daily ? 'day' : 'week'} reaching the roots, farm average</span>
    </div>
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Water used by the crops against irrigation and rain. The table below has the same numbers.">
      ${grid}${columns.join('')}${line('var(--card)', 6)}${line('var(--leaf)', 2.5)}${hits.join('')}
    </svg>
    <div id="tip" hidden></div>`;

  const tip = $('tip');
  const svg = $('chart').querySelector('svg');
  svg.onpointermove = svg.onpointerdown = (event) => {
    const hit = event.target.closest('.hit');
    if (!hit) return;
    const w = bars[hit.dataset.bar];
    tip.innerHTML = `${daily ? '' : 'Week of '}${shortDay(w.start)}<br>Crops used ${fmt(w.crop_use_mm)} mm<br>Irrigation ${fmt(w.irrigation_mm)} mm<br>Rain ${fmt(w.rain_mm)} mm`;
    tip.hidden = false;
    const at = (x(+hit.dataset.bar) / W) * svg.clientWidth;
    tip.style.left = `${at > svg.clientWidth / 2 ? at - tip.offsetWidth - 16 : at + 16}px`;
  };
  svg.onpointerleave = () => (tip.hidden = true);
}
