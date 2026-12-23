/**
 * Vacation setback: lower all thermostats while nobody is at home and bring the previous
 * setpoints back a while before the return, because underfloor heating reacts slowly.
 * A setpoint changed by hand during the vacation counts as intended: that room leaves the setback.
 */

/** Persisted vacation setback */
export interface VacationState {
    /** Return (ms since epoch), 0 = open end (until switched off) */
    returnAt: number;
    /** Setpoint during the vacation */
    target: number;
    /** Hours before the return when the previous setpoints come back */
    preheatHours: number;
    /** Previous setpoint per thermostat (channel ID) that is still lowered */
    rooms: Record<string, number>;
    /** Rooms changed by hand during the vacation with their setpoint from before the vacation (to rejoin) */
    left: Record<string, number>;
}

/** Longest vacation that is accepted */
export const MAX_VACATION_DAYS = 366;

/**
 * Time when the previous setpoints come back, 0 for an open end.
 *
 * @param v Vacation
 */
export function preheatFrom(v: Pick<VacationState, 'returnAt' | 'preheatHours'>): number {
    return v.returnAt > 0 ? v.returnAt - v.preheatHours * 3_600_000 : 0;
}

/**
 * True when the setback has to end because the pre-heating time has come.
 *
 * @param v Vacation
 * @param now Current time
 */
export function vacationDue(v: Pick<VacationState, 'returnAt' | 'preheatHours'>, now: number): boolean {
    return v.returnAt > 0 && now >= preheatFrom(v);
}

/**
 * Reads a return time. Accepts ms since epoch, an ISO date/time, "YYYY-MM-DD" or "DD.MM.YYYY"
 * (a date without time means 00:00 local time). Empty or 0 means an open end.
 *
 * @param value Written value
 * @param now Current time
 */
export function parseReturnAt(value: unknown, now: number): { ok: true; at: number } | { ok: false; error: string } {
    if (value === null || value === undefined || value === '' || value === 0 || value === '0') {
        return { ok: true, at: 0 };
    }
    let at = NaN;
    if (typeof value === 'number') {
        at = value;
    } else if (typeof value === 'string') {
        const s = value.trim();
        const m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
        if (m) {
            at = localDate(+m[1], +m[2], +m[3]);
        } else if (/^\d{9,}$/.test(s)) {
            at = Number(s);
        } else {
            const spoken = parseSpokenDate(s, now);
            at = spoken ?? Date.parse(s);
        }
    }
    if (!Number.isFinite(at)) {
        return {
            ok: false,
            error: `"${typeof value === 'string' ? value.slice(0, 40) : typeof value}" is not a valid return date`,
        };
    }
    if (at <= now) {
        return { ok: false, error: 'the return date is in the past' };
    }
    if (at > now + MAX_VACATION_DAYS * 86_400_000) {
        return { ok: false, error: `the return date is more than ${MAX_VACATION_DAYS} days away` };
    }
    return { ok: true, at };
}

const WEEKDAYS: Record<string, number> = {
    sonntag: 0,
    montag: 1,
    dienstag: 2,
    mittwoch: 3,
    donnerstag: 4,
    freitag: 5,
    samstag: 6,
    sonnabend: 6,
    so: 0,
    mo: 1,
    di: 2,
    mi: 3,
    do: 4,
    fr: 5,
    sa: 6,
    sunday: 0,
    monday: 1,
    tuesday: 2,
    wednesday: 3,
    thursday: 4,
    friday: 5,
    saturday: 6,
};

const RELATIVE_DAYS: Record<string, number> = { heute: 0, today: 0, morgen: 1, tomorrow: 1, übermorgen: 2 };

/**
 * Reads a date as people type it into a messenger: "24.12.", "24.12", "24.12.26", "24.12.2026",
 * "morgen", "übermorgen", "Sonntag", each optionally followed by a time ("18", "18:00", "18.30", "18 Uhr"),
 * or a time alone ("18:00" = today, tomorrow when already past). A date without time means 00:00.
 * Returns null when the text does not look like such a date, NaN for an impossible date.
 *
 * @param text Typed text
 * @param now Current time
 */
