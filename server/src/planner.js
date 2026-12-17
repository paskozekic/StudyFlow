import { addDays, diffDays, weekday } from './dates.js';
import { fromMinutes } from './freeTime.js';

const EPS = 1e-6;
const PRIORITY_WEIGHT = { 1: 1, 2: 1.5, 3: 2 };
const MIN_PIECE_MIN = 30; // kraći ostatak slobodnog vremena ne koristi se za učenje
const EARLY_PACE = 1.5;
const FOCUS_PERIODS = { morning: [0, 720], afternoon: [720, 1020], evening: [1020, 1440] };
/** Redoslijed dana odmora: prvo nedjelja, zatim subota, pa srijeda (predah usred tjedna). */
export const REST_DAY_ORDER = [0, 6, 3];

const roundUp = (hours, slot) => Math.ceil(hours / slot - EPS) * slot;
const isWeekend = (day) => weekday(day) === 0 || weekday(day) === 6;
const wholeSlots = (minutes) => Math.floor(minutes / MIN_PIECE_MIN) * MIN_PIECE_MIN;

/**
 * Raspoređuje preostale sate učenja u slobodne termine od `today` do dana prije roka.
 *
 * 1. Koliko sati po danu: svaka obveza dobiva svoj "potrebni dnevni tempo" (preostali sati /
 *    preostali dani). Kad slobodnog vremena nema dovoljno, prednost imaju obveze s većim
 *    tempom i prioritetom; ono što ne stane, drugi prolaz smješta u najranije slobodne dane.
 * 2. Kada u danu: sati se slažu u slobodne intervale redom hitnosti, u blokovima, izmjenjujući
 *    obveze kako se jedan predmet ne bi učio satima bez prekida.
 *
 * Profil učenja (vidi profile.js) dodaje dnevni limit, duljinu bloka i pauze, najveći broj
 * kolegija na dan, dane za ponavljanje, početak pripreme po vrsti, doba dana i dane odmora u
 * tjednu. Sve su to želje: ako inače ne bi stalo do roka, planer ih redom popušta, dane odmora
 * pretposljednje, a dnevni limit zadnji.
 *
 * @param {object} input
 * @param {{id:number, type?:string, due_date:string, effort_hours:number, priority:number}[]} input.obligations
 * @param {Record<string, [number, number][]>} input.free  slobodni intervali po danu (minute od ponoći)
 * @param {Record<number, number>} [input.completedHours]  već odrađeni ili zadržani sati po obvezi
 * @param {Record<string, number>} [input.usedHours]  sati po danu koji se već računaju u dnevni limit
 * @param {object|null} [input.profile]
 * @param {string} input.today
 */
