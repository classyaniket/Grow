import { Pool } from "pg";
import { SCHEMA_SQL } from "./schema";
import type { Repo } from "./repo";
import type {
  Account, AccountStat, CommentRow, DmEntry, DmEvent, DmFlow, DmMessage, Heartbeat, Post, PostAttempt, Report,
  Run, UploadSession, Video, VideoStat,
} from "./types";
import { MAX_ACCOUNTS_PER_PLATFORM, type Platform } from "./types";
import { AccountLimitError } from "./accounts";

const g = globalThis as unknown as { __chPool?: Pool; __chSchema?: Promise<void> };

function pool(): Pool {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not set");
  if (!g.__chPool) {
    g.__chPool = new Pool({
      connectionString: process.env.DATABASE_URL, max: 3,
      ssl: process.env.DATABASE_URL.includes("sslmode=require") ? { rejectUnauthorized: false } : undefined,
    });
  }
  return g.__chPool;
}

const iso = (v: unknown): string | null => (v == null ? null : new Date(v as string | Date).toISOString());

const POST_COLS: Record<string, string> = {
  status: "status", attempts: "attempts", next_try_at: "next_try_at", external_id: "external_id",
  external_url: "external_url", last_error: "last_error", meta: "meta", title: "title", caption: "caption",
  hashtags: "hashtags", scheduled_at: "scheduled_at", updated_at: "updated_at", keep_file: "keep_file", account_id: "account_id",
};
const ACCOUNT_COLS = ["provider", "platform_id", "handle", "name", "color", "access_token_enc", "refresh_token_enc", "expires_at", "scopes", "status", "detail", "connected_at"];
const VIDEO_COLS = ["title", "description", "cloudinary_public_id", "secure_url", "size_bytes", "mime", "duration_s", "status", "deleted_at"];
const COMMENT_COLS = ["author", "text", "like_count", "replied_at", "reply_text", "hidden_at", "hide_reason", "moderated_at", "account_id", "video_id"];
const FLOW_COLS = ["account_id", "name", "enabled", "trigger_type", "media_id", "keywords", "match_any", "whole_word", "prompt_text",
  "visit_button_label", "confirm_button_label", "gate", "link_text", "code_word", "follow_up", "follow_up_text", "follow_up_delay_minutes",
  "auto_reply", "auto_reply_text", "updated_at"];
const ENTRY_COLS = ["username", "stage", "follow_confirmed", "follow_checks", "prompt_sent_at", "last_user_action_at", "link_sent_at",
  "link_clicked_at", "follow_up_sent_at", "next_check_at", "attempts", "last_error", "auto_reply_status", "auto_reply_error", "updated_at"];

function updateSql(table: string, id: string, patch: Record<string, unknown>, allowed: string[], jsonCols: string[] = []): { text: string; values: unknown[] } | null {
  const keys = Object.keys(patch).filter((k) => allowed.includes(k) && patch[k] !== undefined);
  if (!keys.length) return null;
  const sets = keys.map((k, i) => `${k}=$${i + 2}`).join(",");
  return { text: `UPDATE ${table} SET ${sets} WHERE id=$1`, values: [id, ...keys.map((k) => (jsonCols.includes(k) ? JSON.stringify(patch[k]) : patch[k]))] };
}

export class PgRepo implements Repo {
  async init(): Promise<void> {
    if (!g.__chSchema) g.__chSchema = pool().query(SCHEMA_SQL).then(() => undefined);
    await g.__chSchema;
  }

  private async q<T = Record<string, unknown>>(text: string, params: unknown[] = []): Promise<T[]> {
    const res = await pool().query(text, params as never[]);
    return res.rows as T[];
  }
  private async runUpdate(table: string, id: string, patch: Record<string, unknown>, allowed: string[], jsonCols: string[] = []): Promise<void> {
    const sql = updateSql(table, id, patch, allowed, jsonCols);
    if (sql) await this.q(sql.text, sql.values);
  }

