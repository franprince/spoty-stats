export interface LifeChapter {
  id: string;
  title: string;
  note: string;
  from_day: string;
  to_day: string;
  created_at: string;
  updated_at: string;
}

export interface EraSummary {
  from: string;
  to: string;
  events: number;
  measured_ms: number;
  measured_events: number;
  active_days: number;
  earlier: {
    from: string;
    to: string;
    events: number;
    measured_ms: number;
    measured_events: number;
    active_days: number;
  };
  later: {
    from: string;
    to: string;
    events: number;
    measured_ms: number;
    measured_events: number;
    active_days: number;
  };
  leaders: {
    key: string;
    name: string;
    earlier: number;
    later: number;
    change: number;
    earlier_rank: number | null;
    later_rank: number | null;
  }[];
}

export interface RediscoveryItem {
  key: string;
  title: string;
  artist: string;
  uri: string | null;
  plays: number;
  last_day: string;
  days_away: number;
}

export interface Journey {
  key: string;
  name: string;
  first_day: string;
  last_day: string;
  events: number;
  measured_ms: number;
  months: { month: string; events: number }[];
  returns: { day: string; days_away: number }[];
}

export interface ContextBucket {
  name: string;
  count: number;
}
export interface ContextField {
  supplied: number;
  values: ContextBucket[];
}
