import { ScheduledVisit } from '../types';

const VISITS_STORAGE_PREFIX = 'rastreapisos_scheduled_visits_v1:';

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function getTomorrowIsoDate(): string {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

export function formatVisitDateEs(dateStr: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec((dateStr || '').trim());
  if (!m) return dateStr;
  return `${m[3]}/${m[2]}/${m[1]}`;
}

export function formatVisitShortDateEs(dateStr: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec((dateStr || '').trim());
  if (!m) return dateStr;
  return `${m[3]}/${m[2]}`;
}

function toCompactLocalDateTime(dateStr: string, timeStr: string, addMinutes = 0): string {
  const dm = /^(\d{4})-(\d{2})-(\d{2})$/.exec((dateStr || '').trim());
  const tm = /^(\d{2}):(\d{2})$/.exec((timeStr || '').trim());
  const y = dm ? Number(dm[1]) : new Date().getFullYear();
  const mo = dm ? Number(dm[2]) - 1 : new Date().getMonth();
  const day = dm ? Number(dm[3]) : new Date().getDate();
  const hh = tm ? Number(tm[1]) : 18;
  const mm = tm ? Number(tm[2]) : 0;
  const dt = new Date(y, mo, day, hh, mm + addMinutes, 0);
  return `${dt.getFullYear()}${pad2(dt.getMonth() + 1)}${pad2(dt.getDate())}T${pad2(
    dt.getHours()
  )}${pad2(dt.getMinutes())}00`;
}

function parseVisitRangeMs(dateStr: string, timeStr: string, durationMinutes: number): [number, number] | null {
  const dm = /^(\d{4})-(\d{2})-(\d{2})$/.exec((dateStr || '').trim());
  const tm = /^(\d{2}):(\d{2})$/.exec((timeStr || '').trim());
  if (!dm || !tm) return null;
  const start = new Date(
    Number(dm[1]),
    Number(dm[2]) - 1,
    Number(dm[3]),
    Number(tm[1]),
    Number(tm[2]),
    0
  ).getTime();
  const dur = Math.max(15, durationMinutes || 30);
  return [start, start + dur * 60_000];
}

export function findConflictingVisits(
  visits: ScheduledVisit[],
  candidate: { id?: string; date: string; time: string; durationMinutes: number }
): ScheduledVisit[] {
  const range = parseVisitRangeMs(
    candidate.date,
    candidate.time,
    candidate.durationMinutes
  );
  if (!range) return [];
  const [cStart, cEnd] = range;

  return visits.filter((v) => {
    if (v.id === candidate.id) return false;
    if (v.status === 'cancelada') return false;
    if (v.date !== candidate.date) return false;
    const vr = parseVisitRangeMs(v.date, v.time, v.durationMinutes);
    if (!vr) return false;
    return cStart < vr[1] && cEnd > vr[0];
  });
}

export function buildGoogleCalendarUrl(visit: ScheduledVisit): string {
  const start = toCompactLocalDateTime(visit.date, visit.time, 0);
  const end = toCompactLocalDateTime(
    visit.date,
    visit.time,
    Math.max(15, visit.durationMinutes || 30)
  );
  const summary = `Visita: ${visit.title} (${visit.listingRef})`;
  const location = [visit.address, visit.city].filter(Boolean).join(', ');
  const detailsParts = [
    `Referencia RastreaPisos: ${visit.listingRef}`,
    `Precio: ${visit.price} €/mes`,
    visit.phone ? `Teléfono: ${visit.phone}` : '',
    visit.listingUrl ? `Anuncio: ${visit.listingUrl}` : '',
    visit.notes ? `Notas: ${visit.notes}` : '',
  ].filter(Boolean);

  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: summary,
    dates: `${start}/${end}`,
    details: detailsParts.join('\n'),
    location,
  });
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

function escapeIcsText(value: string): string {
  return (value || '')
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/,/g, '\\,')
    .replace(/;/g, '\\;');
}

export function downloadVisitIcs(visit: ScheduledVisit): void {
  const start = toCompactLocalDateTime(visit.date, visit.time, 0);
  const end = toCompactLocalDateTime(
    visit.date,
    visit.time,
    Math.max(15, visit.durationMinutes || 30)
  );
  const nowStamp = toCompactLocalDateTime(
    `${new Date().getFullYear()}-${pad2(new Date().getMonth() + 1)}-${pad2(new Date().getDate())}`,
    `${pad2(new Date().getHours())}:${pad2(new Date().getMinutes())}`,
    0
  );
  const summary = `Visita: ${visit.title} (${visit.listingRef})`;
  const location = [visit.address, visit.city].filter(Boolean).join(', ');
  const description = [
    `Referencia: ${visit.listingRef}`,
    `Precio: ${visit.price} €/mes`,
    visit.phone ? `Teléfono: ${visit.phone}` : '',
    visit.listingUrl ? `Anuncio: ${visit.listingUrl}` : '',
    visit.notes ? `Notas: ${visit.notes}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//RastreaPisos//Visitas//ES',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${visit.id}@rastreapisos`,
    `DTSTAMP:${nowStamp}`,
    `DTSTART:${start}`,
    `DTEND:${end}`,
    `SUMMARY:${escapeIcsText(summary)}`,
    `LOCATION:${escapeIcsText(location)}`,
    `DESCRIPTION:${escapeIcsText(description)}`,
    'END:VEVENT',
    'END:VCALENDAR',
  ];

  const blob = new Blob([lines.join('\r\n')], {
    type: 'text/calendar;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `visita-${visit.listingRef || visit.id}.ics`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function loadScheduledVisits(userKey: string): ScheduledVisit[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(`${VISITS_STORAGE_PREFIX}${userKey || 'guest'}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveScheduledVisits(userKey: string, visits: ScheduledVisit[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      `${VISITS_STORAGE_PREFIX}${userKey || 'guest'}`,
      JSON.stringify(visits.slice(0, 500))
    );
  } catch {
    // ignore storage errors
  }
}
