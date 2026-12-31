import { describe, it, expect } from "vitest";
import {
  buildSnippetUpdate,
  buildSnippetUpdateFromPatch,
  buildThumbnailBody,
  type VideoSnippet,
} from "@/lib/youtube";

/**
 * Tests for the YouTube Data API v3 snippet semantics.
 *
 * The key requirement: updating title only / description only / both must
 * PRESERVE every other snippet field (tags, categoryId, defaultLanguage,
 * defaultAudioLanguage, description, title) exactly as YouTube returns them.
 * Only the fields being changed are modified.
 */

const FULL_SNIPPET: VideoSnippet = {
  title: "Original title",
  description: "Original description",
  tags: ["a", "b", "c"],
  categoryId: "22",
  defaultLanguage: "en",
  defaultAudioLanguage: "en",
};

describe("buildSnippetUpdate (title-only preserves everything else)", () => {
  it("changes only the title and keeps description, tags, category, languages", () => {
    const out = buildSnippetUpdate(FULL_SNIPPET, { title: "New title" });
    expect(out.title).toBe("New title");
    expect(out.description).toBe("Original description");
    expect(out.tags).toEqual(["a", "b", "c"]);
    expect(out.categoryId).toBe("22");
    expect(out.defaultLanguage).toBe("en");
    expect(out.defaultAudioLanguage).toBe("en");
  });

  it("changes only the description and keeps title, tags, category, languages", () => {
    const out = buildSnippetUpdate(FULL_SNIPPET, { description: "New description" });
    expect(out.description).toBe("New description");
    expect(out.title).toBe("Original title");
    expect(out.tags).toEqual(["a", "b", "c"]);
    expect(out.categoryId).toBe("22");
    expect(out.defaultLanguage).toBe("en");
    expect(out.defaultAudioLanguage).toBe("en");
  });

  it("changes title and description and keeps tags, category, languages", () => {
    const out = buildSnippetUpdate(FULL_SNIPPET, { title: "T2", description: "D2" });
    expect(out.title).toBe("T2");
    expect(out.description).toBe("D2");
    expect(out.tags).toEqual(["a", "b", "c"]);
    expect(out.categoryId).toBe("22");
    expect(out.defaultLanguage).toBe("en");
    expect(out.defaultAudioLanguage).toBe("en");
  });

  it("changes tags when tags are provided", () => {
    const out = buildSnippetUpdate(FULL_SNIPPET, { tags: ["x", "y"] });
    expect(out.tags).toEqual(["x", "y"]);
    expect(out.title).toBe("Original title");
  });
});

describe("buildSnippetUpdate with partial existing snippet", () => {
  it("preserves only the fields that exist on the original", () => {
    const partial: VideoSnippet = { title: "Only title", description: "" };
    const out = buildSnippetUpdate(partial, { title: "Changed" });
    expect(out.title).toBe("Changed");
    expect(out.description).toBe("");
    // No tags/category/languages existed, so they stay absent (not undefined-as-null).
    expect(out.tags).toBeUndefined();
    expect(out.categoryId).toBeUndefined();
  });
});

describe("buildSnippetUpdateFromPatch (description-only vs title-only detection)", () => {
  it("detects title-only and description-only from a patch", () => {
    expect(buildSnippetUpdateFromPatch(FULL_SNIPPET, { title: "T" }).title).toBe("T");
    expect(buildSnippetUpdateFromPatch(FULL_SNIPPET, { description: "D" }).description).toBe("D");
  });
});

describe("buildThumbnailBody", () => {
  it("wraps a thumbnail data URL in the YouTube videos.thumbnail.set body", () => {
    const body = buildThumbnailBody("data:image/jpeg;base64,AAAA");
    expect(body).toEqual({ thumbnail: { jpg: { data: "data:image/jpeg;base64,AAAA" } } });
  });

  it("accepts raw base64 (no data prefix) and wraps it", () => {
    const body = buildThumbnailBody("iVBORw0KGgo=");
    expect(body).toEqual({ thumbnail: { jpg: { data: "iVBORw0KGgo=" } } });
  });
});
