export type User = {
  id: string;
  email: string;
  name: string | null;
  role: string;
  credits: number;
  created_at: string;
};

export type VideoMode =
  | '1min_ad'
  | 'app_demo_mobile'
  | 'app_demo_desktop'
  | '5min_story';

export type VideoStatus =
  | 'queued'
  | 'scripting'
  | 'rendering'
  | 'ready'
  | 'failed'
  | 'expired';

export type ScriptScene = {
  index: number;
  narration: string;
  visual: string;
  duration_seconds: number;
};

export type GeneratedScript = {
  title: string;
  script: string;
  caption: string;
  hashtags: string[];
  scenes: ScriptScene[];
};

export type Video = {
  id: string;
  mode: VideoMode;
  status: VideoStatus;
  prompt: string;
  voice: string;
  device_type: string;
  duration_seconds: number;
  credits_cost: number;
  script: GeneratedScript | null;
  caption: string | null;
  hashtags: string[];
  output_url: string | null;
  video_url: string | null;
  download_url: string | null;
  error: string | null;
  runpod_job_id: string | null;
  schedule_id: string | null;
  created_at: string;
  updated_at: string;
  ready_at: string | null;
  expires_at: string | null;
};

export type SocialAccount = {
  id: string;
  provider: 'postpeer' | 'bundle';
  platform: 'tiktok' | 'instagram' | 'facebook';
  external_profile_id: string;
  external_username: string | null;
  display_name: string | null;
  avatar_url: string | null;
  status: string;
  created_at: string;
};

export type Schedule = {
  id: string;
  name: string | null;
  mode: VideoMode;
  prompt: string;
  voice: string;
  avatar_key: string | null;
  avatar_url: string | null;
  device_type: string;
  target_account_ids: string[];
  post_time: string;
  timezone: string;
  active: boolean;
  next_run_at: string | null;
  last_run_at: string | null;
  last_video_id: string | null;
  last_error: string | null;
  created_at: string;
};

export type Post = {
  id: string;
  video_id: string;
  provider: string;
  platform: string;
  status: string;
  caption: string;
  external_url: string | null;
  error: string | null;
  attempts: number;
  credits_cost: number;
  scheduled_for: string;
  posted_at: string | null;
  display_name: string | null;
  created_at: string;
};

export type CreditPack = {
  id: string;
  name: string;
  credits: number;
  amount: number;
  currency: string;
  label: string;
};

export type LedgerEntry = {
  id: string;
  delta: number;
  balance_after: number;
  kind: string;
  reference: string | null;
  metadata_json: string | null;
  created_at: string;
};

export type Payment = {
  id: string;
  provider: string;
  pack_id: string;
  amount: number;
  currency: string;
  credits: number;
  status: string;
  checkout_url: string | null;
  created_at: string;
  paid_at: string | null;
};

export type DashboardData = {
  balance: number;
  stats: {
    videos: { total: number; ready: number; processing: number; failed: number };
    schedules: number;
    social_accounts: number;
  };
  videos: Video[];
  schedules: Schedule[];
  accounts: SocialAccount[];
  posts: Post[];
  ledger: LedgerEntry[];
};

export type UploadResult = {
  key: string;
  upload_url: string;
  read_url: string;
  public_url: string | null;
  content_type: string;
  expires_in: number;
};

export type ProviderInfo = {
  provider: 'postpeer' | 'bundle';
  platforms: string[];
  configured: { postpeer: boolean; bundle: boolean };
};