export function parseSpokenDate(text: string, now: number): number | null {
    const tokens = text
        .toLowerCase()
        .replace(/,/g, ' ')
        .replace(/\b(um|am|den|zum|at|on)\b/g, ' ')
        .replace(/(\d)\s*uhr\b/g, '$1h')
        .trim()
        .split(/\s+/)
        .filter(Boolean);
    if (!tokens.length || tokens.length > 2) {
        return null;
    }
    const today = new Date(now);
    const clock = (t: string): [number, number] | null => {
        const m = /^(\d{1,2})(?:[:.](\d{2}))?h?$/.exec(t);
        if (!m || (!m[2] && !t.endsWith('h') && tokens.length === 1)) {
            return null; // a lone "18" is not a time; "18 Uhr" / "18:00" are
        }
        const h = +m[1];
        const mi = m[2] ? +m[2] : 0;
        return h <= 23 && mi <= 59 ? [h, mi] : null;
    };
    const day = (t: string): { y: number; mo: number; d: number; fixed: boolean } | 'weekday' | null => {
        if (t in RELATIVE_DAYS) {
            const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() + RELATIVE_DAYS[t]);
            return { y: d.getFullYear(), mo: d.getMonth() + 1, d: d.getDate(), fixed: true };
        }
        if (t in WEEKDAYS) {
            return 'weekday';
        }
        const m = /^(\d{1,2})\.(\d{1,2})\.?(\d{2}|\d{4})?$/.exec(t);
        if (!m) {
            return null;
        }
        const y = m[3] ? (m[3].length === 2 ? 2000 + +m[3] : +m[3]) : today.getFullYear();
        return { y, mo: +m[2], d: +m[1], fixed: !!m[3] };
    };

    const timeAlone = (t: string): number | null => {
        const c = clock(t);
        if (!c) {
            return null;
        }
        const at = localDate(today.getFullYear(), today.getMonth() + 1, today.getDate(), c[0], c[1]);
        return at > now
            ? at
            : new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1, c[0], c[1]).getTime();
    };
    const dayTok = tokens[0];
    const timeTok: string | undefined = tokens[1];
    const dayPart = day(dayTok);
    if (!dayPart && tokens.length === 1) {
        return timeAlone(dayTok);
    }
    if (!dayPart) {
        return null;
    }
    const time: [number, number] | null = timeTok === undefined ? [0, 0] : clock(timeTok);
    if (!time) {
        return timeTok !== undefined && /^\d/.test(timeTok) ? NaN : null;
    }
    if (dayPart === 'weekday') {
        const wd = WEEKDAYS[dayTok];
        let diff = (wd - today.getDay() + 7) % 7;
        const candidate = (): number =>
            localDate(today.getFullYear(), today.getMonth() + 1, today.getDate() + diff, time[0], time[1]);
        if (diff === 0 && (timeTok === undefined || candidate() <= now)) {
            diff = 7;
        }
        // let Date roll the day over month ends
        return new Date(today.getFullYear(), today.getMonth(), today.getDate() + diff, time[0], time[1]).getTime();
    }
    let at = localDate(dayPart.y, dayPart.mo, dayPart.d, time[0], time[1]);
    if (!Number.isFinite(at) && tokens.length === 1) {
        // "18.30" is no date, but a time
        return timeAlone(dayTok) ?? NaN;
    }
    if (!dayPart.fixed && Number.isFinite(at) && at <= now) {
        at = localDate(dayPart.y + 1, dayPart.mo, dayPart.d, time[0], time[1]);
    }
    return at;
}

function localDate(y: number, mo: number, d: number, h = 0, mi = 0): number {
    if (h > 23 || mi > 59) {
        return NaN;
    }
    const date = new Date(y, mo - 1, d, h, mi);
    // reject dates like 31.02. that Date would roll over
    return date.getFullYear() === y && date.getMonth() === mo - 1 && date.getDate() === d ? date.getTime() : NaN;
}

/**
 * Decides which thermostats are lowered. Rooms without a known setpoint or already at or below the
 * vacation setpoint are left alone (nothing to restore later).
 *
 * @param rooms Thermostats with their normal setpoint (during a boost: the setpoint before the boost)
 * @param target Setpoint during the vacation
 */
export function planSetback(
    rooms: Array<{ id: string; setpoint: number | null }>,
    target: number,
): { lower: Record<string, number>; unknown: string[]; alreadyLow: string[] } {
    const lower: Record<string, number> = {};
    const unknown: string[] = [];
    const alreadyLow: string[] = [];
    for (const r of rooms) {
        if (r.setpoint === null || !Number.isFinite(r.setpoint)) {
            unknown.push(r.id);
        } else if (r.setpoint <= target + 0.01) {
            alreadyLow.push(r.id);
        } else {
            lower[r.id] = r.setpoint;
        }
    }
    return { lower, unknown, alreadyLow };
}

