import type { TimelineEvent } from '../data/schema';

/** "1113–1150", "111 eKr", "1975" … */
export const eventWhen = (e: Pick<TimelineEvent, 'year' | 'label'>) => e.label ?? (e.year < 0 ? `${-e.year} eKr` : String(e.year));
