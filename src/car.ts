import { el, icon, connected, emitError, moreInfo, type Hass, type Entity } from './types';
import css from './car.css' with { type: 'text' };
import glass from './glass.css' with { type: 'text' };
import { photo as photoUrl, bindPhoto, hasPhoto } from './photos';

/**
 * EV card, built for an MG Windsor but driven by plain entities so any EV integration works:
 * battery arc (with an optional charge-limit tick), range, charging, lock, tyre pressures and cabin
 * temperature. Entity ids default to `<domain>.<prefix>_<suffix>` using the same names as the
 * Windsor Glance bridge (sensor.mg_windsor_soc, lock.mg_windsor_doors, ...); override any of them
 * under `entities:`. Anything that doesn't exist is simply left out.
 */
export type CarKey =
  | 'soc' | 'range' | 'charging' | 'plugged' | 'charge_time' | 'charge_limit' | 'charge_power'
  | 'lock' | 'climate' | 'location' | 'cabin' | 'outside' | 'odometer'
  | 'tyre_fl' | 'tyre_fr' | 'tyre_rl' | 'tyre_rr';

export interface CarConfig {
  type?: string;
  /** Entity prefix, e.g. "mg_windsor" for sensor.mg_windsor_soc. */
  prefix?: string;
  name?: string;
  /** Override individual entity ids. */
  entities?: Partial<Record<CarKey, string>>;
  /** Tyres below this pressure (psi) are flagged. */
  low_tyre_psi?: number;
  /** Photo file in the photos folder (default windsor.webp, then car.webp). */
  photo?: string;
}

const DEFAULTS: Record<CarKey, string> = {
  soc: 'sensor.{p}_soc',
  range: 'sensor.{p}_range',
  charging: 'binary_sensor.{p}_charging',
  plugged: 'binary_sensor.{p}_charger_connected',
  charge_time: 'sensor.{p}_remaining_charging_time',
  charge_limit: 'number.{p}_target_soc',
  charge_power: 'sensor.{p}_charging_power',
  lock: 'lock.{p}_doors',
  climate: 'climate.{p}_climate',
  location: 'device_tracker.{p}_location',
  cabin: 'sensor.{p}_interior_temperature',
  outside: 'sensor.{p}_exterior_temperature',
  odometer: 'sensor.{p}_odometer',
  tyre_fl: 'sensor.{p}_front_left_tyre_pressure',
  tyre_fr: 'sensor.{p}_front_right_tyre_pressure',
  tyre_rl: 'sensor.{p}_rear_left_tyre_pressure',
  tyre_rr: 'sensor.{p}_rear_right_tyre_pressure',
};
const TYRES: [CarKey, string][] = [['tyre_fl', 'FL'], ['tyre_fr', 'FR'], ['tyre_rl', 'RL'], ['tyre_rr', 'RR']];
/** Keys worth remembering from history while the car's telematics are asleep. */
const REMEMBER: CarKey[] = ['soc', 'range', 'lock', 'charging', 'plugged', 'location', 'tyre_fl', 'tyre_fr', 'tyre_rl', 'tyre_rr'];

type Action = { id: string; label: string; glyph: string; run: () => Promise<unknown>; active?: boolean; confirm?: string };
const CONFIRM_MS = 4000;

export function known(state?: string) { return !!state && state !== 'unknown' && state !== 'unavailable'; }
export function truthy(state?: string) { return ['on', 'true', 'charging', 'starting', 'connected', 'plugged_in', 'yes'].includes((state ?? '').toLowerCase()); }

/** Resolve the car's entity id for a key (shared with the home card's activity strip). */
export function carEntity(config: CarConfig | undefined, key: CarKey) {
  if (!config) return '';
  const own = config.entities?.[key];
  if (own) return own;
  return config.prefix ? DEFAULTS[key].replace('{p}', config.prefix) : '';
}

export class FlatwhiteCarCard extends HTMLElement {
  private root = this.attachShadow({ mode: 'open' });
  private config: CarConfig = {};
  private data?: Hass;
  private nodes: Record<string, HTMLElement> = {};
  private actionButtons: Record<string, HTMLButtonElement> = {};
  private tyreNodes: Record<string, HTMLElement> = {};
  private armed = '';
  private armedTimer?: ReturnType<typeof setTimeout>;
  private busy = '';

  static get observedAttributes() { return ['appearance']; }
  attributeChangedCallback() { this.applyAppearance(); }

