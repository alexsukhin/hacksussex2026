// The Configuration page: what each field grows, where the farm is, and what water costs.
import { $, esc, fmt } from './format.js';

const RATES = 'greenfield-rates';
let unsaved = false;
let tools;

// Rates stay in the browser. Until some are saved, use the server's, which are only examples in the demo.
export function rates(options) {
  let own = null;
  try {
    own = JSON.parse(localStorage.getItem(RATES));
  } catch {
    // Storage can be blocked or hold something unreadable. The server's rates still work.
  }
  return own
    ? { price: own.price, energy: own.energy, example: false }
    : { price: options.water_price_per_m3, energy: options.pump_kwh_per_m3, example: options.demo };
}

let hideToast;
function toast(text) {
  $('toast').textContent = text;
  $('toast').classList.add('show');
  clearTimeout(hideToast);
  hideToast = setTimeout(() => $('toast').classList.remove('show'), 3000);
}

const choices = (items, value) =>
  '<option value="">Choose</option>' +
  Object.entries(items).map(([k, v]) => `<option value="${esc(k)}" ${k === value ? 'selected' : ''}>${esc(v)}</option>`).join('');

export function renderSetup({ options, farm, selected, fresh }) {
  $('place-now').textContent = farm.place ?? 'nowhere yet';
  if (unsaved && !fresh) return; // a refresh must not wipe a half-filled form
  unsaved = false;
  const f = farm.fields.find((x) => x.id === selected);
  const off = options.demo ? 'disabled' : '';
  $('editor').innerHTML = `
    <h3>${esc(f.name)}</h3>
    <p class="hint">${f.moisture == null ? 'No sensor reading yet.' : `Last sensor reading: ${fmt(f.moisture)}% of usable water left.`}</p>
    <form data-save="field"><fieldset ${off}>
      <label class="full">Name <input name="name" maxlength="60" required value="${esc(f.name)}"></label>
      <label>Crop <select name="crop" required>${choices(options.crops, f.crop)}</select></label>
      <label>Soil <select name="soil" required>${choices(options.soils, f.soil)}</select></label>
      <label>Planted on <input name="planted_on" type="date" required value="${esc(f.planted_on)}"></label>
      <label>Area in hectares <input name="area_ha" type="number" min="0.01" max="1000" step="0.01" required value="${esc(f.area_ha)}"></label>
      ${options.demo ? '' : '<button type="submit">Save field</button>'}
    </fieldset></form>
    ${options.demo ? '' : `
    <form data-save="watering">
      <label>Watered today, in mm <input name="mm" type="number" min="1" max="150" step="any" required></label>
      <button type="submit">Record watering</button>
    </form>
    <p class="hint">To connect a sensor, make its key with <code>python run.py --live --new-key ${esc(f.position)}</code></p>`}`;
}

async function save(form, message, action) {
  form.querySelector('[role=alert]')?.remove();
  const button = form.querySelector('[type=submit]');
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

function showRates() {
  const { price, energy } = rates(tools.options);
  $('rates-form').price.value = price ?? '';
  $('rates-form').energy.value = energy ?? '';
}

export function startSetup(given) {
  tools = given;
  const { api, load, options, ratesChanged } = tools;
  $('read-only').hidden = !options.demo;
  $('place-form').hidden = options.demo;
  showRates();

  $('rates-form').addEventListener('submit', (event) => {
    event.preventDefault();
    const form = event.target;
    save(form, 'Rates saved', async () => {
      const number = (input) => (input.value === '' ? null : Number(input.value));
      localStorage.setItem(RATES, JSON.stringify({ price: number(form.price), energy: number(form.energy) }));
      ratesChanged();
    });
  });

  $('editor').addEventListener('input', () => (unsaved = true));
  $('editor').addEventListener('submit', (event) => {
    event.preventDefault();
    const form = event.target;
    const id = $('setup-fields').querySelector('[aria-pressed=true]').dataset.field;
    const data = Object.fromEntries(new FormData(form));
    for (const key of ['mm', 'area_ha']) if (key in data) data[key] = Number(data[key]);
    const isField = form.dataset.save === 'field';
    save(form, isField ? 'Field saved' : 'Watering recorded', async () => {
      await (isField ? api(`/api/fields/${id}`, 'PUT', data) : api(`/api/fields/${id}/waterings`, 'POST', data));
      unsaved = false;
      await load();
    });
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
