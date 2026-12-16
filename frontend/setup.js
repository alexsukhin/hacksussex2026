// The Configuration page: what the fields grow, where the farm is, and what water costs.
import { $, esc, fmt, plural } from './format.js';
import { tile } from './tiles.js';

const RATES = 'greenfield-rates';
const TRIAL = 'greenfield-trial';
const SETTINGS = ['id', 'name', 'crop', 'soil', 'area_ha', 'planted_on'];

let tools;
let farm;
let chosen = new Set();
let unsaved = false;
let undo = null;
let started = false;

// Storage can be blocked or hold something unreadable. Everything still works without it.
function stored(area, key) {
  try {
    return JSON.parse(window[area].getItem(key));
  } catch {
    return null;
  }
}

// Until rates are saved, use the server's, which are only examples in the demo.
export function rates(options) {
  const own = stored('localStorage', RATES);
  return own
    ? { ...own, example: false }
    : { price: options.water_price_per_m3, energy: options.pump_kwh_per_m3, power: options.power_price_per_kwh, example: options.demo };
}

// In the demo, changed settings stay in this tab and are sent along when asking for advice.
let trialFields = stored('sessionStorage', TRIAL);
export const trial = () => trialFields;

function keepTrial(fields) {
  trialFields = fields;
  try {
    if (fields) sessionStorage.setItem(TRIAL, JSON.stringify(fields));
    else sessionStorage.removeItem(TRIAL);
  } catch {
    // Without storage the changes last until the page is closed.
  }
}
export const dropTrial = () => keepTrial(null);

let hideToast;
function toast(text) {
  $('toast').textContent = text;
  $('toast').classList.add('show');
  clearTimeout(hideToast);
  hideToast = setTimeout(() => $('toast').classList.remove('show'), 3000);
}

// Choosing fields

const picked = () => farm.fields.filter((f) => chosen.has(f.id));

function drawTiles() {
  const focused = $('setup-fields').contains(document.activeElement) && document.activeElement.dataset.field;
  $('setup-fields').innerHTML = farm.fields
    .map((f, i) => tile(f, chosen.has(f.id), f.crop_label ?? 'Not set up', f.name, `setup-${i}`, i))
    .join('');
  if (focused) $('setup-fields').querySelector(`[data-field="${CSS.escape(focused)}"]`)?.focus({ preventScroll: true });
}

function pick(ids) {
  chosen = new Set(ids);
  for (const button of $('setup-fields').children) button.setAttribute('aria-pressed', chosen.has(button.dataset.field));
  $('count').textContent = chosen.size === 1 ? '' : `${plural(chosen.size, 'field')} chosen`;
  $('all').textContent = chosen.size === farm.fields.length ? 'Choose none' : 'Choose all';
  unsaved = false;
  drawEditor();
}

const several = () => $('several').getAttribute('aria-pressed') === 'true';

function startPicking() {
  const grid = $('setup-fields');
  let from = null;

  grid.addEventListener('click', (event) => {
    const id = event.target.closest('[data-field]')?.dataset.field;
    if (!id) return;
    if (several() || event.ctrlKey || event.metaKey || event.shiftKey) {
      const next = new Set(chosen);
      if (!next.delete(id)) next.add(id);
      pick(next);
    } else {
      pick([id]);
      tools.choose(id);
      if (matchMedia('(max-width: 960px)').matches) $('editor').scrollIntoView({ block: 'start' });
    }
  });

  // With a mouse, dragging across the grid chooses a block of fields.
  const place = (target) => [...grid.children].indexOf(target.closest?.('[data-field]'));
  grid.addEventListener('pointerdown', (event) => (from = event.pointerType === 'mouse' ? place(event.target) : null));
  grid.addEventListener('pointerover', (event) => {
    const to = place(event.target);
    if (from == null || from < 0 || to < 0 || !(event.buttons & 1) || to === from) return;
    const inside = (i, at) => i >= Math.min(at(from), at(to)) && i <= Math.max(at(from), at(to));
    const row = (i) => Math.floor(i / 3);
    const column = (i) => i % 3;
    pick(farm.fields.filter((_, i) => inside(row(i), row) && inside(column(i), column)).map((f) => f.id));
  });
  addEventListener('pointerup', () => (from = null));

  $('several').onclick = () => {
    const on = !several();
    $('several').setAttribute('aria-pressed', on);
    if (!on && chosen.size > 1) pick([...chosen].slice(0, 1));
  };
  $('all').onclick = () => {
    const none = chosen.size === farm.fields.length;
    $('several').setAttribute('aria-pressed', !none);
    pick(none ? [] : farm.fields.map((f) => f.id));
  };
}