  setConfig(config: CarConfig) {
    if (!config.prefix && !config.entities?.soc) throw new Error('Set the car entity prefix (e.g. mg_windsor) or entities.soc.');
    this.config = { ...config };
    this.build();
    this.update();
  }
  set hass(value: Hass) { this.data = value; this.update(); }
  get hass() { return this.data as Hass; }
  connectedCallback() { this.build(); this.update(); }
  disconnectedCallback() { if (this.armedTimer) clearTimeout(this.armedTimer); }
  getCardSize() { return 6; }
  getGridOptions() { return { columns: 12, rows: 5, min_columns: 6, min_rows: 4 }; }
  static getStubConfig(hass: Hass) {
    const id = Object.keys(hass.states).find((e) => e.startsWith('sensor.') && e.endsWith('_soc')) || 'sensor.mg_windsor_soc';
    return { prefix: id.slice('sensor.'.length, -'_soc'.length), name: 'Windsor' };
  }

  private eid(key: CarKey) { return carEntity(this.config, key); }
  private exists(key: CarKey) { const id = this.eid(key); return !!id && !!this.data?.states[id]; }

  /** Live state; while the car's telematics sleep and HA only says "unknown", the last real value from history. */
  private e(key: CarKey): Entity | undefined {
    const id = this.eid(key);
    if (!id) return undefined;
    const live = this.data?.states[id];
    if (live && known(live.state)) return live;
    const last = this.lastKnown[id];
    if (!last) return live;
    this.staleSince = Math.min(this.staleSince, last.t);
    return { ...(live ?? { entity_id: id, attributes: {} }), state: last.s } as Entity;
  }
  private lastKnown: Record<string, { s: string; t: number }> = {};
  private staleSince = Infinity;
  private historyAsked = false;

  private async loadHistory() {
    if (this.historyAsked || !this.data?.callWS) return;
    this.historyAsked = true;
    const ids = REMEMBER.map((k) => this.eid(k)).filter((id) => id && this.data!.states[id]);
    if (!ids.length) return;
    try {
      const res = await this.data.callWS({
        type: 'history/history_during_period', start_time: new Date(Date.now() - 14 * 864e5).toISOString(),
        entity_ids: ids, minimal_response: true, no_attributes: true, significant_changes_only: false,
      }) as Record<string, { s?: string; state?: string; lu?: number; last_updated?: string; lc?: number }[]>;
      for (const id of ids) {
        const rows = res?.[id] ?? [];
        for (let i = rows.length - 1; i >= 0; i--) {
          const st = rows[i].s ?? rows[i].state;
          if (!known(st)) continue;
          const t = rows[i].lu ?? rows[i].lc;
          this.lastKnown[id] = { s: st!, t: t ? t * 1000 : Date.parse(rows[i].last_updated ?? '') || Date.now() };
          break;
        }
      }
      this.update();
    } catch { /* history is a nicety */ }
  }
  private num(key: CarKey) {
    const v = Number.parseFloat(this.e(key)?.state ?? '');
    return Number.isFinite(v) ? v : undefined;
  }
  private psi(key: CarKey) {
    const e = this.e(key);
    let v = Number.parseFloat(e?.state ?? '');
    if (!Number.isFinite(v)) return undefined;
    const unit = String(e?.attributes.unit_of_measurement ?? 'psi').toLowerCase();
    if (unit === 'bar') v *= 14.5038;
    else if (unit === 'kpa') v *= 0.145038;
    return Math.round(v);
  }

  private applyAppearance() {
    const card = this.nodes.card;
    if (!card) return;
    const dark = this.getAttribute('appearance') === 'dark';
    card.classList.toggle('dark', dark);
    card.classList.toggle('light', !dark);
  }

