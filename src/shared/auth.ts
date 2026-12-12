export interface PasskeyStatus {
  enabled: boolean;
  available: boolean;
  rp_id: string;
  reason: string | null;
}

export interface SessionStatus {
  preferences?: import('./preferences').Preferences;
  authenticated: boolean;
  password_required: boolean;
  passkeys: PasskeyStatus;
}

export interface SavedPasskey {
  id: string;
  name: string;
  rp_id: string;
  created_at: string;
  last_used_at: string | null;
}

export interface PasskeyList {
  status: PasskeyStatus;
  passkeys: SavedPasskey[];
}