/**
 * Decides what a reported setpoint means during the vacation.
 * 'manual': someone changed a lowered room by hand, it leaves the setback.
 *
 * @param v Vacation
 * @param id Thermostat (channel ID)
 * @param reported Setpoint reported by the device
 * @param boostTarget Setpoint of a running boost of this room, null without boost
 */
export function vacationAfterReport(
    v: VacationState,
    id: string,
    reported: number,
    boostTarget: number | null,
): 'none' | 'keep' | 'manual' {
    if (!(id in v.rooms)) {
        return 'none';
    }
    if (Math.abs(reported - v.target) < 0.01) {
        return 'keep';
    }
    if (boostTarget !== null && Math.abs(reported - boostTarget) < 0.01) {
        return 'keep';
    }
    return 'manual';
}

function setpointMap(value: unknown): Record<string, number> | null {
    if (value === undefined) {
        return {};
    }
    if (
        value &&
        typeof value === 'object' &&
        !Array.isArray(value) &&
        Object.values(value).every(n => typeof n === 'number' && Number.isFinite(n))
    ) {
        return { ...(value as Record<string, number>) };
    }
    return null;
}

/**
 * Restores the vacation from its persisted JSON. Invalid content gives null.
 *
 * @param json Stored value
 */
export function parseVacation(json: unknown): VacationState | null {
    if (typeof json !== 'string' || json === '') {
        return null;
    }
    try {
        const v = JSON.parse(json) as Partial<VacationState>;
        const rooms = v.rooms === undefined ? null : setpointMap(v.rooms);
        const left = setpointMap(v.left);
        if (
            typeof v.returnAt === 'number' &&
            typeof v.target === 'number' &&
            typeof v.preheatHours === 'number' &&
            Number.isFinite(v.returnAt + v.target + v.preheatHours) &&
            rooms &&
            left
        ) {
            return { returnAt: v.returnAt, target: v.target, preheatHours: v.preheatHours, rooms, left };
        }
    } catch {
        // fall through
    }
    return null;
}

/**
 * Takes a lowered room out of the setback and remembers its setpoint from before the vacation.
 *
 * @param v Vacation (changed in place)
 * @param id Thermostat (channel ID)
 */
export function leaveSetback(v: VacationState, id: string): boolean {
    if (!(id in v.rooms)) {
        return false;
    }
    v.left[id] = v.rooms[id];
    delete v.rooms[id];
    return true;
}

/**
 * Setpoint to come back to when a room rejoins the setback: the one from before the vacation,
 * else the current setpoint. Null when the room cannot rejoin (nothing above the vacation setpoint to restore).
 *
 * @param v Vacation
 * @param id Thermostat (channel ID)
 * @param current Current setpoint of the room
 */
export function rejoinPrevious(v: VacationState, id: string, current: number | null): number | null {
    if (id in v.rooms) {
        return null;
    }
    const previous = id in v.left ? v.left[id] : current;
    return previous !== null && Number.isFinite(previous) && previous > v.target + 0.01 ? previous : null;
}

/** A vacation command typed into Telegram */
export type VacationCommand =
    { kind: 'on'; returnAt: string } | { kind: 'off' } | { kind: 'status' } | { kind: 'rejoin'; address: string };

/**
 * Whether the adapter answers a command. With the commands switched off only the button of its own message is left.
 *
 * @param cmd Command from Telegram
 * @param enabled Setting "telegramCommands"
 */
export function handlesCommand(cmd: VacationCommand, enabled: boolean): boolean {
    return enabled || cmd.kind === 'rejoin';
}

/** Prefix of the callback data of the "rejoin" button */
export const REJOIN_PREFIX = 'jhbm:rejoin:';

/**
 * Reads a Telegram message: "Urlaub", "Urlaub bis 24.12.", "Urlaub 24.12.2026 18:00", "Urlaub aus",
 * "Urlaub Status" (also English "vacation ...") or the data of the rejoin button.
 * The telegram adapter puts the sender in front: "[Name]Urlaub aus".
 *
 * @param request Value of telegram.N.communicate.request
 */
