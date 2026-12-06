export type Bindings = {
  DB: D1Database;
  MEDIA: R2Bucket;

  APP_ENV?: string;
  APP_ORIGINS?: string;
  APP_URL?: string;
  API_PUBLIC_URL?: string;
  COOKIE_SAMESITE?: string;
  COOKIE_DOMAIN?: string;
  SESSION_SECRET?: string;
  SIGNUP_BONUS_CREDITS?: string;

  GROQ_API_KEY?: string;
  GROQ_MODEL?: string;
  GROQ_MODERATION_MODEL?: string;
  MODERATION_STRICT?: string;

  RUNPOD_API_KEY?: string;
  RUNPOD_ENDPOINT_ID?: string;
  RUNPOD_WEBHOOK_SECRET?: string;
  RUNPOD_MODE?: string;
  MOCK_VIDEO_URL?: string;

  R2_ACCOUNT_ID?: string;
  R2_ACCESS_KEY_ID?: string;
  R2_SECRET_ACCESS_KEY?: string;
  R2_BUCKET_NAME?: string;
  R2_PUBLIC_URL?: string;
  VIDEO_RETENTION_DAYS?: string;
  CLEANUP_ENABLED?: string;

  SOCIAL_PROVIDER?: string;
  POSTPEER_API_KEY?: string;
  POSTPEER_WEBHOOK_SECRET?: string;
  BUNDLE_API_KEY?: string;
  POST_JITTER_SECONDS?: string;
  AUTOPILOT_CREDITS_PER_POST?: string;

  PAYMENTS_MOCK?: string;
  PAYMENT_CURRENCY?: string;
  FLUTTERWAVE_SECRET_KEY?: string;
  FLUTTERWAVE_SECRET_HASH?: string;
  SETTLO_SECRET_KEY?: string;
  SETTLO_WEBHOOK_SECRET?: string;
  SETTLO_API_BASE?: string;
  SETTLO_VERSION?: string;
  PAYMENT_PROVIDER?: string;
  SELCOM_API_KEY?: string;
  SELCOM_API_SECRET?: string;
  SELCOM_VENDOR?: string;
  SELCOM_API_BASE?: string;

  CREDITS_PER_1MIN?: string;
  CREDITS_PER_APP_DEMO?: string;
  CREDITS_PER_5MIN?: string;
  MAX_ACTIVE_VIDEOS_PER_USER?: string;
};

export type Variables = {
  user: UserRow;
};

export type UserRow = {
  id: string;
  email: string;
  password_hash: string;
  name: string | null;
  role: string;
  status: string;
  credits: number;
  signup_bonus_paid: number;
  postpeer_profile_id: string | null;
  bundle_team_id: string | null;
  metadata_json: string | null;
  created_at: string;
  updated_at: string;
  last_login_at: string | null;
};

export type PublicUser = {
  id: string;
  email: string;
  name: string | null;
  role: string;
  credits: number;
  created_at: string;
};

export type VideoRow = {
  id: string;
  user_id: string;
  client_request_id: string | null;
  mode: VideoMode;
  status: VideoStatus;
  prompt: string;
  voice: string;
  avatar_key: string | null;
  avatar_url: string | null;
  screen_key: string | null;
  screen_url: string | null;
  device_type: string;
  duration_seconds: number;
  credits_cost: number;
  script_json: string | null;
  caption: string | null;
  hashtags: string | null;
  output_key: string | null;
  output_url: string | null;
  provider: string;
  runpod_job_id: string | null;
  error: string | null;
  refunded: number;
  schedule_id: string | null;
  moderation_verdict: string;
  created_at: string;
  updated_at: string;
  ready_at: string | null;
  expires_at: string | null;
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

export type SocialAccountRow = {
  id: string;
  user_id: string;
  provider: 'postpeer' | 'bundle';
  platform: 'tiktok' | 'instagram' | 'facebook';
  external_profile_id: string;
  external_username: string | null;
  display_name: string | null;
  avatar_url: string | null;
  team_id: string | null;
  status: string;
  metadata_json: string | null;
  created_at: string;
  updated_at: string;
};

export type ScheduleRow = {
  id: string;
  user_id: string;
  name: string | null;
  mode: VideoMode;
  prompt: string;
  voice: string;
  avatar_key: string | null;
  avatar_url: string | null;
  screen_key: string | null;
  device_type: string;
  target_account_ids: string;
  post_time: string;
  timezone: string;
  active: number;
  next_run_at: string | null;
  last_run_at: string | null;
  last_video_id: string | null;
  last_error: string | null;
  created_at: string;
  updated_at: string;
};

export type PostRow = {
  id: string;
  user_id: string;
  video_id: string;
  schedule_id: string | null;
  social_account_id: string;
  provider: string;
  platform: string;
  status: string;
  caption: string;
  media_url: string;
  idempotency_key: string;
  scheduled_for: string;
  next_attempt_at: string;
  attempts: number;
  external_post_id: string | null;
  external_url: string | null;
  error: string | null;
  credits_cost: number;
  refunded: number;
  created_at: string;
  updated_at: string;
  posted_at: string | null;
};

export type PaymentRow = {
  id: string;
  user_id: string;
  provider: string;
  provider_ref: string;
  pack_id: string;
  amount: number;
  currency: string;
  credits: number;
  status: string;
  checkout_url: string | null;
  provider_session_id: string | null;
  raw_json: string | null;
  created_at: string;
  updated_at: string;
  paid_at: string | null;
};

export type CreditPack = {
  id: string;
  name: string;
  credits: number;
  amount: number;
  currency: string;
  label: string;
};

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

export type ModerationResult = {
  verdict: 'allow' | 'block' | 'error';
  reason: string;
  categories: string[];
  model: string;
};