  async getKV<T = unknown>(key: string): Promise<T | null> {
    const rows = await this.q<{ value: T }>("SELECT value FROM kv WHERE key=$1", [key]);
    return rows[0]?.value ?? null;
  }
  async setKV(key: string, value: unknown): Promise<void> {
    await this.q("INSERT INTO kv(key,value) VALUES($1,$2) ON CONFLICT(key) DO UPDATE SET value=$2", [key, JSON.stringify(value)]);
  }
  async delKV(key: string): Promise<void> {
    await this.q("DELETE FROM kv WHERE key=$1", [key]);
  }

  private mapAccount(x: Record<string, unknown>): Account {
    return { ...(x as unknown as Account), expires_at: iso(x.expires_at), connected_at: iso(x.connected_at)! };
  }
  async listAccounts(): Promise<Account[]> {
    const r = await this.q("SELECT * FROM accounts ORDER BY connected_at ASC");
    return r.map((x) => this.mapAccount(x));
  }
  async getAccount(id: string): Promise<Account | null> {
    const r = await this.q("SELECT * FROM accounts WHERE id=$1", [id]);
    return r[0] ? this.mapAccount(r[0]) : null;
  }
  async findAccountByPlatform(provider: string, platformId: string): Promise<Account | null> {
    const r = await this.q("SELECT * FROM accounts WHERE provider=$1 AND platform_id=$2", [provider, platformId]);
    return r[0] ? this.mapAccount(r[0]) : null;
  }
  /**
   * Add an account with a server-enforced, race-safe per-platform limit.
   *
   * A transaction takes a per-platform advisory lock (pg_advisory_xact_lock),
   * which auto-releases on commit/rollback. The lock serializes concurrent
   * adds for the same platform, so two OAuth callbacks racing to add a 4th
   * account cannot both pass the count check. The count check and the INSERT
   * happen inside the same transaction against the locked row set, making the
   * limit authoritative. Throws AccountLimitError when the cap is reached.
   */
  async addAccount(a: Account): Promise<void> {
    const client = await pool().connect();
    try {
      await client.query("BEGIN");
      // Key the advisory lock on the provider name so youtube/instagram are independent.
      await client.query("SELECT pg_advisory_xact_lock($1)", [this.platformLockKey(a.provider)]);
      const countRows = await client.query(
        "SELECT COUNT(*)::int AS n FROM accounts WHERE provider=$1 AND status='connected'",
        [a.provider],
      );
      const connected = countRows.rows[0]?.n ?? 0;
      if (connected >= MAX_ACCOUNTS_PER_PLATFORM) {
        await client.query("ROLLBACK");
        throw new AccountLimitError(a.provider);
      }
      await client.query(
        `INSERT INTO accounts(id,provider,platform_id,handle,name,color,access_token_enc,refresh_token_enc,expires_at,scopes,status,detail,connected_at)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
        [a.id, a.provider, a.platform_id, a.handle, a.name, a.color, a.access_token_enc, a.refresh_token_enc, a.expires_at, a.scopes, a.status, a.detail, a.connected_at],
      );
      await client.query("COMMIT");
    } catch (e) {
      // Ensure the transaction is released if an unexpected error occurs mid-block.
      try { await client.query("ROLLBACK"); } catch { /* already rolled back */ }
      throw e;
    } finally {
      client.release();
    }
  }

  /** Deterministic advisory-lock key for a platform (stable across processes). */
  private platformLockKey(platform: Platform): number {
    return platform === "youtube" ? 7_301_001 : 7_301_002;
  }
  async updateAccount(id: string, patch: Partial<Account>): Promise<void> {
    await this.runUpdate("accounts", id, patch, ACCOUNT_COLS);
  }

  private mapVideo(x: Record<string, unknown>): Video {
    return { ...(x as unknown as Video), size_bytes: Number(x.size_bytes), deleted_at: iso(x.deleted_at), created_at: iso(x.created_at)! };
  }
  async listVideos(): Promise<Video[]> {
    const r = await this.q("SELECT * FROM videos ORDER BY created_at DESC");
    return r.map((x) => this.mapVideo(x));
  }
  async getVideo(id: string): Promise<Video | null> {
    const r = await this.q("SELECT * FROM videos WHERE id=$1", [id]);
    return r[0] ? this.mapVideo(r[0]) : null;
  }
  async addVideo(v: Video): Promise<void> {
    await this.q(
      "INSERT INTO videos(id,title,description,cloudinary_public_id,secure_url,size_bytes,mime,duration_s,status,deleted_at,created_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)",
      [v.id, v.title, v.description, v.cloudinary_public_id, v.secure_url, v.size_bytes, v.mime, v.duration_s, v.status, v.deleted_at, v.created_at],
    );
  }
  async updateVideo(id: string, patch: Partial<Video>): Promise<void> {
    await this.runUpdate("videos", id, patch, VIDEO_COLS);
  }
  async removeVideo(id: string): Promise<void> {
    await this.q("DELETE FROM videos WHERE id=$1", [id]);
  }

  private mapPost(p: Record<string, unknown>): Post {
    return {
      ...(p as unknown as Post), scheduled_at: iso(p.scheduled_at)!, next_try_at: iso(p.next_try_at), meta: (p.meta as Record<string, unknown>) || {},
      created_at: iso(p.created_at)!, updated_at: iso(p.updated_at)!,
    };
  }
  async listPosts(limit = 100): Promise<Post[]> {
    const r = await this.q("SELECT * FROM posts ORDER BY scheduled_at DESC LIMIT $1", [limit]);
    return r.map((x) => this.mapPost(x));
  }
  async getPost(id: string): Promise<Post | null> {
    const r = await this.q("SELECT * FROM posts WHERE id=$1", [id]);
    return r[0] ? this.mapPost(r[0]) : null;
  }
  async addPost(p: Post): Promise<void> {
    await this.q(
      `INSERT INTO posts(id,video_id,account_id,platform,title,caption,hashtags,scheduled_at,status,attempts,next_try_at,external_id,external_url,last_error,keep_file,meta,created_at,updated_at)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)`,
      [p.id, p.video_id, p.account_id, p.platform, p.title, p.caption, p.hashtags, p.scheduled_at, p.status, p.attempts, p.next_try_at,
        p.external_id, p.external_url, p.last_error, p.keep_file, JSON.stringify(p.meta || {}), p.created_at, p.updated_at],
    );
  }
  async updatePost(id: string, patch: Partial<Post>): Promise<void> {
    await this.runUpdate("posts", id, patch, Object.keys(POST_COLS), ["meta"]);
  }
  private mapPostAttempt(x: Record<string, unknown>): PostAttempt {
    return {
      ...(x as unknown as PostAttempt),
      started_at: iso(x.started_at)!,
      finished_at: iso(x.finished_at),
    };
  }
  async addPostAttempt(a: PostAttempt): Promise<void> {
    await this.q(
      `INSERT INTO post_attempts(id,post_id,attempt,started_at,finished_at,status,message,error)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,
      [a.id, a.post_id, a.attempt, a.started_at, a.finished_at, a.status, a.message, a.error],
    );
  }
  async finishPostAttempt(id: string, patch: Partial<PostAttempt>): Promise<void> {
    await this.runUpdate("post_attempts", id, patch, ["finished_at", "status", "message", "error"]);
  }
  async listPostAttempts(postId: string, limit = 50): Promise<PostAttempt[]> {
    const r = await this.q(
      "SELECT * FROM post_attempts WHERE post_id=$1 ORDER BY attempt DESC LIMIT $2",
      [postId, limit],
    );
    return r.map((x) => this.mapPostAttempt(x));
  }
  async claimDuePosts(nowIso: string, limit: number): Promise<Post[]> {
    const r = await this.q(
      `UPDATE posts SET status='working', next_try_at=$3, updated_at=now()
       WHERE id IN (
         SELECT id FROM posts WHERE status IN ('scheduled','working') AND COALESCE(next_try_at, scheduled_at) <= $1
         ORDER BY scheduled_at ASC LIMIT $2 FOR UPDATE SKIP LOCKED
       ) RETURNING *`,
      [nowIso, limit, new Date(Date.now() + 10 * 60 * 1000).toISOString()],
    );
    return r.map((x) => this.mapPost(x));
  }
  async releaseStuckPosts(cutoffIso: string): Promise<number> {
    const r = await this.q(`UPDATE posts SET status='scheduled', next_try_at=$1 WHERE status='working' AND updated_at < $2 RETURNING id`, [new Date().toISOString(), cutoffIso]);
    return r.length;
  }