  private build() {
    if (this.nodes.card || (!this.config.prefix && !this.config.entities?.soc)) return;
    const style = el('style');
    style.textContent = css + glass;
    const card = el('article', 'ev light');
    this.nodes.card = card;

    const head = el('header');
    const titles = el('div', 'titles');
    this.nodes.name = el('h2');
    this.nodes.status = el('p', 'status');
    titles.append(this.nodes.name, this.nodes.status);
    this.nodes.where = el('span', 'chip');
    head.append(titles, this.nodes.where);

    const stage = el('button', 'stage');
    stage.type = 'button';
    stage.setAttribute('aria-label', 'Open battery details');
    stage.addEventListener('click', () => moreInfo(this, this.eid('soc')));
    this.nodes.car = el('div', 'car');
    const photo = el('img');
    this.nodes.carFallback = el('span', 'car-fallback');
    this.nodes.carFallback.append(icon('mdi:car-electric-outline'));
    bindPhoto(photo, photoUrl(this.config.photo || 'windsor.webp'), this.nodes.carFallback);
    if (!this.config.photo) void hasPhoto(photoUrl('windsor.webp')).then((ok) => { if (!ok) bindPhoto(photo, photoUrl('car.webp'), this.nodes.carFallback); });
    photo.alt = '';
    photo.decoding = 'async';
    const badge = el('span', 'charging-badge');
    badge.append(icon('mdi:lightning-bolt'), el('span', '', 'Charging'));
    this.nodes.car.append(photo, this.nodes.carFallback, badge);
    stage.append(this.nodes.car);

    const battery = el('section', 'battery');
    const gauge = el('div', 'gauge');
    gauge.setAttribute('role', 'meter');
    gauge.setAttribute('aria-label', 'Battery');
    gauge.setAttribute('aria-valuemin', '0');
    gauge.setAttribute('aria-valuemax', '100');
    this.nodes.bar = gauge;
    gauge.innerHTML = `<svg viewBox="0 0 120 120" aria-hidden="true">
      <circle class="g-track" cx="60" cy="60" r="50" pathLength="360" />
      <circle class="g-fill" cx="60" cy="60" r="50" pathLength="360" />
      <line class="g-limit" x1="60" y1="4" x2="60" y2="18" />
    </svg>`;
    const centre = el('div', 'g-centre');
    this.nodes.level = el('span', 'level');
    this.nodes.gaugeIcon = el('span', 'g-icon');
    centre.append(this.nodes.level, this.nodes.gaugeIcon);
    gauge.append(centre);
    this.nodes.fill = gauge.querySelector('.g-fill') as unknown as HTMLElement;
    this.nodes.limit = gauge.querySelector('.g-limit') as unknown as HTMLElement;
    const readout = el('div', 'readout');
    this.nodes.range = el('span', 'range');
    this.nodes.charge = el('p', 'charge');
    const facts = el('div', 'facts');
    this.nodes.cabin = el('span', 'fact');
    this.nodes.outside = el('span', 'fact');
    this.nodes.odo = el('span', 'fact');
    facts.append(this.nodes.cabin, this.nodes.outside, this.nodes.odo);
    readout.append(el('span', 'r-label', 'Range'), this.nodes.range, this.nodes.charge, facts);
    battery.append(gauge, readout);

    // Tyres: a small top-down car with a pill at each corner, like the Glance badge's TPMS page.
    const tyres = el('section', 'tyres');
    tyres.setAttribute('aria-label', 'Tyre pressures');
    for (const [key, label] of TYRES) {
      const t = el('button', `tyre ${key}`);
      t.type = 'button';
      t.addEventListener('click', () => moreInfo(this, this.eid(key)));
      t.append(el('span', 't-pos', label), el('span', 't-val'));
      this.tyreNodes[key] = t;
      tyres.append(t);
    }
    this.nodes.tyres = tyres;

    this.nodes.divider = el('hr', 'divider');
    const actions = el('div', 'actions');
    this.nodes.actions = actions;

    this.nodes.error = el('p', 'error');
    this.nodes.error.setAttribute('role', 'alert');
    this.nodes.error.hidden = true;

    card.append(head, stage, battery, tyres, this.nodes.divider, actions, this.nodes.error);
    this.root.replaceChildren(style, card);
    this.applyAppearance();
  }

  private actions(): Action[] {
    const out: Action[] = [];
    const svc = (domain: string, service: string, entity: string) => () => this.data!.callService(domain, service, { entity_id: entity });
    if (this.exists('lock')) {
      const s = this.e('lock')?.state;
      const locked = s === 'locked';
      out.push({
        id: 'lock', label: !known(s) ? 'Lock' : locked ? 'Locked' : 'Unlocked', glyph: !known(s) ? 'mdi:lock-question' : locked ? 'mdi:lock' : 'mdi:lock-open-variant',
        active: locked, run: svc('lock', locked ? 'unlock' : 'lock', this.eid('lock')), confirm: locked ? 'Tap again to unlock' : undefined,
      });
    }
    if (this.exists('climate')) {
      const s = this.e('climate')?.state;
      const on = known(s) && s !== 'off';
      out.push({ id: 'climate', label: on ? 'AC on' : 'AC', glyph: 'mdi:fan', active: on, run: svc('climate', on ? 'turn_off' : 'turn_on', this.eid('climate')) });
    }
    if (this.exists('location')) out.push({ id: 'where', label: 'Location', glyph: 'mdi:map-marker-outline', run: async () => moreInfo(this, this.eid('location')) });
    if (this.exists('soc')) out.push({ id: 'history', label: 'History', glyph: 'mdi:chart-line', run: async () => moreInfo(this, this.eid('soc')) });
    return out;
  }

