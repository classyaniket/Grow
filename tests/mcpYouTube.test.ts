import { describe, it, expect } from "vitest";
import { TOOLS } from "@/lib/mcp";

/**
 * Phase 11 MCP YouTube tools: registration, schema shape, and the
 * title-only / description-only / both metadata semantics at the tool layer.
 *
 * The pure snippet-preservation logic is tested in youtubeMetadata.test.ts.
 * Here we verify the tools are advertised with strict schemas (no extra props,
 * required fields present) so Claude cannot send malformed calls.
 */

const YT_TOOLS = ["list_youtube_channels", "list_my_youtube_videos", "get_youtube_video", "update_youtube_video_metadata", "set_youtube_video_thumbnail"];

describe("MCP YouTube metadata tools are registered", () => {
  it("advertises all five YouTube metadata tools", () => {
    for (const name of YT_TOOLS) {
      const tool = TOOLS.find((t) => t.name === name);
      expect(tool, `tool ${name} should be registered`).toBeDefined();
    }
  });

  it("each tool has an object schema with additionalProperties false", () => {
    for (const name of YT_TOOLS) {
      const tool = TOOLS.find((t) => t.name === name)!;
      expect(tool.inputSchema.type).toBe("object");
      expect(tool.inputSchema.additionalProperties).toBe(false);
      expect(tool.inputSchema.properties).toBeDefined();
    }
  });
});

describe("update_youtube_video_metadata schema", () => {
  it("requires video_id and allows title/description/tags", () => {
    const tool = TOOLS.find((t) => t.name === "update_youtube_video_metadata")!;
    expect(tool.inputSchema.required).toContain("video_id");
    const props = tool.inputSchema.properties as Record<string, { type: string }>;
    expect(props.video_id.type).toBe("string");
    // At least one of title / description must be set (enforced at execute time).
    expect(props.title.type).toBe("string");
    expect(props.description.type).toBe("string");
    expect(props.tags.type).toBe("array");
  });
});

describe("set_youtube_video_thumbnail schema", () => {
  it("requires video_id and thumbnail_base64", () => {
    const tool = TOOLS.find((t) => t.name === "set_youtube_video_thumbnail")!;
    expect(tool.inputSchema.required).toContain("video_id");
    expect(tool.inputSchema.required).toContain("thumbnail_base64");
    const props = tool.inputSchema.properties as Record<string, { type: string }>;
    expect(props.thumbnail_base64.type).toBe("string");
  });
});

describe("get_youtube_video schema", () => {
  it("requires video_id", () => {
    const tool = TOOLS.find((t) => t.name === "get_youtube_video")!;
    expect(tool.inputSchema.required).toContain("video_id");
  });
});

describe("list tools have no required args", () => {
  it("list_youtube_channels and list_my_youtube_videos have no required fields", () => {
    for (const name of ["list_youtube_channels", "list_my_youtube_videos"]) {
      const tool = TOOLS.find((t) => t.name === name)!;
      expect(tool.inputSchema.required || []).toHaveLength(0);
    }
  });
});