  async getSession(postId: string): Promise<UploadSession | null> {
    const r = await this.q("SELECT * FROM upload_sessions WHERE post_id=$1", [postId]);
    if (!r[0]) return null;
    return { ...(r[0] as unknown as UploadSession), offset_bytes: Number(r[0].offset_bytes), total_bytes: Number(r[0].total_bytes), updated_at: iso(r[0].updated_at)! };
  }
  async saveSession(s: UploadSession): Promise<void> {
    await this.q(
      `INSERT INTO upload_sessions(post_id,session_uri,offset_bytes,total_bytes,updated_at) VALUES($1,$2,$3,$4,$5)
       ON CONFLICT(post_id) DO UPDATE SET session_uri=$2, offset_bytes=$3, total_bytes=$4, updated_at=$5`,
      [s.post_id, s.session_uri, s.offset_bytes, s.total_bytes, s.updated_at],
    );
  }
  async deleteSession(postId: string): Promise<void> {
    await this.q("DELETE FROM upload_sessions WHERE post_id=$1", [postId]);
  }

  private mapRun(x: Record<string, unknown>): Run {
    return { ...(x as unknown as Run), started_at: iso(x.started_at)!, finished_at: iso(x.finished_at) };
  }
  async addRun(run: Run): Promise<void> {
    await this.q(
      "INSERT INTO automation_runs(id,kind,trigger,ref_id,started_at,finished_at,status,message,error) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)",
      [run.id, run.kind, run.trigger, run.ref_id, run.started_at, run.finished_at, run.status, run.message, run.error],
    );
  }
  async updateRun(id: string, patch: Partial<Run>): Promise<void> {
    await this.runUpdate("automation_runs", id, patch, ["finished_at", "status", "message", "error"]);
  }
  async listRuns(limit: number, kindPrefix?: string): Promise<Run[]> {
    const r = kindPrefix
      ? await this.q("SELECT * FROM automation_runs WHERE kind LIKE $2 ORDER BY started_at DESC LIMIT $1", [limit, kindPrefix + "%"])
      : await this.q("SELECT * FROM automation_runs ORDER BY started_at DESC LIMIT $1", [limit]);
    return r.map((x) => this.mapRun(x));
  }
  async lastRun(filter: { kindPrefix?: string; status?: string; since?: string }): Promise<Run | null> {
    const where: string[] = ["1=1"];
    const params: unknown[] = [];
    if (filter.kindPrefix) { params.push(filter.kindPrefix + "%"); where.push(`kind LIKE $${params.length}`); }
    if (filter.status) { params.push(filter.status); where.push(`status=$${params.length}`); }
    if (filter.since) { params.push(filter.since); where.push(`started_at >= $${params.length}`); }
    const r = await this.q(`SELECT * FROM automation_runs WHERE ${where.join(" AND ")} ORDER BY started_at DESC LIMIT 1`, params);
    return r[0] ? this.mapRun(r[0]) : null;
  }
  async heartbeat(source: string, detail: string | null): Promise<void> {
    await this.q("INSERT INTO heartbeats(source,last_seen_at,detail) VALUES($1,now(),$2) ON CONFLICT(source) DO UPDATE SET last_seen_at=now(), detail=$2", [source, detail]);
  }
  async listHeartbeats(): Promise<Heartbeat[]> {
    const r = await this.q("SELECT * FROM heartbeats ORDER BY source");
    return r.map((x) => ({ ...(x as unknown as Heartbeat), last_seen_at: iso(x.last_seen_at)! }));
  }

