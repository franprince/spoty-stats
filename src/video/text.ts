import type { SoundtrackLanguage } from '../shared/soundtrack';

const en = {
  locale: 'en',
  months:
    'January February March April May June July August September October November December'.split(
      ' ',
    ),
  hours: 'hours',
  events: 'events',
  hoursShort: 'h',
  last12: 'Last 12 months',
  yearToDate: 'Year to date',
  since: (day: string) => 'Since ' + day,
  final: 'FINAL',
  gap: 'GAP',
  tie: 'TIE',
  newLeader: 'NEW #1',
  lead: 'LEAD',
  sharedLead: 'Shared lead',
  noRanking: 'No ranking yet',
  finishesFirst: (name: string) => `${name} finishes first`,
  takesLead: (name: string) => `${name} takes the lead`,
  leadsBy: (name: string, gap: string) => `${name} leads by ${gap}`,
  leads: (name: string) => `${name} leads`,
  partial: 'Partial window',
  noNew: 'No new records',
  excluded: (count: string) => `${count} events excluded from hours`,
  emptyHours: 'No measured listening in this window',
  emptyEvents: 'No music records in this window',
  onRepeat: 'ON REPEAT',
};
const es: typeof en = {
  locale: 'es',
  months:
    'Enero Febrero Marzo Abril Mayo Junio Julio Agosto Septiembre Octubre Noviembre Diciembre'.split(
      ' ',
    ),
  hours: 'horas',
  events: 'escuchas',
  hoursShort: 'h',
  last12: 'Últimos 12 meses',
  yearToDate: 'Año en curso',
  since: (day) => 'Desde ' + day,
  final: 'FINAL',
  gap: 'VACÍO',
  tie: 'EMPATE',
  newLeader: 'NUEVO',
  lead: 'LÍDER',
  sharedLead: 'Liderazgo compartido',
  noRanking: 'Aún sin ranking',
  finishesFirst: (name) => `${name} termina primero`,
  takesLead: (name) => `${name} toma la delantera`,
  leadsBy: (name, gap) => `${name} lidera por ${gap}`,
  leads: (name) => `${name} lidera`,
  partial: 'Ventana parcial',
  noNew: 'Sin registros nuevos',
  excluded: (count) => `${count} sin duración medida`,
  emptyHours: 'Sin escucha medida en esta ventana',
  emptyEvents: 'Sin música en esta ventana',
  onRepeat: 'EN LOOP',
};
const texts = { en, es };

/** Every string drawn inside the video. Unknown languages read as English. */
export function videoText(language: SoundtrackLanguage | undefined) {
  return texts[language ?? 'en'] ?? en;
}
