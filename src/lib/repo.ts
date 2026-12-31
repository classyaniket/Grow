import type {
  Account, AccountStat, CommentRow, DmEntry, DmEvent, DmFlow, DmMessage, Heartbeat, Post, PostAttempt, Report,
  Run, UploadSession, Video, VideoStat,
} from "./types";

export interface Repo {
  init(): Promise<void>;
  getKV<T = unknown>(key: string): Promise<T | null>;
  setKV(key: string, value: unknown): Promise<void>;
  delKV(key: string): Promise<void>;

  listAccounts(): Promise<Account[]>;
  getAccount(id: string): Promise<Account | null>;
  findAccountByPlatform(provider: string, platformId: string): Promise<Account | null>;
  addAccount(a: Account): Promise<void>;
  updateAccount(id: string, patch: Partial<Account>): Promise<void>;

  listVideos(): Promise<Video[]>;
  getVideo(id: string): Promise<Video | null>;
  addVideo(v: Video): Promise<void>;
  updateVideo(id: string, patch: Partial<Video>): Promise<void>;
  removeVideo(id: string): Promise<void>;

  listPosts(limit?: number): Promise<Post[]>;
  getPost(id: string): Promise<Post | null>;
  addPost(p: Post): Promise<void>;
  updatePost(id: string, patch: Partial<Post>): Promise<void>;
  addPostAttempt(a: PostAttempt): Promise<void>;
  finishPostAttempt(id: string, patch: Partial<PostAttempt>): Promise<void>;
  listPostAttempts(postId: string, limit?: number): Promise<PostAttempt[]>;
  claimDuePosts(nowIso: string, limit: number): Promise<Post[]>;
  releaseStuckPosts(cutoffIso: string): Promise<number>;

  getSession(postId: string): Promise<UploadSession | null>;
  saveSession(s: UploadSession): Promise<void>;
  deleteSession(postId: string): Promise<void>;

  addRun(run: Run): Promise<void>;
  updateRun(id: string, patch: Partial<Run>): Promise<void>;
  listRuns(limit: number, kindPrefix?: string): Promise<Run[]>;
  lastRun(filter: { kindPrefix?: string; status?: string; since?: string }): Promise<Run | null>;
  heartbeat(source: string, detail: string | null): Promise<void>;
  listHeartbeats(): Promise<Heartbeat[]>;

  upsertVideoStat(s: VideoStat): Promise<void>;
  listVideoStats(opts?: { videoId?: string; platform?: string; accountId?: string; limit?: number }): Promise<VideoStat[]>;
  upsertAccountStat(s: AccountStat): Promise<void>;
  listAccountStats(accountId?: string, limit?: number, platform?: string): Promise<AccountStat[]>;

  upsertComments(rows: CommentRow[]): Promise<number>;
  getComment(id: string): Promise<CommentRow | null>;
  findComment(platform: string, externalId: string): Promise<CommentRow | null>;
  updateComment(id: string, patch: Partial<CommentRow>): Promise<void>;
  listComments(opts?: { platform?: string; accountId?: string; videoId?: string; limit?: number; since?: string }): Promise<CommentRow[]>;

  addReport(r: Report): Promise<void>;
  listReports(kind?: string, limit?: number): Promise<Report[]>;

  listFlows(): Promise<DmFlow[]>;
  getFlow(id: string): Promise<DmFlow | null>;
  addFlow(f: DmFlow): Promise<void>;
  updateFlow(id: string, patch: Partial<DmFlow>): Promise<void>;
  deleteFlow(id: string): Promise<void>;

  listEntries(opts?: { flowId?: string; stage?: string; limit?: number }): Promise<DmEntry[]>;
  getEntry(id: string): Promise<DmEntry | null>;
  findEntry(flowId: string, igsid: string, mediaId: string | null): Promise<DmEntry | null>;
  addEntry(e: DmEntry): Promise<void>;
  updateEntry(id: string, patch: Partial<DmEntry>): Promise<void>;
  claimDueEntries(nowIso: string, limit: number): Promise<DmEntry[]>;
  addMessage(m: DmMessage): Promise<void>;
  listMessages(opts?: { flowId?: string; entryId?: string; limit?: number }): Promise<DmMessage[]>;
  addDmEvent(e: DmEvent): Promise<void>;
  listDmEvents(limit: number): Promise<DmEvent[]>;

  countRows(): Promise<{ videos: number; runs: number; dmEntries: number; comments: number; posts: number }>;
}

import { isMock } from "./crypto";

let cached: Repo | null = null;

export async function getRepo(): Promise<Repo> {
  if (cached) return cached;
  if (isMock()) {
    const { MockRepo } = await import("./mock");
    cached = new MockRepo();
  } else {
    const { PgRepo } = await import("./pg");
    cached = new PgRepo();
  }
  await cached.init();
  return cached;
}