  async upsertVideoStat(s: VideoStat): Promise<void> {
    await this.q(
      `INSERT INTO video_stats(video_id,platform,account_id,external_id,day,views,likes,comments,shares,saves,reach,watch_time_s,avg_view_pct,fetched_at)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
       ON CONFLICT(video_id,platform,account_id,day) DO UPDATE SET external_id=$4, views=$6, likes=$7, comments=$8, shares=$9, saves=$10, reach=$11, watch_time_s=$12, avg_view_pct=$13, fetched_at=$14`,
      [s.video_id, s.platform, s.account_id, s.external_id, s.day, s.views, s.likes, s.comments, s.shares, s.saves, s.reach, s.watch_time_s, s.avg_view_pct, s.fetched_at],
    );
  }
  async listVideoStats(opts: { videoId?: string; platform?: string; accountId?: string; limit?: number } = {}): Promise<VideoStat[]> {
    const where: string[] = ["1=1"];
    const params: unknown[] = [];
    if (opts.videoId) { params.push(opts.videoId); where.push(`video_id=$${params.length}`); }
    if (opts.platform) { params.push(opts.platform); where.push(`platform=$${params.length}`); }
    if (opts.accountId) { params.push(opts.accountId); where.push(`account_id=$${params.length}`); }
    params.push(opts.limit ?? 200);
    const r = await this.q(`SELECT video_id,platform,account_id,external_id,day::text AS day,views,likes,comments,shares,saves,reach,watch_time_s,avg_view_pct,fetched_at FROM video_stats WHERE ${where.join(" AND ")} ORDER BY day DESC LIMIT $${params.length}`, params);
    return r.map((x) => ({
      ...(x as unknown as VideoStat), views: Number(x.views), likes: Number(x.likes), comments: Number(x.comments), shares: Number(x.shares),
      saves: x.saves == null ? null : Number(x.saves), reach: x.reach == null ? null : Number(x.reach),
      watch_time_s: x.watch_time_s == null ? null : Number(x.watch_time_s), avg_view_pct: x.avg_view_pct == null ? null : Number(x.avg_view_pct),
      fetched_at: iso(x.fetched_at)!,
    }));
  }
  async upsertAccountStat(s: AccountStat): Promise<void> {
    await this.q(
      `INSERT INTO account_stats(account_id,platform,day,followers,views,likes,comments,media_count,fetched_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)
       ON CONFLICT(account_id,day) DO UPDATE SET platform=$2, followers=$4, views=$5, likes=$6, comments=$7, media_count=$8, fetched_at=$9`,
      [s.account_id, s.platform, s.day, s.followers, s.views, s.likes, s.comments, s.media_count, s.fetched_at],
    );
  }
  async listAccountStats(accountId?: string, limit = 60, platform?: string): Promise<AccountStat[]> {
    const params: unknown[] = [];
    const where: string[] = [];
    if (accountId) { params.push(accountId); where.push(`account_id=$${params.length}`); }
    if (platform) { params.push(platform); where.push(`platform=$${params.length}`); }
    const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
    params.push(limit);
    const r = await this.q(
      `SELECT account_id,platform,day::text AS day,followers,views,likes,comments,media_count,fetched_at FROM account_stats ${whereSql} ORDER BY day DESC LIMIT $${params.length}`,
      params,
    );
    return r.map((x) => ({
      ...(x as unknown as AccountStat),
      followers: x.followers == null ? null : Number(x.followers), views: x.views == null ? null : Number(x.views),
      likes: x.likes == null ? null : Number(x.likes), comments: x.comments == null ? null : Number(x.comments),
      media_count: x.media_count == null ? null : Number(x.media_count), fetched_at: iso(x.fetched_at)!,
    }));
  }