  private async press(action: Action) {
    if (this.busy) return;
    if (action.confirm && this.armed !== action.id) {
      this.armed = action.id;
      if (this.armedTimer) clearTimeout(this.armedTimer);
      this.armedTimer = setTimeout(() => { this.armed = ''; this.update(); }, CONFIRM_MS);
      this.update();
      return;
    }
    this.armed = '';
    this.busy = action.id;
    this.setError('');
    this.update();
    try {
      await action.run();
    } catch (err) {
      const message = `${action.label} didn't go through: ${(err as Error)?.message || 'the car may be offline'}`;
      this.setError(message);
      emitError(this, message);
    } finally {
      this.busy = '';
      this.update();
    }
  }

  private setError(message: string) {
    if (!this.nodes.error) return;
    this.nodes.error.textContent = message;
    this.nodes.error.hidden = !message;
  }

  private renderActions() {
    const list = this.actions();
    const host = this.nodes.actions;
    const ids = new Set(list.map((a) => a.id));
    for (const [id, b] of Object.entries(this.actionButtons)) if (!ids.has(id)) { b.remove(); delete this.actionButtons[id]; }
    for (const action of list) {
      let b = this.actionButtons[action.id];
      if (!b) {
        b = el('button', 'action');
        b.type = 'button';
        const ring = el('span', 'ring');
        ring.append(icon(action.glyph));
        b.append(ring, el('span', 'label'));
        host.append(b);
        this.actionButtons[action.id] = b;
      }
      b.onclick = () => void this.press(action);
      const armed = this.armed === action.id;
      b.classList.toggle('active', !!action.active);
      b.classList.toggle('armed', armed);
      b.querySelector('ha-icon')?.setAttribute('icon', action.glyph);
      (b.querySelector('.label') as HTMLElement).textContent = armed && action.confirm ? 'Confirm' : action.label;
      b.setAttribute('aria-label', armed && action.confirm ? action.confirm : action.label);
      b.setAttribute('aria-pressed', String(!!action.active));
      b.disabled = !connected(this.data) || (!!this.busy && this.busy !== action.id);
      b.classList.toggle('busy', this.busy === action.id);
    }
    host.style.setProperty('--n', String(Math.max(1, list.length)));
    host.hidden = !list.length;
    this.nodes.divider.hidden = !list.length;
  }