// The editor

// The value all the chosen fields share, if they do.
function shared(fields, key) {
  return fields.every((f) => f[key] === fields[0][key]) ? fields[0][key] : null;
}

function choices(items, value, blank) {
  const option = ([k, label]) => `<option value="${esc(k)}" ${k === value ? 'selected' : ''}>${esc(label)}</option>`;
  return `<option value="">${blank}</option>${Object.entries(items).map(option).join('')}`;
}

function showTip() {
  const note = tools.options.notes[$('editor').querySelector('[name=crop]').value];
  $('tip-box').hidden = !note;
  $('tip-box').textContent = note ? `${note.tip} Team's UV guide: ${fmt(note.uv_guide)} counts.` : '';
}

function drawEditor() {
  const { options } = tools;
  const fields = picked();
  const undoBar = undo ? `<p class="undo" role="status">${esc(undo.text)} <button type="button" data-do="undo">Undo</button></p>` : '';
  if (!fields.length) {
    $('editor').innerHTML = `${undoBar}<h3>No field chosen</h3><p class="hint">Choose one or more fields on the plan.</p>`;
    return;
  }
  const one = fields.length === 1 ? fields[0] : null;
  const blank = one ? 'Not set' : 'Keep as is';
  const reading = one?.moisture == null ? 'No sensor reading yet.' : `Last sensor reading: ${fmt(one.moisture)}% of usable water left.`;
  $('editor').innerHTML = `${undoBar}
    <h3>${one ? esc(one.name) : plural(fields.length, 'field')}</h3>
    <p class="hint">${one ? reading : `${esc(fields.map((f) => f.name).join(', '))}. Anything left blank stays as it is.`}</p>
    <form data-save="fields">
      ${one ? `<label class="full">Name <input name="name" maxlength="60" required value="${esc(one.name)}"></label>` : ''}
      <label>Crop <select name="crop">${choices(options.crops, shared(fields, 'crop'), blank)}</select></label>
      <label>Soil <select name="soil">${choices(options.soils, shared(fields, 'soil'), blank)}</select></label>
      <p id="tip-box" class="full tip" hidden></p>
      <label>Planted on <input name="planted_on" type="date" value="${esc(shared(fields, 'planted_on'))}"></label>
      <label>Area in hectares <input name="area_ha" type="number" min="0.01" max="1000" step="0.01" value="${esc(shared(fields, 'area_ha'))}"></label>
      <button type="submit">${one ? 'Save field' : `Apply to ${plural(fields.length, 'field')}`}</button>
      <button type="button" class="plain" data-do="clear">${one ? 'Clear field' : 'Clear fields'}</button>
    </form>
    ${options.demo || !one ? '' : `
    <form data-save="watering">
      <label>Watered today, in mm <input name="mm" type="number" min="1" max="150" step="any" required></label>
      <button type="submit">Record watering</button>
    </form>
    <p class="hint">To connect a sensor, make its key with <code>python run.py --live --new-key ${esc(one.position)}</code></p>`}`;
  showTip();
}

export function renderSetup(state) {
  farm = state.farm;
  $('place-now').textContent = farm.place ?? 'nowhere yet';
  $('reset').hidden = !trialFields;
  if (state.fresh || !started) chosen = new Set([state.selected]);
  started = true;
  drawTiles();
  if (!unsaved || state.fresh) pick(chosen); // a refresh must not wipe a half-filled form
}

// Saving

async function save(form, message, action) {
  form.querySelector('[role=alert]')?.remove();
  const button = form.querySelector('[type=submit]') ?? {};
  button.disabled = true;
  try {
    await action();
    if (message) toast(message);
  } catch (error) {
    const p = document.createElement('p');
    p.className = 'full error';
    p.setAttribute('role', 'alert');
    p.textContent = error instanceof TypeError ? 'Not saved. GreenField is not answering.' : error.message;
    form.append(p);
  } finally {
    button.disabled = false;
  }
}