  private mapComment(x: Record<string, unknown>): CommentRow {
    return {
      ...(x as unknown as CommentRow),
      published_at: iso(x.published_at)!, fetched_at: iso(x.fetched_at)!, replied_at: iso(x.replied_at),
      hidden_at: iso(x.hidden_at), moderated_at: iso(x.moderated_at),
    };
  }
  async upsertComments(rows: CommentRow[]): Promise<number> {
    let n = 0;
    for (const c of rows) {
      const r = await this.q(
        `INSERT INTO comments(id,platform,account_id,external_id,video_id,author,text,like_count,published_at,fetched_at,replied_at,reply_text,hidden_at,hide_reason,moderated_at)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
         ON CONFLICT(platform,external_id) DO UPDATE SET text=$7, like_count=$8, video_id=COALESCE(comments.video_id,$5), account_id=COALESCE(comments.account_id,$3)
         RETURNING id`,
        [c.id, c.platform, c.account_id, c.external_id, c.video_id, c.author, c.text, c.like_count, c.published_at, c.fetched_at, c.replied_at, c.reply_text, c.hidden_at, c.hide_reason, c.moderated_at],
      );
      n += r.length;
    }
    return n;
  }
  async getComment(id: string): Promise<CommentRow | null> {
    const r = await this.q("SELECT * FROM comments WHERE id=$1", [id]);
    return r[0] ? this.mapComment(r[0]) : null;
  }
  async findComment(platform: string, externalId: string): Promise<CommentRow | null> {
    const r = await this.q("SELECT * FROM comments WHERE platform=$1 AND external_id=$2", [platform, externalId]);
    return r[0] ? this.mapComment(r[0]) : null;
  }
  async updateComment(id: string, patch: Partial<CommentRow>): Promise<void> {
    await this.runUpdate("comments", id, patch, COMMENT_COLS);
  }
  async listComments(opts: { platform?: string; accountId?: string; videoId?: string; limit?: number; since?: string } = {}): Promise<CommentRow[]> {
    const where: string[] = ["1=1"];
    const params: unknown[] = [];
    if (opts.platform) { params.push(opts.platform); where.push(`platform=$${params.length}`); }
    if (opts.accountId) { params.push(opts.accountId); where.push(`account_id=$${params.length}`); }
    if (opts.videoId) { params.push(opts.videoId); where.push(`video_id=$${params.length}`); }
    if (opts.since) { params.push(opts.since); where.push(`published_at >= $${params.length}`); }
    params.push(opts.limit ?? 300);
    const r = await this.q(`SELECT * FROM comments WHERE ${where.join(" AND ")} ORDER BY published_at DESC LIMIT $${params.length}`, params);
    return r.map((x) => this.mapComment(x));
  }

