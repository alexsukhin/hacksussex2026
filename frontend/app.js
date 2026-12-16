import { drawSeason } from './season.js';
import { renderSetup, startSetup } from './setup.js';
import { weatherStrip } from './sky.js';
import { STATUS, statusDot, texture } from './tiles.js';
import { $, DAY, asDate, dayName, esc, fmt, plural, shortDay, toIso } from './format.js';

let options;
let farm;
let season;
let selected = null;
let latestLoad = 0;
let period = 366;
let retry;

async function api(path, method = 'GET', body) {
  const response = await fetch(path, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body && JSON.stringify(body),
  });
  if (!response.ok) {
    const detail = (await response.json().catch(() => ({}))).detail;
    throw new Error(typeof detail === 'string' ? detail : 'That was not accepted. Check the values and try again.');
  }
  return response.status === 204 ? null : response.json();
}

// What to do today

const list = (items) => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`);
const cropOf = (id) => farm.fields.find((f) => f.id === id).crop_label.toLowerCase();

function rainSentence(mm) {
  return mm < 1 ? 'No useful rain is due in the next three days.' : `${fmt(mm)} mm of useful rain is due in the next three days.`;
}

function renderAnswer() {
  const first = farm.fields.find((f) => f.id === farm.due[0]);
  const unknown = farm.fields.filter((f) => f.status === 'unknown').length;
  if (first) {
    const c = first.calculation;
    const others = farm.due.slice(1).map(cropOf);
    $('answer').textContent = `Water the ${cropOf(first.id)}: ${fmt(c.apply_mm)} mm`;
    $('reason').textContent =
      `${first.name} will be ${fmt(c.short_tonight_mm)} mm short of full by tonight, and the crop starts to suffer at ` +
      `${fmt(c.limit_mm)} mm. ${rainSentence(c.rain_mm)} ` +
      (others.length ? `Then water the ${list(others)}.` : 'Everything else can wait.');
  } else if (unknown === farm.fields.length) {
    $('answer').textContent = 'No advice yet';
    $('reason').textContent = 'Set the farm location and what each field grows, then connect a sensor.';
  } else {
    $('answer').textContent = 'Nothing needs water today';
    $('reason').textContent =
      (farm.rain_ahead_mm == null ? '' : `${fmt(farm.rain_ahead_mm)} mm of rain is due in the next three days. `) +
      (unknown ? `${plural(unknown, 'field')} could not be checked and may need water.` : '');
  }
  $('start').hidden = options.demo || unknown < farm.fields.length;
  $('problem').hidden = !farm.weather_problem;
  $('problem').textContent = farm.weather_problem ?? '';
}

// Fields

function verdict(f) {
  const c = f.calculation;
  if (f.watered_mm && !options.demo) return ['', `Watered ${fmt(f.watered_mm)} mm today`];
  if (f.status === 'water') return ['water', `Water ${fmt(c.apply_mm)} mm`];
  if (f.status === 'wet') return ['wet', 'Too wet'];
  if (f.status === 'bare') return ['', 'Not growing'];
  if (f.status === 'unknown') return ['', 'Needs information'];
  if (c.rain_decides) return ['', 'Wait for rain'];
  if (c.days_left == null || c.days_left > 10) return ['', 'Fine for 10+ days'];
  return ['', c.days_left ? `Fine for ${plural(c.days_left, 'day')}` : 'Fine today'];
}

function bar(f) {
  if (f.moisture == null) return '<span></span>';
  const c = f.calculation;
  const mark = c ? `<b style="left:${100 - (100 * c.limit_mm) / c.usable_mm}%"></b>` : '';
  return `<span class="bar ${f.status}"><i style="width:${Math.min(100, Number(f.moisture))}%"></i>${mark}</span>`;
}

function tile(f, pressed, title, text, id, index) {
  return `<button class="field fill-${f.status}" type="button" data-field="${esc(f.id)}" aria-pressed="${pressed}">
    ${texture(f, id, index)}${statusDot(f.status)}
    <span class="plate"><strong>${title}</strong>${text}</span>
  </button>`;
}

function renderFields() {
  // Redrawing replaces the buttons, so remember which one had the keyboard focus.
  const group = document.activeElement?.closest('#fields, #setup-fields, #summary')?.id;
  const focused = document.activeElement?.dataset.field;
  const views = farm.fields.map((f) => ({ f, pressed: f.id === selected, verdict: verdict(f), label: esc(f.crop_label ?? f.name) }));

  $('fields').innerHTML = views
    .map(({ f, pressed, verdict: [, text], label }, i) => tile(f, pressed, label, text, `today-${i}`, i))
    .join('');

  $('summary').innerHTML = views
    .map(({ f, pressed, verdict: [kind, text], label }) => `
      <button class="zone" type="button" data-field="${esc(f.id)}" aria-pressed="${pressed}">
        ${statusDot(f.status)}
        <span><b>${esc(f.name)}</b><small>${f.crop_label ? label : 'No crop set'}</small></span>
        ${bar(f)}
        <span class="left ${f.status}">${f.moisture == null ? '' : `${fmt(f.moisture)}%`}</span>
        <span class="do ${kind}">${text}</span>
      </button>`)
    .join('');

  $('setup-fields').innerHTML = views
    .map(({ f, pressed, label }, i) => tile(f, pressed, f.crop_label ? label : 'Not set up', esc(f.name), `setup-${i}`, i))
    .join('');

  if (group && focused) $(group).querySelector(`[data-field="${CSS.escape(focused)}"]`)?.focus({ preventScroll: true });
}

function renderAlerts() {
  const alerts = [];
  for (const id of farm.due) {
    const f = farm.fields.find((x) => x.id === id);
    alerts.push(['water', `${f.crop_label} in ${f.name}: water needed`, `${fmt(f.moisture)}% left. Put on ${fmt(f.calculation.apply_mm)} mm today.`]);
  }
  for (const f of farm.fields) {
    if (f.status === 'wet') alerts.push(['wet', `${f.name} is too wet`, `${fmt(f.moisture)}%, more than the soil can keep. Do not water.`]);
    if (f.calculation?.rain_decides) alerts.push(['fine', `${f.crop_label} in ${f.name} can wait for rain`, `${fmt(f.calculation.rain_mm)} mm of useful rain is due in three days.`]);
  }
  $('alerts').innerHTML = alerts.length
    ? alerts.map(([kind, title, text]) => `<div class="alert">${statusDot(kind)}<div>${esc(title)}<small>${esc(text)}</small></div></div>`).join('')
    : `<p class="quiet">${farm.fields.some((f) => f.calculation) ? 'No alerts. Every checked field has enough water.' : 'No alerts yet. Fields need setting up first.'}</p>`;
}

function choose(id, panel) {
  selected = id;
  renderFields();
  renderWorking();
  renderSetup({ options, farm, selected, fresh: true });
  if (panel && matchMedia('(max-width: 960px)').matches) $(panel).scrollIntoView({ block: 'start' });
}

for (const [section, panel] of [['monitor', 'working'], ['setup', 'editor']]) {
  $(section).addEventListener('click', (event) => {
    const button = event.target.closest('[data-field]');
    if (button) choose(button.dataset.field, panel);
  });
}

$('weather').addEventListener('click', (event) => {
  const day = event.target.closest('button')?.dataset.day;
  if (!day) return;
  $('day').value = Math.round((asDate(day) - asDate(options.first_day)) / DAY);
  $('day').oninput();
});

$('weather').addEventListener('keydown', (event) => {
  const step = { ArrowLeft: 'back', ArrowRight: 'forward' }[event.key];
  if (!step || !options.demo) return;
  event.preventDefault();
  $(step).click();
});

// The working for one field

const row = (label, note, value, kind = '') =>
  `<tr class="${kind}"><th scope="row">${label}${note ? `<span class="small">${note}</span>` : ''}</th><td>${value}</td></tr>`;

function lastRead(f) {
  if (options.demo) return 'sensor read at 06:00';
  const hours = Math.round((Date.now() - new Date(`${f.read_at}Z`)) / 3600000);
  return hours < 1 ? 'sensor read in the last hour' : `sensor read ${plural(hours, 'hour')} ago`;
}

function calculation(f, c) {
  const due = f.status === 'water';
  let why = '';
  if (c.more_passes) why = `The soil could take ${fmt(c.root_mm / c.efficiency)} mm, but 30 mm is a sensible limit for one pass.`;
  else if (c.rain_decides) why = 'It is at the limit, but the rain on the way should cover it.';
  else if (f.status === 'wet') why = 'The soil is holding more than it can keep. Let it drain.';

  const days = c.daily.map((d, i) => {
    const label = i === 0 ? 'Today' : dayName(toIso(+asDate(farm.date) + i * DAY), { weekday: 'long' });
    const rain = d.rain_mm ? `<span class="blue">${fmt(d.rain_mm, 1)} mm</span>` : 'None';
    return `<tr><th scope="row">${label}</th><td>${fmt(d.crop_use_mm, 1)} mm</td><td>${rain}</td></tr>`;
  });

  return `<table class="sum">
    ${row('Short of full this morning', `${lastRead(f)}, ${fmt(f.moisture, 1)}% of ${fmt(c.usable_mm, 1)} mm left`, `${fmt(c.short_mm, 1)} mm`)}
    ${row('The crop will use today', `${fmt(c.et0_mm, 1)} mm for grass, times ${fmt(c.kc, 2)} for this crop`, `${fmt(c.et0_mm * c.kc, 1)} mm`)}
    ${row('The crop starts to suffer at', '', `${fmt(c.limit_mm, 1)} mm short`)}
    ${row('Useful rain in three days', 'light showers dry off, so they do not count', `${fmt(c.rain_mm, 1)} mm`)}
    ${row(due ? 'Water now' : 'No water today', due ? `${fmt(c.volume_m3)} m³, allowing for 25% lost by the sprinklers` : '', due ? `${fmt(c.apply_mm, 1)} mm` : '', 'total')}
  </table>
  ${why && `<p>${why}</p>`}
  <table class="sum forecast">
    <thead><tr><th scope="col">Next three days</th><th scope="col">Crop uses</th><th scope="col">Rain</th></tr></thead>
    <tbody>${days.join('')}</tbody>
  </table>`;
}

function renderWorking() {
  const f = farm.fields.find((x) => x.id === selected);
  if (!f) return;
  const facts = [
    f.crop_label,
    f.planted_on && `planted ${shortDay(f.planted_on)}`,
    f.soil_label?.toLowerCase(),
    f.area_ha && `${fmt(f.area_ha, 1)} ha`,
  ];
  let html = `<h3>Working for ${esc(f.name)}</h3><p class="hint">${esc(facts.filter(Boolean).join(', '))}</p>`;
  if (f.calculation) html += calculation(f, f.calculation);
  else if (f.status === 'bare') {
    html += `<p>This crop ${f.age_days < 0 ? 'is not planted yet' : 'has finished growing'}, so it needs no water.</p>`;
  } else {
    html += `<p>There is no advice for this field yet. It needs:</p><ul>${f.missing.map((m) => `<li>${esc(m)}</li>`).join('')}</ul>${options.demo ? '' : '<button type="button" data-set-up>Set up this field</button>'}`;
  }
  $('working').innerHTML = html;
}

// Tabs

const tabs = [...document.querySelectorAll('[role=tab]')];

function openTab(tab) {
  for (const t of tabs) {
    t.setAttribute('aria-selected', t === tab);
    t.tabIndex = t === tab ? 0 : -1;
    $(t.getAttribute('aria-controls')).hidden = t !== tab;
  }
  if (tab.id === 'tab-season') showSeason(); // the chart needs its real width
}

function openSetup() {
  openTab($('tab-setup'));
  $('tab-setup').focus();
}
$('start').onclick = openSetup;
$('working').addEventListener('click', (event) => event.target.closest('[data-set-up]') && openSetup());

for (const [i, tab] of tabs.entries()) {
  tab.onclick = () => openTab(tab);
  tab.onkeydown = (event) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    if (!step) return;
    const next = tabs[(i + step + tabs.length) % tabs.length];
    next.focus();
    openTab(next);
  };
}

// Statistics

const showSeason = () => season && !$('season').hidden && drawSeason(season, options);

document.querySelector('.periods').addEventListener('click', (event) => {
  const button = event.target.closest('button');
  if (!button) return;
  for (const b of event.currentTarget.children) b.setAttribute('aria-pressed', b === button);
  period = button.dataset.days;
  load(farm?.date);
});

let chartWidth;
new ResizeObserver(([entry]) => {
  const width = Math.round(entry.contentRect.width);
  if (width && width !== chartWidth) showSeason();
  chartWidth = width;
}).observe($('chart'));

// Loading

function badge(text, kind) {
  $('badge').hidden = false;
  $('badge').textContent = text;
  $('badge').className = `badge ${kind}`;
}

// Says what went wrong, keeps showing the last good answer, and tries again by itself.
function offline(error, again) {
  const reached = !(error instanceof TypeError); // fetch throws a TypeError when nothing answers
  badge(reached ? 'Problem' : 'Offline', 'off');
  $('problem').hidden = false;
  $('problem').textContent =
    (reached ? 'GreenField hit a problem. The window running it has the details.' : 'GreenField is not answering. Check that it is still running.') +
    (farm ? ` Still showing ${dayName(farm.date, { weekday: 'long', day: 'numeric', month: 'long' })}.` : '') +
    ' Trying again every few seconds.';
  if (!farm) {
    $('answer').textContent = 'Cannot reach the farm';
    for (const id of ['summary', 'alerts', 'working']) $(id).innerHTML = '<p class="quiet">Nothing to show yet.</p>';
  }
  clearTimeout(retry);
  retry = setTimeout(again, 4000);
}

async function load(day, chooseField = false) {
  const turn = ++latestLoad;
  clearTimeout(retry);
  const on = day ? `on=${day}` : '';
  try {
    const [nextFarm, nextSeason] = await Promise.all([api(`/api/farm?${on}`), api(`/api/season?days=${period}&${on}`)]);
    if (turn !== latestLoad) return; // a newer day was chosen while this one loaded
    [farm, season] = [nextFarm, nextSeason];
    if (chooseField || !selected) selected = farm.due[0] ?? selected ?? farm.fields[0]?.id;
    badge(options.demo ? 'Demo' : 'Live', options.demo ? 'demo' : '');
    $('date').textContent = dayName(farm.date, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
    $('place').textContent = farm.place ?? 'No location set';
    weatherStrip(farm, options);
    renderAnswer();
    renderFields();
    renderAlerts();
    renderWorking();
    renderSetup({ options, farm, selected });
    showSeason();
    document.body.removeAttribute('aria-busy');
  } catch (error) {
    if (turn === latestLoad) offline(error, () => load(day, chooseField));
  }
}

function startReplay() {
  const first = asDate(options.first_day);
  const slider = $('day');
  const last = Math.round((asDate(options.last_day) - first) / DAY);
  const show = () => {
    const day = toIso(+first + slider.value * DAY);
    $('day-name').textContent = dayName(day, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
    $('back').disabled = +slider.value === 0;
    $('forward').disabled = +slider.value === last;
    load(day, true);
  };
  const asked = new URLSearchParams(location.search).get('on');
  slider.max = last;
  slider.value = Math.round((asDate(/^\d{4}-\d\d-\d\d$/.test(asked) ? asked : options.opens_on) - first) / DAY);
  slider.oninput = show;
  $('back').onclick = () => { slider.value--; show(); };
  $('forward').onclick = () => { slider.value++; show(); };
  $('replay').hidden = false;
  show();
}

async function start() {
  try {
    options = await api('/api/options');
  } catch (error) {
    offline(error, start);
    return;
  }
  $('longest').textContent = options.demo ? 'This season' : 'Last 12 months';
  startSetup({ api, load, choose, options, ratesChanged: showSeason });
  if (options.demo) startReplay();
  else {
    load();
    setInterval(() => document.hidden || load(), 60000);
  }
}

$('legend').innerHTML = Object.entries(STATUS)
  .map(([key, { label }]) => `<li><i class="fill-${key}">${statusDot(key)}</i>${label}</li>`)
  .join('');
document.body.setAttribute('aria-busy', 'true');
$('fields').innerHTML = '<div class="field fill-unknown"><span class="plate"><strong>Loading</strong></span></div>'.repeat(9);
for (const id of ['summary', 'alerts', 'working']) $(id).innerHTML = '<p class="quiet">Loading</p>';
start();