  private update() {
    if (!this.nodes.card || !this.data) return;
    const n = this.nodes;
    if (!known(this.data.states[this.eid('soc')]?.state)) void this.loadHistory();
    this.staleSince = Infinity;
    const locale = this.data.locale?.language || undefined;
    const level = this.num('soc');
    const limit = this.exists('charge_limit') ? this.num('charge_limit') : undefined;
    const range = this.num('range');
    const unit = this.e('range')?.attributes.unit_of_measurement || 'km';
    const charging = truthy(this.e('charging')?.state);
    const plugged = this.exists('plugged') ? truthy(this.e('plugged')?.state) : charging;
    const lockState = this.exists('lock') ? this.e('lock')?.state : undefined;
    const where = this.exists('location') ? this.e('location')?.state : undefined;

    n.name.textContent = this.config.name || 'Windsor';
    const bits: string[] = [];
    bits.push(charging ? 'Charging' : plugged ? 'Plugged in' : 'Parked');
    if (lockState !== undefined) bits.push(!known(lockState) ? 'Lock unknown' : lockState === 'locked' ? 'Locked' : 'Unlocked');
    const fresh = this.data.states[this.eid('soc')]?.last_changed;
    if (this.staleSince < Infinity) bits.push(`as of ${this.when(this.staleSince, locale)}`);
    else if (fresh && Date.now() - Date.parse(fresh) > 2 * 3600e3) bits.push(`updated ${this.when(Date.parse(fresh), locale)}`);
    n.status.textContent = bits.join(' · ');
    n.card.classList.toggle('stale', this.staleSince < Infinity);
    n.card.classList.toggle('unlocked', known(lockState) && lockState !== 'locked');
    n.where.textContent = where === 'home' ? 'Home' : where === 'not_home' ? 'Away' : where ? where.replace(/_/g, ' ') : '';
    n.where.hidden = !known(where);

    n.car.classList.toggle('charging', charging);

    const pct = Math.max(0, Math.min(100, level ?? 0));
    n.level.textContent = level !== undefined ? String(Math.round(level)) : '–';
    n.range.textContent = range !== undefined ? `${Math.round(range)} ${unit}` : '–';
    n.fill.style.strokeDasharray = `${(pct / 100) * 270} 360`;
    n.bar.classList.toggle('low', level !== undefined && level < 20);
    n.bar.classList.toggle('charging', charging);
    n.gaugeIcon.replaceChildren(icon(charging ? 'mdi:lightning-bolt' : level !== undefined && level < 20 ? 'mdi:battery-alert-variant-outline' : 'mdi:battery-high'));
    (n.limit as unknown as SVGElement).style.display = limit === undefined ? 'none' : '';
    if (limit !== undefined) (n.limit as unknown as SVGElement).style.transform = `rotate(${-135 + (Math.max(0, Math.min(100, limit)) / 100) * 270}deg)`;
    n.bar.setAttribute('aria-valuenow', String(Math.round(level ?? 0)));
    n.bar.setAttribute('aria-valuetext', level !== undefined ? `${Math.round(level)}%${limit !== undefined ? `, limit ${Math.round(limit)}%` : ''}` : 'Unknown');
    n.charge.textContent = this.chargeLine(charging, plugged, limit);

    const cabin = this.num('cabin');
    const outside = this.num('outside');
    const odo = this.num('odometer');
    n.cabin.textContent = cabin !== undefined ? `Cabin ${Math.round(cabin)}°` : '';
    n.outside.textContent = outside !== undefined ? `Outside ${Math.round(outside)}°` : '';
    n.odo.textContent = odo !== undefined ? `${new Intl.NumberFormat(locale).format(Math.round(odo))} km` : '';
    n.cabin.hidden = cabin === undefined;
    n.outside.hidden = outside === undefined;
    n.odo.hidden = odo === undefined;

    const low = this.config.low_tyre_psi ?? 30;
    let anyTyre = false;
    for (const [key, label] of TYRES) {
      const t = this.tyreNodes[key];
      const v = this.exists(key) ? this.psi(key) : undefined;
      anyTyre ||= v !== undefined;
      (t.querySelector('.t-val') as HTMLElement).textContent = v !== undefined ? String(v) : '–';
      t.classList.toggle('low', v !== undefined && v < low);
      t.setAttribute('aria-label', `${label} tyre ${v !== undefined ? `${v} psi` : 'unknown'}`);
    }
    n.tyres.hidden = !anyTyre;

    this.renderActions();
  }

  private when(t: number, locale?: string) {
    const at = new Date(t);
    const sameDay = at.toDateString() === new Date().toDateString();
    return new Intl.DateTimeFormat(locale, sameDay ? { hour: '2-digit', minute: '2-digit' } : { weekday: 'short', hour: '2-digit', minute: '2-digit' }).format(at);
  }

  private chargeLine(charging: boolean, plugged: boolean, limit?: number) {
    const limitText = limit !== undefined ? ` · limit ${Math.round(limit)}%` : '';
    if (charging) {
      const power = this.num('charge_power');
      return ['Charging', power ? `${power} kW` : '', this.timeLeft()].filter(Boolean).join(' · ') + limitText;
    }
    if (plugged) return `Plugged in, not charging${limitText}`;
    return this.exists('plugged') || this.exists('charging') ? `Not plugged in${limitText}` : limitText.replace(/^ · l/, 'L');
  }

  /** Remaining charge time: minutes, hours, or a finish timestamp, whichever the integration reports. */
  private timeLeft() {
    const e = this.e('charge_time');
    if (!known(e?.state)) return '';
    const raw = e!.state;
    let mins: number;
    if (Number.isFinite(Number(raw))) {
      const u = String(e!.attributes.unit_of_measurement ?? 'min').toLowerCase();
      mins = Number(raw) * (u.startsWith('h') ? 60 : u.startsWith('s') ? 1 / 60 : 1);
    } else {
      const at = Date.parse(raw);
      if (Number.isNaN(at)) return '';
      mins = (at - Date.now()) / 60000;
    }
    if (!(mins > 0)) return '';
    mins = Math.round(mins);
    return `full in ${mins >= 60 ? `${Math.floor(mins / 60)}h ${mins % 60}m` : `${mins} min`}`;
  }
}
