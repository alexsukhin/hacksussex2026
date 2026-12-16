import { drawSeason } from './season.js';
import { weatherStrip } from './sky.js';
import { STATUS, statusDot, texture } from './tiles.js';
import { $, DAY, asDate, dayName, esc, fmt, plural, shortDay, toIso } from './format.js';

let options;
let farm;
let selected = null;
let latestLoad = 0;
let latestSeason;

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
    $('reason').textContent = 'Choose a field below to see what is missing.';
  } else {
    $('answer').textContent = unknown ? 'No checked field needs water' : 'Nothing needs water today';
    $('reason').textContent =
      (farm.rain_ahead_mm == null ? '' : `${fmt(farm.rain_ahead_mm)} mm of rain is due in the next three days. `) +
      (unknown ? `${plural(unknown, 'field')} could not be checked.` : '');
  }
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

function renderFields() {
  const focused = document.activeElement?.closest('#fields, #summary') && document.activeElement;
  const views = farm.fields.map((f) => ({ f, pressed: f.id === selected, verdict: verdict(f), label: esc(f.crop_label ?? f.name) }));

  $('fields').innerHTML = views
    .map(({ f, pressed, verdict: [, text], label }, i) => `
      <button class="field fill-${f.status}" type="button" data-field="${esc(f.id)}" aria-pressed="${pressed}">
        ${texture(f, i)}${statusDot(f.status)}
        <span class="plate"><strong>${label}</strong>${text}</span>
      </button>`)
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

  if (focused) document.querySelector(`#${focused.parentElement.id} [data-field="${CSS.escape(focused.dataset.field)}"]`)?.focus();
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

function choose(id, scroll) {
  selected = id;
  renderFields();
  renderWorking();
  if (scroll && matchMedia('(max-width: 960px)').matches) $('working').scrollIntoView({ block: 'start' });
}

$('monitor').addEventListener('click', (event) => {
  const button = event.target.closest('[data-field]');
  if (button) choose(button.dataset.field, true);
});

$('weather').addEventListener('click', (event) => {
  const day = event.target.closest('button')?.dataset.day;
  if (!day) return;
  $('day').value = Math.round((asDate(day) - asDate(options.first_day)) / DAY);
  $('day').oninput();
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
    html += `<p>There is no advice for this field yet. It needs:</p><ul>${f.missing.map((m) => `<li>${esc(m)}</li>`).join('')}</ul>`;
  }
  $('working').innerHTML = html;
  if (!options.demo && !$('editor').contains(document.activeElement)) $('editor').innerHTML = forms(f);
}

function forms(f) {
  const choices = (items, value) =>
    '<option value="">Choose</option>' +
    Object.entries(items).map(([k, v]) => `<option value="${esc(k)}" ${k === value ? 'selected' : ''}>${esc(v)}</option>`).join('');
  const fields = farm.fields.map((x) => `<option value="${esc(x.id)}" ${x.id === f.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('');
  return `
    <h3>Field details</h3>
    <form data-save="field">
      <label class="full">Field <select id="pick">${fields}</select></label>
      <label class="full">Name <input name="name" maxlength="60" required value="${esc(f.name)}"></label>
      <label>Crop <select name="crop" required>${choices(options.crops, f.crop)}</select></label>
      <label>Soil <select name="soil" required>${choices(options.soils, f.soil)}</select></label>
      <label>Planted on <input name="planted_on" type="date" required value="${esc(f.planted_on)}"></label>
      <label>Area in hectares <input name="area_ha" type="number" min="0.01" max="1000" step="0.01" required value="${esc(f.area_ha)}"></label>
      <button type="submit">Save</button>
    </form>
    <form data-save="watering">
      <label>Record watering, in mm <input name="mm" type="number" min="1" max="150" required></label>
      <button type="submit">Record</button>
    </form>`;
}

$('editor').addEventListener('change', (event) => {
  if (event.target.id !== 'pick') return;
  const id = event.target.value;
  event.target.blur();
  choose(id);
});

async function save(form, action) {
  form.querySelector('[role=alert]')?.remove();
  try {
    await action();
    document.activeElement?.blur();
    await load();
  } catch (error) {
    const p = document.createElement('p');
    p.className = 'full';
    p.setAttribute('role', 'alert');
    p.textContent = error.message;
    form.append(p);
  }
}

$('editor').addEventListener('submit', (event) => {
  event.preventDefault();
  const form = event.target;
  const data = Object.fromEntries(new FormData(form));
  for (const key of ['mm', 'area_ha']) if (key in data) data[key] = Number(data[key]);
  const path = `/api/fields/${selected}`;
  save(form, () => (form.dataset.save === 'field' ? api(path, 'PUT', data) : api(`${path}/waterings`, 'POST', data)));
});

$('place-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = event.target;
  save(form, async () => {
    const found = await api(`/api/places?q=${encodeURIComponent(form.q.value)}`);
    if (!found.length) throw new Error('No place found with that name.');
    $('places').replaceChildren(
      ...found.map((p) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = `Use ${p.place}`;
        button.onclick = () =>
          save(form, async () => {
            await api('/api/place', 'PUT', p);
            $('places').replaceChildren();
            form.reset();
          });
        return button;
      }),
    );
  });
});

// Tabs

const tabs = [...document.querySelectorAll('[role=tab]')];

function openTab(tab) {
  for (const t of tabs) {
    t.setAttribute('aria-selected', t === tab);
    t.tabIndex = t === tab ? 0 : -1;
    $(t.getAttribute('aria-controls')).hidden = t !== tab;
  }
  if (tab.id === 'tab-season' && latestSeason) drawSeason(latestSeason); // it needs its real width
}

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

// Loading

async function load(day, chooseField = false) {
  const turn = ++latestLoad;
  const query = day ? `?on=${day}` : '';
  try {
    const [nextFarm, season] = await Promise.all([api(`/api/farm${query}`), api(`/api/season${query}`)]);
    if (turn !== latestLoad) return; // a newer day was chosen while this one loaded
    farm = nextFarm;
    if (chooseField || !selected) selected = farm.due[0] ?? selected ?? farm.fields[0]?.id;
    $('date').textContent = dayName(farm.date, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
    $('place').textContent = farm.place ?? 'No location set';
    weatherStrip(farm, options);
    renderAnswer();
    renderFields();
    renderAlerts();
    renderWorking();
    latestSeason = season;
    if (!$('season').hidden) drawSeason(season);
  } catch {
    if (turn !== latestLoad) return;
    if (!farm) $('answer').textContent = 'Cannot reach the farm';
    $('problem').hidden = false;
    $('problem').textContent = 'GreenField is not answering. Check that run.py is still running, then reload.';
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

$('legend').innerHTML = Object.entries(STATUS)
  .map(([key, { label }]) => `<li><i class="fill-${key}">${statusDot(key)}</i>${label}</li>`)
  .join('');

try {
  options = await api('/api/options');
  $('badge').hidden = false;
  $('badge').textContent = options.demo ? 'Demo' : 'Live';
  $('badge').classList.toggle('demo', options.demo);
  $('setup-forms').hidden = options.demo;
  $('setup-hint').textContent = options.demo
    ? 'The demo fields cannot be changed. Start GreenField with --live to set up your own.'
    : 'Set the farm location, then what each field grows.';
  if (options.demo) startReplay();
  else {
    await load();
    setInterval(() => load(), 60000);
  }
} catch {
  $('answer').textContent = 'Cannot reach the farm';
  $('reason').textContent = 'Check that run.py is still running, then reload.';
}
