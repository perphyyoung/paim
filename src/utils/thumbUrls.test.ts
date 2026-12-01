import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resolveThumbUrls } from "./thumbUrls";

const mocks = vi.hoisted(() => ({
  getDataDir: vi.fn(),
  getImageThumbs: vi.fn(),
  getPromptThumbs: vi.fn(),
}));

vi.mock("@/bindings", () => ({ commands: mocks }));

/// convertFileSrc 在 node 环境下没有 __TAURI_INTERNALS__，用等价替身（真实实现即读该成员）
function stubAssetProtocol() {
  vi.stubGlobal("window", {
    __TAURI_INTERNALS__: {
      convertFileSrc: (path: string, protocol = "asset") =>
        `${protocol}://localhost/${encodeURIComponent(path)}`,
    },
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  stubAssetProtocol();
  mocks.getDataDir.mockResolvedValue("D:/paim-data");
});

afterEach(() => vi.unstubAllGlobals());

describe("resolveThumbUrls", () => {
  it("图像：相对路径拼成 asset URL，不碰提示词侧", async () => {
    mocks.getImageThumbs.mockResolvedValue({ i1: "thumbnails/202610/a.jpg" });

    const map = await resolveThumbUrls("image", ["i1"]);

    expect(mocks.getImageThumbs).toHaveBeenCalledWith(["i1"]);
    expect(mocks.getPromptThumbs).not.toHaveBeenCalled();
    expect(map.i1).toBe("asset://localhost/D%3A%2Fpaim-data%2Fthumbnails%2F202610%2Fa.jpg");
  });

  it("提示词：走 prompt 侧命令，不碰图像侧", async () => {
    mocks.getPromptThumbs.mockResolvedValue({ p1: "thumbnails/202610/p.jpg" });

    const map = await resolveThumbUrls("prompt", ["p1"]);

    expect(mocks.getPromptThumbs).toHaveBeenCalledWith(["p1"]);
    expect(mocks.getImageThumbs).not.toHaveBeenCalled();
    expect(map.p1).toBe("asset://localhost/D%3A%2Fpaim-data%2Fthumbnails%2F202610%2Fp.jpg");
  });

  it("图像缺相对路径时返回空映射，调用方按无图处理", async () => {
    mocks.getImageThumbs.mockResolvedValue({});
    expect(await resolveThumbUrls("image", ["i2"])).toEqual({});
  });

  it("提示词缺相对路径时返回空映射，调用方按无图处理", async () => {
    mocks.getPromptThumbs.mockResolvedValue({});
    expect(await resolveThumbUrls("prompt", ["p2"])).toEqual({});
  });

  it("空 id 列表不发 IPC", async () => {
    const map = await resolveThumbUrls("image", []);

    expect(map).toEqual({});
    expect(mocks.getDataDir).not.toHaveBeenCalled();
  });
});
