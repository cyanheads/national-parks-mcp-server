/**
 * @fileoverview Domain types for the NPS Data API service. Two layers:
 * raw upstream shapes (`Nps*Raw`) that reflect the API's real, string-heavy,
 * sparse payloads, and normalized domain shapes the service returns to tool
 * handlers (numbers/booleans coerced, empty strings → null, HTML stripped).
 * @module services/nps/types
 */

/* ------------------------------------------------------------------------- *
 * Shared parameter shapes
 * ------------------------------------------------------------------------- */

/** Common pagination/filter params for the array-param endpoints. */
export interface NpsListParams {
  /** Max results (`limit`). */
  limit: number;
  /** Comma-separated park codes (already validated/joined by the handler). */
  parkCode?: string | undefined;
  /** Free-text query (`q`). */
  query?: string | undefined;
  /** Zero-based offset (`start`). */
  start?: number | undefined;
  /** Comma-separated state codes. */
  stateCode?: string | undefined;
}

/** Normalized envelope returned by list methods: data + the true total. */
export interface NpsListResult<T> {
  data: T[];
  missingCodes?: string[];
  parkCodeNotice?: string;
  /** Total matches upstream before the limit (coerced from the string envelope). */
  total: number;
}

/* ------------------------------------------------------------------------- *
 * Raw upstream record shapes (string-heavy, sparse — trust nothing)
 * ------------------------------------------------------------------------- */

export interface NpsIdName {
  id?: string;
  name?: string;
}

export interface NpsEntranceFeeRaw {
  cost?: string;
  description?: string;
  title?: string;
}

export type NpsWeekdayHours = Record<
  'monday' | 'tuesday' | 'wednesday' | 'thursday' | 'friday' | 'saturday' | 'sunday',
  string
>;

export interface NpsOperatingHoursRaw {
  description?: string;
  exceptions?: {
    name?: string;
    startDate?: string;
    endDate?: string;
    exceptionHours?: Partial<NpsWeekdayHours>;
  }[];
  name?: string;
  standardHours?: Partial<NpsWeekdayHours>;
}

export interface NpsAlertRaw {
  category?: string;
  description?: string;
  id?: string;
  lastIndexedDate?: string;
  parkCode?: string;
  title?: string;
  url?: string;
}

/** The standard envelope for `/parks`, `/alerts`, `/campgrounds`, `/thingstodo`. */
export interface NpsStandardEnvelopeRaw<T> {
  data?: T[];
  limit?: string;
  start?: string;
  total?: string;
}

/* ------------------------------------------------------------------------- *
 * Normalized domain shapes (what the service returns to handlers)
 * ------------------------------------------------------------------------- */

export interface NpsParkSummary {
  activities: string[];
  description: string;
  designation: string;
  entranceFee: string | null;
  entranceFeeTitle: string | null;
  fullName: string;
  latitude: number | null;
  longitude: number | null;
  parkCode: string;
  states: string;
  topics: string[];
  url: string;
}

export interface NpsFeeEntry {
  cost: string;
  description: string;
  title: string;
}

export interface NpsOperatingHours {
  description: string;
  exceptions: {
    name: string;
    startDate: string;
    endDate: string;
    hours: NpsWeekdayHours | null;
  }[];
  name: string;
  standardHours: NpsWeekdayHours;
}

export interface NpsAlert {
  category: string;
  description: string;
  id: string;
  lastIndexedDate: string | null;
  parkCode: string;
  title: string;
  url: string | null;
}
