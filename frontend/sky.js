// The weather strip under the header. Live mode can show the next 24 hours or the days. In the demo each day is a button that moves the date,
// and the arrow keys step through them.
import { $, dayName, esc, fmt } from './format.js';

const SUN = (x, y, r) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#f0c040"/>`;
const RAYS = '<path d="M15 1v3m0 16v3M4 12h3m16 0h3M7.200 4.200l2.100 2.100m11.400 11.400 2.100 2.100m0-15.600-2.100 2.100M9.300 17.700l-2.100 2.100" stroke="#dca51f" stroke-width="1.800" stroke-linecap="round"/>';
const CLOUD = (colour, y = 0) => `<path transform="translate(0 ${y})" d="M8.500 19a4.500 4.500 0 0 1-.3-9 6 6 0 0 1 11.500-1.200A5 5 0 0 1 21 19Z" fill="${colour}"/>`;

const SKIES = {
  sun: ['Sunny', RAYS + SUN(15, 12, 5)],
  mixed: ['Sun and cloud', SUN(20, 7.5, 5) + CLOUD('#b9c6cd', 2)],
  moon: ['Clear night', '<path d="M19 15.500A7.500 7.500 0 0 1 12.500 4a8 8 0 1 0 6.500 11.500Z" fill="#8d9db0"/>'],
  cloud: ['Cloudy', CLOUD('#9dadb6')],
  rain: ['Rain', CLOUD('#8094a0', -3.5) + '<path d="m10 18-1.500 4m6.500-4-1.500 4m6.500-4-1.500 4" stroke="#1f6596" stroke-width="1.900" stroke-linecap="round"/>'],
};

let byHour = true;

const pill = (tag, name, sky, temp, rain) => `<${tag}>
  <span>${name}</span><svg viewBox="0 0 30 24" role="img" aria-label="${SKIES[sky][0]}">${SKIES[sky][1]}</svg>
  <strong>${fmt(temp)}°</strong>${rain}`;

function hourPills(hours) {
  return hours
    .map((h, i) => {
      const time = h.time.slice(11);
      const name = time === '00:00' ? dayName(h.time.slice(0, 10), { weekday: 'short' }) : time;
      const rain = `<span class="${h.rain_chance >= 20 ? 'wet' : ''}">${fmt(h.rain_chance)}%<span class="sr"> chance of rain</span></span>`;
      return `${pill(`div class="pill" ${i ? '' : 'aria-current="time"'}`, i ? name : 'Now', h.sky, h.temp, rain)}</div>`;
    })
    .join('');
}

const switcher = () => `<div class="switch" role="group" aria-label="Weather by">
  <button type="button" data-by="hour" aria-pressed="${byHour}">Hours</button>
  <button type="button" data-by="day" aria-pressed="${!byHour}">Days</button></div>`;

export function weatherStrip(farm, options) {
  const strip = $('weather');
  const focused = strip.contains(document.activeElement);
  const hours = byHour && farm.hours.length > 0;
  strip.hidden = !farm.days.length;
  strip.innerHTML =
    (farm.hours.length ? switcher() : '') +
    (hours ? hourPills(farm.hours) : farm.days.map((d) => dayPill(d, farm, options)).join(''));
  strip.onclick = (event) => {
    const by = event.target.closest('[data-by]')?.dataset.by;
    if (!by) return;
    byHour = by === 'hour';
    weatherStrip(farm, options);
    strip.querySelector('.switch [aria-pressed=true]').focus();
  };
  // Keep today in view on narrow screens without moving the page.
  const today = strip.querySelector('[aria-current]');
  if (focused && options.demo) today?.focus({ preventScroll: true });
  if (hours) strip.scrollLeft = 0;
  else if (today) strip.scrollLeft = today.offsetLeft - (strip.clientWidth - today.offsetWidth) / 2;
}

function dayPill(d, farm, options) {
  const inDemo = options.demo && d.day >= options.first_day && d.day <= options.last_day;
  const today = d.day === farm.date;
  const tag = inDemo ? `button type="button" data-day="${esc(d.day)}" tabindex="${today ? 0 : -1}"` : 'div';
  const rain = `<span class="${d.rain_mm ? 'wet' : ''}">${d.rain_mm ? `${fmt(d.rain_mm, 1)} mm` : 'Dry'}</span>`;
  const name = dayName(d.day, { weekday: 'short', day: 'numeric' });
  return `${pill(`${tag} class="pill" ${today ? 'aria-current="date"' : ''}`, name, d.sky, d.t_max, rain)}</${inDemo ? 'button' : 'div'}>`;
}