const settingsOf = (field) => Object.fromEntries(SETTINGS.map((key) => [key, field[key]]));

// Saves whole fields at once and remembers how they were, so any change can be undone.
async function change(fields, text) {
  const before = farm.fields.filter((f) => fields.some((n) => n.id === f.id)).map(settingsOf);
  if (tools.options.demo) {
    const changed = new Map(fields.map((f) => [f.id, f]));
    keepTrial(farm.fields.map((f) => changed.get(f.id) ?? settingsOf(f)));
  } else {
    await tools.api('/api/fields', 'PUT', fields);
  }
  undo = text ? { text, before } : null;
  unsaved = false;
  await tools.load();
}

function saveFields(form) {
  const given = Object.fromEntries(new FormData(form));
  const fields = picked();
  const many = fields.length > 1;
  const next = fields.map((f) => {
    const field = settingsOf(f);
    for (const [key, value] of Object.entries(given)) {
      if (value !== '') field[key] = key === 'area_ha' ? Number(value) : value;
      else if (!many) field[key] = null;
    }
    return field;
  });
  save(form, '', () => change(next, many ? `Changed ${plural(next.length, 'field')}.` : `Saved ${next[0].name}.`));
}

function clearFields(form) {
  const cleared = picked().map((f) => ({ ...settingsOf(f), crop: null, soil: null, area_ha: null, planted_on: null }));
  save(form, '', () => change(cleared, `Cleared ${cleared.length === 1 ? cleared[0].name : plural(cleared.length, 'field')}.`));
}

function showRates() {
  const own = rates(tools.options);
  for (const key of ['price', 'energy', 'power']) $('rates-form')[key].value = own[key] ?? '';
}

export function startSetup(given) {
  tools = given;
  const { api, load, options, ratesChanged } = tools;
  $('trial').hidden = !options.demo;
  $('place-form').hidden = options.demo;
  if (!options.demo) keepTrial(null);
  startPicking();
  showRates();

  $('reset').onclick = () => {
    undo = null;
    unsaved = false;
    keepTrial(null);
    load();
  };

  $('rates-form').addEventListener('submit', (event) => {
    event.preventDefault();
    const form = event.target;
    save(form, 'Rates saved', async () => {
      const number = (key) => (form[key].value === '' ? null : Number(form[key].value));
      localStorage.setItem(RATES, JSON.stringify({ price: number('price'), energy: number('energy'), power: number('power') }));
      ratesChanged();
    });
  });

  $('editor').addEventListener('input', (event) => {
    unsaved = true;
    if (event.target.name === 'crop') showTip();
  });
  $('editor').addEventListener('click', (event) => {
    const action = event.target.closest('[data-do]')?.dataset.do;
    const form = $('editor').querySelector('form');
    if (action === 'clear') clearFields(form);
    if (action === 'undo') save(form ?? $('editor'), 'Undone', () => change(undo.before, ''));
  });
  $('editor').addEventListener('submit', (event) => {
    event.preventDefault();
    const form = event.target;
    if (form.dataset.save === 'fields') saveFields(form);
    else {
      save(form, 'Watering recorded', async () => {
        await api(`/api/fields/${picked()[0].id}/waterings`, 'POST', { mm: Number(form.mm.value) });
        unsaved = false;
        await load();
      });
    }
  });

  $('place-form').addEventListener('submit', (event) => {
    event.preventDefault();
    const form = event.target;
    save(form, '', async () => {
      $('places').replaceChildren();
      const found = await api(`/api/places?q=${encodeURIComponent(form.q.value)}`);
      if (!found.length) throw new Error('No place found with that name.');
      $('places').replaceChildren(...found.map((p) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = p.place;
        button.onclick = () => save(form, 'Location saved', async () => {
          await api('/api/place', 'PUT', p);
          $('places').replaceChildren();
          form.reset();
          await load();
        });
        return button;
      }));
      $('places').firstChild.focus();
    });
  });
}
