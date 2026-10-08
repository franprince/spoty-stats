import type { Coverage } from '../../shared/types';

export interface ImportPage {
  total: number;
  imports: {
    id: string;
    name: string;
    source: string;
    imported_at: string;
    records: number;
    rejected: number;
  }[];
}

export interface ArchiveData {
  catalog?: { entities: { kind: string; count: number; images: number }[] };
  coverage: Coverage;
  spotify_attempts: {
    id: number;
    started_at: string;
    completed_at: string | null;
    outcome: 'running' | 'empty' | 'success' | 'failed';
    received: number;
    inserted: number;
    error: string | null;
  }[];
  spotify: {
    configured: boolean;
    connected: boolean;
    enabled: boolean;
    syncing: boolean;
    update_status:
      | 'disconnected'
      | 'paused'
      | 'running'
      | 'failed'
      | 'stale'
      | 'waiting'
      | 'healthy';
    interval_minutes: number;
    last_success: string | null;
    last_attempt: string | null;
    last_error: string | null;
    possible_gap: string | null;
    cooldown_until: number;
  };
}

export interface ReviewData {
  ambiguous: { title: string; artist: string; reason: string }[];
  rejected: { name: string; row_number: number; reason: string }[];
}
