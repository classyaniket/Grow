export type Platform = "youtube" | "instagram";
export type PostStatus = "scheduled" | "working" | "posted" | "failed" | "cancelled";
export const MAX_ACCOUNTS_PER_PLATFORM = 3;
export const MAX_VIDEO_MB = 100;
export const VIDEO_TTL_DAYS = 3;
export interface Account {
  id: string;
  provider: Platform;
  platform_id: string;
  handle: string;
  name: string;
  color: string;
  access_token_enc: string;
  refresh_token_enc: string;
  expires_at: string | null;
  scopes: string;
  status: "connected" | "error" | "disconnected";
  detail: string | null;
  connected_at: string;
}
export interface Video {
  id: string;
  title: string;
  description: string;
  cloudinary_public_id: string;
  secure_url: string;
  size_bytes: number;
  mime: string;
  duration_s: number | null;
  status: "uploading" | "ready" | "deleted";
  deleted_at: string | null;
  created_at: string;
}
export interface Post {
  id: string;
  video_id: string;
  account_id: string;
  platform: Platform;
  title: string;
  caption: string;
  hashtags: string;
  scheduled_at: string;
  status: PostStatus;
  attempts: number;
  next_try_at: string | null;
  external_id: string | null;
  external_url: string | null;
  last_error: string | null;
  keep_file: boolean;
  meta: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}
export interface UploadSession {
  post_id: string;
  session_uri: string;
  offset_bytes: number;
  total_bytes: number;
  updated_at: string;
}
export interface Run {
  id: string;
  kind: string;
  trigger: string;
  ref_id: string | null;
  started_at: string;
  finished_at: string | null;
  status: "ok" | "error" | "skipped" | "running";
  message: string;
  error: string | null;
}
export interface Heartbeat {
  source: string;
  last_seen_at: string;
  detail: string | null;
}
export interface VideoStat {
  video_id: string;
  platform: Platform;
  account_id: string;
  external_id: string;
  day: string;
  views: number;
  likes: number;
  comments: number;
  shares: number;
  saves: number | null;
  reach: number | null;
  watch_time_s: number | null;
  avg_view_pct: number | null;
  fetched_at: string;
}
export interface AccountStat {
  account_id: string;
  platform: Platform;
  day: string;
  followers: number | null;
  views: number | null;
  likes: number | null;
  comments: number | null;
  media_count: number | null;
  fetched_at: string;
}
export interface CommentRow {
  id: string;
  platform: Platform;
  account_id: string | null;
  external_id: string;
  video_id: string | null;
  author: string;
  text: string;
  like_count: number;
  published_at: string;
  fetched_at: string;
  replied_at: string | null;
  reply_text: string | null;
  hidden_at: string | null;
  hide_reason: string | null;
  moderated_at: string | null;
}
export interface PostAttempt {
  id: string;
  post_id: string;
  attempt: number;
  started_at: string;
  finished_at: string | null;
  status: "running" | "ok" | "error" | "skipped";
  message: string;
  error: string | null;
}
export interface Report {
  id: string;
  kind: "advice" | "stuck" | "audience" | "ideas";
  title: string;
  body: string;
  subject: string | null;
  data_summary: string;
  created_at: string;
}
export type TriggerType = "any_post" | "next_post" | "specific_post" | "story_reply" | "dm_keyword";
export interface DmFlow {
  id: string;
  account_id: string;
  name: string;
  enabled: boolean;
  trigger_type: TriggerType;
  media_id: string | null;
  keywords: string[];
  match_any: boolean;
  whole_word: boolean;
  prompt_text: string;
  visit_button_label: string;
  confirm_button_label: string;
  gate: boolean;
  link_text: string;
  code_word: string;
  follow_up: boolean;
  follow_up_text: string;
  follow_up_delay_minutes: number;
  auto_reply: boolean;
  auto_reply_text: string;
  created_at: string;
  updated_at: string;
}
export type DmStage =
  | "entered" | "prompt_sent" | "awaiting_follow" | "awaiting_code" | "follow_confirmed"
  | "link_sent" | "completed" | "failed" | "no_follow_up";
export interface DmEntry {
  id: string;
  flow_id: string;
  igsid: string;
  username: string | null;
  media_id: string | null;
  comment_id: string | null;
  stage: DmStage;
  follow_confirmed: boolean;
  follow_checks: number;
  prompt_sent_at: string | null;
  last_user_action_at: string | null;
  link_sent_at: string | null;
  link_clicked_at: string | null;
  follow_up_sent_at: string | null;
  next_check_at: string | null;
  attempts: number;
  last_error: string | null;
  auto_reply_status: "ok" | "error" | null;
  auto_reply_error: string | null;
  created_at: string;
  updated_at: string;
}
export interface DmMessage {
  id: string;
  flow_id: string | null;
  entry_id: string | null;
  kind: string;
  text: string;
  platform_message_id: string | null;
  status: "ok" | "error";
  error: string | null;
  created_at: string;
}
export interface DmEvent {
  id: string;
  type: string;
  summary: string;
  created_at: string;
}
export interface Settings {
  voice_samples: string;
  banned_words: string[];
  old_reply_cap: number;
  moderation: boolean;
}
export interface UploadToken {
  token: string;
  note: string | null;
  exp: number;
  used: boolean;
  video_id: string | null;
  created_at: string;
}