export function parseVacationCommand(request: unknown): VacationCommand | null {
    if (typeof request !== 'string') {
        return null;
    }
    const text = request.replace(/^\[[^\]]*\]/, '').trim();
    const rejoin = new RegExp(`^${REJOIN_PREFIX}([0-9A-F]{4})$`).exec(text);
    if (rejoin) {
        return { kind: 'rejoin', address: rejoin[1] };
    }
    const m = /^\/?(?:urlaub|vacation)\b\s*(.*)$/i.exec(text);
    if (!m) {
        return null;
    }
    const rest = m[1].trim().toLowerCase();
    if (/^(aus|ende|beenden|stop|off|end)$/.test(rest)) {
        return { kind: 'off' };
    }
    if (/^(status|\?|info)$/.test(rest)) {
        return { kind: 'status' };
    }
    if (/^(an|ein|start|on)?$/.test(rest)) {
        return { kind: 'on', returnAt: '' };
    }
    return { kind: 'on', returnAt: rest.replace(/^(bis|until)\s+/, '') };
}

/**
 * Short local date and time, e.g. "24.12. 18:00".
 *
 * @param ms Time
 * @param german German format
 */
export function shortTime(ms: number, german: boolean): string {
    const d = new Date(ms);
    const p = (n: number): string => String(n).padStart(2, '0');
    const time = `${p(d.getHours())}:${p(d.getMinutes())}`;
    return german ? `${p(d.getDate())}.${p(d.getMonth() + 1)}. ${time}` : `${d.getMonth() + 1}/${d.getDate()} ${time}`;
}

const c = (n: number, german: boolean): string => (german ? n.toFixed(1).replace('.', ',') : n.toFixed(1));

/**
 * Status of the vacation setback for Telegram.
 *
 * @param v Vacation, null when off
 * @param german German text
 * @param nameOf Room name of a channel ID
 */
export function statusText(v: VacationState | null, german: boolean, nameOf: (id: string) => string): string {
    if (!v) {
        return german ? '🏠 Urlaubsabsenkung ist aus.' : '🏠 Vacation setback is off.';
    }
    const lowered = Object.keys(v.rooms).map(nameOf).join(', ');
    const left = Object.keys(v.left).map(nameOf).join(', ');
    if (german) {
        return [
            `🧳 Urlaubsabsenkung läuft (${c(v.target, true)} °C).`,
            v.returnAt
                ? `Rückkehr ${shortTime(v.returnAt, true)}, vorheizen ab ${shortTime(preheatFrom(v), true)}.`
                : 'Ohne Rückkehrdatum – endet mit „Urlaub aus“.',
            `Abgesenkt: ${lowered || '–'}`,
            ...(left ? [`Von Hand verstellt: ${left}`] : []),
        ].join('\n');
    }
    return [
        `🧳 Vacation setback is on (${c(v.target, false)} °C).`,
        v.returnAt
            ? `Return ${shortTime(v.returnAt, false)}, pre-heating from ${shortTime(preheatFrom(v), false)}.`
            : 'No return date – ends with "vacation off".',
        `Lowered: ${lowered || '–'}`,
        ...(left ? [`Changed by hand: ${left}`] : []),
    ].join('\n');
}

/**
 * Text of the message sent when a room is changed by hand during the vacation.
 *
 * @param german German text
 * @param room Room name from the JUNG HOME export
 * @param celsius New setpoint
 * @param atDevice Changed at the thermostat (true) or through ioBroker (false)
 */
export function manualChangeText(german: boolean, room: string, celsius: number, atDevice: boolean): string {
    if (german) {
        return (
            `🌡️ Heizung im Urlaub: ${room} wurde ${atDevice ? 'am Thermostat' : 'über ioBroker'} auf ` +
            `${c(celsius, true)} °C gestellt. Die Änderung gilt als gewollt, der Raum ist aus der ` +
            `Urlaubsabsenkung genommen.`
        );
    }
    return (
        `🌡️ Heating on vacation: ${room} was set to ${c(celsius, false)} °C ${atDevice ? 'at the thermostat' : 'through ioBroker'}. ` +
        `The change counts as intended, the room has left the vacation setback.`
    );
}

/**
 * Label of the rejoin button.
 *
 * @param german German text
 */
export function rejoinButton(german: boolean): string {
    return german ? '↩️ Zurück in die Urlaubsabsenkung' : '↩️ Back to the vacation setback';
}

/**
 * Answer after a rejoin.
 *
 * @param german German text
 * @param room Room name
 * @param target Vacation setpoint
 * @param previous Setpoint that comes back at the end
 */
export function rejoinText(german: boolean, room: string, target: number, previous: number): string {
    return german
        ? `↩️ ${room} ist wieder in der Urlaubsabsenkung (${c(target, true)} °C), danach zurück auf ${c(previous, true)} °C.`
        : `↩️ ${room} is back in the vacation setback (${c(target, false)} °C), afterwards back to ${c(previous, false)} °C.`;
}