export function buildPlan({
  obligations,
  free,
  completedHours = {},
  usedHours = {},
  profile = null,
  today,
  slot = 0.5,
  maxBlockHours = 2,
}) {
  const prefs = profile ?? {};
  const remaining = new Map();
  for (const o of obligations) {
    const left = Number(o.effort_hours) - (completedHours[o.id] ?? 0);
    if (left > EPS && o.due_date > today) remaining.set(o.id, left);
  }

  const active = obligations.filter((o) => remaining.has(o.id));
  if (active.length === 0) return { sessions: [], warnings: [] };

  const lastDay = addDays(active.reduce((max, o) => (o.due_date > max ? o.due_date : max), today), -1);
  const days = [];
  for (let day = today; day <= lastDay; day = addDays(day, 1)) days.push(day);

  const typePrefs = (o) => prefs.types?.[o.type] ?? {};
  const blockMinutes = (o) => typePrefs(o).block_minutes ?? prefs.block_minutes ?? null;
  const chunkHours = (o) => (blockMinutes(o) ? blockMinutes(o) / 60 : slot);
  const dayBlockMin = prefs.block_minutes ?? maxBlockHours * 60;

  // Željeni raspon pripreme: od `start` do dana prije `finish`.
  const wanted = new Map(
    active.map((o) => {
      const buffered = addDays(o.due_date, -(prefs.review_days || 0));
      const startDays = typePrefs(o).start_days;
      return [
        o.id,
        {
          start: startDays ? addDays(o.due_date, -startDays) : today,
          finish: buffered > today ? buffered : o.due_date,
        },
      ];
    }),
  );
  const inWindow = (o, day) => day >= wanted.get(o.id).start && day < wanted.get(o.id).finish;
  const restDays = REST_DAY_ORDER.slice(0, prefs.rest_days || 0);
  const isRest = (day) => restDays.includes(weekday(day));

  const capacity = new Map(days.map((d) => [d, studyHours(free[d] ?? [], dayBlockMin, prefs)]));
  const perDay = new Map(days.map((d) => [d, new Map()])); // dan -> (obveza -> sati), redom hitnosti
  const used = new Map(days.map((d) => [d, usedHours[d] ?? 0]));

  const limitRoom = (day, extra = 0) => {
    const limit = (isWeekend(day) ? prefs.weekend_limit : prefs.weekday_limit) ?? Infinity;
    return Math.max(0, limit + extra - used.get(day));
  };
  const courseFull = (day, id) =>
    Boolean(prefs.max_courses_per_day) && !perDay.get(day).has(id) && perDay.get(day).size >= prefs.max_courses_per_day;

  const allocate = (day, id, hours) => {
    const map = perDay.get(day);
    map.set(id, (map.get(id) ?? 0) + hours);
    remaining.set(id, remaining.get(id) - hours);
    capacity.set(day, capacity.get(day) - hours);
    used.set(day, used.get(day) + hours);
  };

  // 1. prolaz: ravnomjeran tempo do roka
  const ahead = new Map(); // koliko je obveza zbog cijelih blokova već ispred tempa
  for (const day of days) {
    if (isRest(day)) continue;
    const candidates = active
      .filter((o) => inWindow(o, day) && remaining.get(o.id) > EPS)
      .map((o) => {
        const rate =
          (remaining.get(o.id) / diffDays(day, wanted.get(o.id).finish)) * (prefs.pace === 'early' ? EARLY_PACE : 1);
        const need = rate - (ahead.get(o.id) ?? 0);
        return { o, rate, need, score: need * (PRIORITY_WEIGHT[o.priority] ?? 1) };
      })
      .sort((a, b) => b.score - a.score || a.o.due_date.localeCompare(b.o.due_date));

    for (const { o, rate, need } of candidates) {
      const blocks = chunkHours(o) > slot;
      let hours = 0;
      if (need > EPS && !courseFull(day, o.id)) {
        hours = Math.min(roundUp(need, chunkHours(o)), remaining.get(o.id), capacity.get(day), limitRoom(day));
        if (hours > EPS) allocate(day, o.id, hours);
      }
      if (blocks) ahead.set(o.id, Math.max(0, (ahead.get(o.id) ?? 0) + Math.max(0, hours) - rate));
    }
  }

  // 2. prolaz: ostatak u najranije slobodne termine prije roka (hitniji rok prvi).
  // Svaki krug popušta još jednu želju iz profila, dnevni limit tek na kraju.
  const rounds = [{ window: true, courses: true, rest: true }, { window: true, rest: true }, { rest: true }, {}];
  const byDeadline = [...active].sort((a, b) => a.due_date.localeCompare(b.due_date));
  const fillRound = (round, extra) => {
    for (const o of byDeadline) {
      for (const day of days) {
        if (remaining.get(o.id) <= EPS || day >= o.due_date) break;
        if (round.window && !inWindow(o, day)) continue;
        if (round.courses && courseFull(day, o.id)) continue;
        if (round.rest && isRest(day)) continue;
        const hours = Math.min(remaining.get(o.id), capacity.get(day), limitRoom(day, extra));
        if (hours > EPS) allocate(day, o.id, hours);
      }
    }
  };
  const fits = (o) => remaining.get(o.id) > EPS && days.some((d) => d < o.due_date && capacity.get(d) > EPS);
  const fillRest = () => {
    for (const round of rounds) fillRound(round, 0);
    // Limit se prelazi po pola sata za sve dane, pa se višak ravnomjerno rasporedi.
    for (let extra = slot; extra <= 24 && active.some(fits); extra += slot) fillRound({}, extra);
  };

  const byId = new Map(active.map((o) => [o.id, o]));
  const place = (day) => {
    const queue = [...perDay.get(day)].map(([id, hours]) => ({
      id,
      left: Math.round(hours * 60),
      block: blockMinutes(byId.get(id)) ?? maxBlockHours * 60,
    }));
    return placeDay(day, queue, orderByFocus(free[day] ?? [], prefs.focus_time, dayBlockMin), prefs);
  };

  // Više kraćih blokova troši više pauza nego što je procijenjeno. Što zbog toga ne stane u dan,
  // seli se u druge dane. Svaki krug zatvara barem jedan dan, pa petlja sigurno završi.
  let moved = true;
  while (moved) {
    fillRest();
    moved = false;
    for (const day of days) {
      for (const q of place(day).unplaced) {
        const map = perDay.get(day);
        const hours = q.left / 60;
        if (map.get(q.id) - hours > EPS) map.set(q.id, map.get(q.id) - hours);
        else map.delete(q.id);
        remaining.set(q.id, remaining.get(q.id) + hours);
        used.set(day, used.get(day) - hours);
        capacity.set(day, 0);
        moved = true;
      }
    }
  }
  const sessions = days.flatMap((day) => place(day).sessions);

  const warnings = active
    .filter((o) => remaining.get(o.id) > EPS)
    .map((o) => ({ obligation_id: o.id, unscheduled_hours: Math.round(remaining.get(o.id) * 100) / 100 }));

  return { sessions, warnings };
}