  async addReport(r: Report): Promise<void> {
    await this.q("INSERT INTO reports(id,kind,title,body,subject,data_summary,created_at) VALUES($1,$2,$3,$4,$5,$6,$7)", [r.id, r.kind, r.title, r.body, r.subject, r.data_summary, r.created_at]);
  }
  async listReports(kind?: string, limit = 20): Promise<Report[]> {
    const r = kind
      ? await this.q("SELECT * FROM reports WHERE kind=$1 ORDER BY created_at DESC LIMIT $2", [kind, limit])
      : await this.q("SELECT * FROM reports ORDER BY created_at DESC LIMIT $1", [limit]);
    return r.map((x) => ({ ...(x as unknown as Report), created_at: iso(x.created_at)! }));
  }

  private mapFlow(x: Record<string, unknown>): DmFlow {
    return { ...(x as unknown as DmFlow), created_at: iso(x.created_at)!, updated_at: iso(x.updated_at)!, keywords: (x.keywords as string[]) || [] };
  }
  async listFlows(): Promise<DmFlow[]> {
    const r = await this.q("SELECT * FROM dm_flows ORDER BY created_at ASC");
    return r.map((x) => this.mapFlow(x));
  }
  async getFlow(id: string): Promise<DmFlow | null> {
    const r = await this.q("SELECT * FROM dm_flows WHERE id=$1", [id]);
    return r[0] ? this.mapFlow(r[0]) : null;
  }
  async addFlow(f: DmFlow): Promise<void> {
    await this.q(
      `INSERT INTO dm_flows(id,account_id,name,enabled,trigger_type,media_id,keywords,match_any,whole_word,prompt_text,visit_button_label,confirm_button_label,gate,link_text,code_word,follow_up,follow_up_text,follow_up_delay_minutes,auto_reply,auto_reply_text,created_at,updated_at)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22)`,
      [f.id, f.account_id, f.name, f.enabled, f.trigger_type, f.media_id, JSON.stringify(f.keywords || []), f.match_any, f.whole_word, f.prompt_text,
        f.visit_button_label, f.confirm_button_label, f.gate, f.link_text, f.code_word, f.follow_up, f.follow_up_text, f.follow_up_delay_minutes,
        f.auto_reply, f.auto_reply_text, f.created_at, f.updated_at],
    );
  }
  async updateFlow(id: string, patch: Partial<DmFlow>): Promise<void> {
    await this.runUpdate("dm_flows", id, patch, FLOW_COLS, ["keywords"]);
  }
  async deleteFlow(id: string): Promise<void> {
    await this.q("DELETE FROM dm_flows WHERE id=$1", [id]);
  }

