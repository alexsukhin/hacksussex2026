// The look of a field tile: its status, and the crop's own rows drawn from above.
import { esc } from './format.js';

export const STATUS = {
  fine: { label: 'Optimal', icon: '<path d="m4 8.500 2.700 2.700L12 5.500"/>' },
  water: { label: 'Dry', icon: '<path d="M8 3c2 3 3.700 4.700 3.700 6.700a3.700 3.700 0 0 1-7.400 0C4.300 7.700 6 6 8 3Z" fill="currentColor"/>' },
  wet: { label: 'Oversaturated', icon: '<path d="M3 6.500q1.700-2 3.300 0t3.300 0 3.300 0M3 10.500q1.700-2 3.300 0t3.300 0 3.300 0"/>' },
  bare: { label: 'Not growing', icon: '<path d="M4.500 8h7"/>' },
  unknown: { label: 'Unset', icon: '<path d="M6 6.200a2 2 0 1 1 2.600 1.900q-.6.300-.6 1.200M8 11.600v.1"/>' },
};

// Alerts that are not about one field's moisture.
const NOTICES = {
  rain: '<path d="M5 9a2.500 2.500 0 0 1 0-5 3.300 3.300 0 0 1 6.300.6A2.200 2.200 0 0 1 11 9ZM6 11l-.6 1.700M10 11l-.6 1.700"/>',
  blight: '<path d="M4 12C3 7 6 4 12 4c0 6-3 9-8 8Zm0 0 4-4"/>',
};

export const statusDot = (kind) =>
  `<svg class="dot ${kind}" viewBox="0 0 16 16" aria-hidden="true">${STATUS[kind]?.icon ?? NOTICES[kind]}</svg>`;

// Row spacing and plant shape differ by crop, as they do in a field.
const CROPS = {
  wheat: { row: 7, kind: 'cereal', green: '#6f9a4c', ripe: '#c99a35' },
  barley: { row: 7, kind: 'cereal', green: '#82a75a', ripe: '#d9b966' },
  oats: { row: 8, kind: 'cereal', green: '#6c9663', ripe: '#cdb074' },
  potatoes: { row: 17, kind: 'bush', green: '#3f7a3c', ripe: '#8a7a3e', flower: '#fffdf4' },
  sugar_beet: { row: 15, kind: 'bush', green: '#4c8f3f', ripe: '#6f8f3f' },
  field_beans: { row: 12, kind: 'bush', green: '#56815a', ripe: '#5e4a30', flower: '#f7f2ea' },
  peas: { row: 9, kind: 'bush', green: '#79a94d', ripe: '#b3a253' },
  rapeseed: { row: 9, kind: 'bush', green: '#6b9a3f', ripe: '#a8904a', flower: '#f4cf2c' },
  maize: { row: 15, kind: 'leaf', green: '#3f7f3a', ripe: '#b39a4a' },
};

const channels = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const mix = (a, b, t) => `rgb(${channels(a).map((c, i) => Math.round(c + (channels(b)[i] - c) * t))})`;

function plants(crop, cover, ripe) {
  const { row, kind, green, ripe: gold, flower } = CROPS[crop];
  const colour = mix(green, gold, ripe);
  const size = row * (0.14 + 0.25 * cover);
  const width = 44;
  let art = '';
  for (const [line, y] of [row / 2, row * 1.5].entries()) {
    if (kind === 'cereal') {
      art += `<path d="M0 ${y}H${width}" stroke="${colour}" stroke-width="${size * 1.5}" stroke-dasharray="${line ? '9 2' : '7 1 13 1'}"/>`;
      if (cover > 0.8) art += `<path d="M2 ${y - 1}H${width}" stroke="#fff" stroke-opacity="${0.18 + 0.2 * ripe}" stroke-width="1" stroke-dasharray="3 5"/>`;
      continue;
    }
    for (let i = 0; i < 4; i++) {
      const x = 5.5 + i * 11 + line * 3;
      const wobble = [0, 0.8, -0.6, 0.4][(i + line) % 4];
      if (kind === 'leaf') {
        art += `<path d="M${x - size} ${y - size / 2}q${size} ${size * 0.9} ${size * 2} ${size}M${x - size / 2} ${y + size}q${size * 0.4}-${size * 1.2} ${size * 1.1}-${size * 2}" fill="none" stroke="${colour}" stroke-width="${1 + cover * 1.6}" stroke-linecap="round"/>`;
      } else {
        art += `<circle cx="${x}" cy="${y + wobble}" r="${size}" fill="${colour}"/><circle cx="${x - size * 0.3}" cy="${y + wobble - size * 0.3}" r="${size * 0.45}" fill="#fff" fill-opacity=".16"/>`;
      }
      if (flower && cover === 1 && ripe < 0.3) art += `<circle cx="${x + size * 0.3}" cy="${y + wobble}" r="${crop === 'rapeseed' ? 2 : 1.2}" fill="${flower}"/>`;
    }
  }
  return { art, width, height: row * 2 };
}

const ANGLES = [-32, 24, -58, 62, -18, 38, -44, 14, -66];

function texture(field, name, index) {
  const id = `rows-${name}`;
  const planted = field.growth && CROPS[field.crop];
  const { art, width, height } = planted
    ? plants(field.crop, ...field.growth)
    : { art: '<path d="M0 4H20" stroke="#2c1a0e" stroke-opacity=".13" stroke-width="2"/>', width: 20, height: 8 };
  return `<svg class="rows" aria-hidden="true"><defs><pattern id="${id}" width="${width}" height="${height}" patternUnits="userSpaceOnUse" patternTransform="rotate(${ANGLES[index % 9]})">${art}</pattern></defs><rect width="100%" height="100%" fill="url(#${id})"/></svg>`;
}

export function tile(f, pressed, title, text, id, index) {
  return `<button class="field fill-${f.status}" type="button" data-field="${esc(f.id)}" aria-pressed="${pressed}">
    ${texture(f, id, index)}${statusDot(f.status)}
    <span class="plate"><strong>${esc(title)}</strong>${esc(text)}</span>
  </button>`;
}