/** Pauza nakon `count`-tog bloka u danu, u minutama. */
function breakAfter(count, prefs) {
  if (prefs.long_break_every && prefs.long_break_minutes && count % prefs.long_break_every === 0) {
    return prefs.long_break_minutes;
  }
  return prefs.break_minutes || 0;
}

/** Koliko sati čistog učenja stane u slobodne intervale kad se odbiju pauze. */
function studyHours(intervals, blockMin, prefs) {
  if (!prefs.break_minutes && !prefs.long_break_minutes) {
    return intervals.reduce((sum, [s, e]) => sum + (e - s) / 60, 0);
  }
  let total = 0;
  let count = 0;
  for (const [s, e] of intervals) {
    let cursor = s;
    while (e - cursor >= MIN_PIECE_MIN) {
      const len = wholeSlots(Math.min(blockMin, e - cursor));
      total += len;
      count += 1;
      cursor += len + breakAfter(count, prefs);
    }
  }
  return total / 60;
}

/** Intervali u dobu dana kad se student najbolje koncentrira dolaze prvi. */
function orderByFocus(intervals, focus, blockMin) {
  const period = FOCUS_PERIODS[focus];
  if (!period) return intervals;
  const preferred = [];
  const other = [];
  for (const [s, e] of intervals) {
    const from = Math.max(s, period[0]);
    const to = Math.min(e, period[1]);
    if (to - from < MIN_PIECE_MIN) {
      other.push([s, e]);
      continue;
    }
    // interval se reže samo ako sa svake strane ostane barem cijeli blok
    const cutStart = from - s >= blockMin ? from : s;
    const cutEnd = e - to >= blockMin ? to : e;
    preferred.push([cutStart, cutEnd]);
    if (cutStart > s) other.push([s, cutStart]);
    if (cutEnd < e) other.push([cutEnd, e]);
  }
  return [...preferred, ...other];
}

/** Slaže dnevne sate u slobodne intervale; obveze se izmjenjuju u blokovima, s pauzama. */
function placeDay(day, allocations, intervals, prefs) {
  const queue = allocations.filter((q) => q.left > 0);
  const out = [];
  let i = 0;
  let cursor = intervals[0]?.[0];
  let count = 0;

  const nextInterval = () => {
    const end = intervals[i][1];
    const pause = Math.max(0, cursor - end); // dio pauze koji prelazi u susjedni interval
    i += 1;
    if (i < intervals.length) cursor = intervals[i][0] + (intervals[i][0] === end ? pause : 0);
  };

  while (queue.length && i < intervals.length) {
    const room = intervals[i][1] - cursor;
    // nakon pauze ostatak intervala koristi se samo u cijelim pola sata
    const usable = room >= queue[0].left ? room : wholeSlots(room);
    if (usable <= 0) {
      nextInterval();
      continue;
    }
    const item = queue.shift();
    const len = Math.min(item.left, item.block, usable);
    const last = out[out.length - 1];
    // isti predmet odmah nakon sebe (jedini preostali) – produži blok umjesto novog
    if (last && last.obligation_id === item.id && last.endMin === cursor) {
      last.endMin += len;
    } else {
      out.push({ obligation_id: item.id, startMin: cursor, endMin: cursor + len });
    }
    count += 1;
    cursor += len + breakAfter(count, prefs);
    item.left -= len;
    if (item.left > 0) queue.push(item);
    if (cursor >= intervals[i][1]) nextInterval();
  }

  const sessions = out
    .sort((a, b) => a.startMin - b.startMin)
    .map(({ obligation_id, startMin, endMin }) => ({
      obligation_id,
      date: day,
      start_at: `${day}T${fromMinutes(startMin)}`,
      end_at: `${day}T${fromMinutes(endMin)}`,
      hours: Math.round(((endMin - startMin) / 60) * 100) / 100,
    }));
  return { sessions, unplaced: queue };
}