  private mapEntry(x: Record<string, unknown>): DmEntry {
    return {
      ...(x as unknown as DmEntry),
      prompt_sent_at: iso(x.prompt_sent_at), last_user_action_at: iso(x.last_user_action_at), link_sent_at: iso(x.link_sent_at),
      link_clicked_at: iso(x.link_clicked_at), follow_up_sent_at: iso(x.follow_up_sent_at), next_check_at: iso(x.next_check_at),
      created_at: iso(x.created_at)!, updated_at: iso(x.updated_at)!,
    };
  }
  async listEntries(opts: { flowId?: string; stage?: string; limit?: number } = {}): Promise<DmEntry[]> {
    const where: string[] = ["1=1"];
    const params: unknown[] = [];
    if (opts.flowId) { params.push(opts.flowId); where.push(`flow_id=$${params.length}`); }
    if (opts.stage) { params.push(opts.stage); where.push(`stage=$${params.length}`); }
    params.push(opts.limit ?? 200);
    const r = await this.q(`SELECT * FROM dm_entries WHERE ${where.join(" AND ")} ORDER BY created_at DESC LIMIT $${params.length}`, params);
    return r.map((x) => this.mapEntry(x));
  }
  async getEntry(id: string): Promise<DmEntry | null> {
    const r = await this.q("SELECT * FROM dm_entries WHERE id=$1", [id]);
    return r[0] ? this.mapEntry(r[0]) : null;
  }
  async findEntry(flowId: string, igsid: string, mediaId: string | null): Promise<DmEntry | null> {
    const r = await this.q("SELECT * FROM dm_entries WHERE flow_id=$1 AND igsid=$2 AND COALESCE(media_id,'')=$3 LIMIT 1", [flowId, igsid, mediaId || ""]);
    return r[0] ? this.mapEntry(r[0]) : null;
  }
  async addEntry(e: DmEntry): Promise<void> {
    await this.q(
      `INSERT INTO dm_entries(id,flow_id,igsid,username,media_id,comment_id,stage,follow_confirmed,follow_checks,prompt_sent_at,last_user_action_at,link_sent_at,link_clicked_at,follow_up_sent_at,next_check_at,attempts,last_error,auto_reply_status,auto_reply_error,created_at,updated_at)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21)`,
      [e.id, e.flow_id, e.igsid, e.username, e.media_id, e.comment_id, e.stage, e.follow_confirmed, e.follow_checks, e.prompt_sent_at, e.last_user_action_at,
        e.link_sent_at, e.link_clicked_at, e.follow_up_sent_at, e.next_check_at, e.attempts, e.last_error, e.auto_reply_status, e.auto_reply_error, e.created_at, e.updated_at],
    );
  }
  async updateEntry(id: string, patch: Partial<DmEntry>): Promise<void> {
    await this.runUpdate("dm_entries", id, patch, ENTRY_COLS);
  }
  async claimDueEntries(nowIso: string, limit: number): Promise<DmEntry[]> {
    const r = await this.q(
      `UPDATE dm_entries SET next_check_at = $3, updated_at=now()
       WHERE id IN (
         SELECT id FROM dm_entries WHERE next_check_at IS NOT NULL AND next_check_at <= $1
           AND stage IN ('entered','prompt_sent','awaiting_follow','awaiting_code','follow_confirmed','link_sent')
         ORDER BY next_check_at ASC LIMIT $2 FOR UPDATE SKIP LOCKED
       ) RETURNING *`,
      [nowIso, limit, new Date(Date.now() + 10 * 60 * 1000).toISOString()],
    );
    return r.map((x) => this.mapEntry(x));
  }
  async addMessage(m: DmMessage): Promise<void> {
    await this.q("INSERT INTO dm_messages(id,flow_id,entry_id,kind,text,platform_message_id,status,error,created_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)",
      [m.id, m.flow_id, m.entry_id, m.kind, m.text, m.platform_message_id, m.status, m.error, m.created_at]);
  }
  async listMessages(opts: { flowId?: string; entryId?: string; limit?: number } = {}): Promise<DmMessage[]> {
    const where: string[] = ["1=1"];
    const params: unknown[] = [];
    if (opts.flowId) { params.push(opts.flowId); where.push(`flow_id=$${params.length}`); }
    if (opts.entryId) { params.push(opts.entryId); where.push(`entry_id=$${params.length}`); }
    params.push(opts.limit ?? 200);
    const r = await this.q(`SELECT * FROM dm_messages WHERE ${where.join(" AND ")} ORDER BY created_at DESC LIMIT $${params.length}`, params);
    return r.map((x) => ({ ...(x as unknown as DmMessage), created_at: iso(x.created_at)! }));
  }
  async addDmEvent(e: DmEvent): Promise<void> {
    await this.q("INSERT INTO dm_events(id,type,summary,created_at) VALUES($1,$2,$3,$4)", [e.id, e.type, e.summary, e.created_at]);
  }
  async listDmEvents(limit: number): Promise<DmEvent[]> {
    const r = await this.q("SELECT * FROM dm_events ORDER BY created_at DESC LIMIT $1", [limit]);
    return r.map((x) => ({ ...(x as unknown as DmEvent), created_at: iso(x.created_at)! }));
  }
  async countRows(): Promise<{ videos: number; runs: number; dmEntries: number; comments: number; posts: number }> {
    const r = await this.q(
      `SELECT (SELECT count(*) FROM videos) AS videos, (SELECT count(*) FROM automation_runs) AS runs,
              (SELECT count(*) FROM dm_entries) AS dm_entries, (SELECT count(*) FROM comments) AS comments, (SELECT count(*) FROM posts) AS posts`,
    );
    const row = r[0] as Record<string, string>;
    return { videos: Number(row.videos), runs: Number(row.runs), dmEntries: Number(row.dm_entries), comments: Number(row.comments), posts: Number(row.posts) };
  }
}
