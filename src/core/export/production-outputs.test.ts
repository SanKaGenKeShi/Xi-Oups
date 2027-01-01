import { describe, expect, it } from "vitest";
import { assertValidFormatPreset } from "../manuscript/format-preset";
import filmScreenplayPreset from "../../../presets/formats/film-screenplay.json";
import { buildCallSheet, buildDialogueStats, buildSceneList, formatNodeStatusLabel } from "./production-outputs";
import { CHINESE_SCENE_RELATIVE_PATH, TWO_CHAR_PERSON_NAMES } from "../../../tests/fixtures/chinese-manuscript";

const preset = assertValidFormatPreset(filmScreenplayPreset);

const manuscript = {
  volumes: [
    {
      volumeId: "019a0000-0000-7000-8000-000000000001",
      title: "第一卷·夜雨",
      chapters: [
        {
          chapterId: "019a0000-0000-7000-8000-000000000002",
          title: "第三章",
          scenes: [
            {
              sceneId: "019a0000-0000-7000-8000-000000000003",
              title: "夜谈",
              relativePath: CHINESE_SCENE_RELATIVE_PATH,
              text: [
                "INT. 茶寮 - 夜",
                "",
                "@沈砚",
                "今夜雨大，林清别走。",
                "",
                "@林清",
                "茶放这边。",
              ].join("\n"),
              characters: [...TWO_CHAR_PERSON_NAMES],
            },
          ],
        },
      ],
    },
  ],
};

describe("F6.6 制片输出", () => {
  it("场景清单按叙事顺序列出场次、估算页数/时长、视点与状态", () => {
    const list = buildSceneList(manuscript, preset, {
      title: "长夜录",
      sceneMeta: {
        1: { sceneId: "1", viewpoint: "沈砚", status: "finalized", shootDay: "2027-01-03" },
      },
    });
    expect(list.rows).toHaveLength(1);
    expect(list.rows[0].heading).toContain("INT. 茶寮");
    expect(list.rows[0].viewpoint).toBe("沈砚");
    expect(list.rows[0].status).toBe("finalized");
    expect(list.rows[0].estimatedSeconds).toBeGreaterThan(0);
    expect(list.rows[0].estimatedPages).toBeCloseTo(list.rows[0].estimatedSeconds / 60);
    expect(formatNodeStatusLabel("finalized")).toBe("定稿");
  });

  it("台词统计按 2 字中文人名归集台词行数与字数", () => {
    const dialogueScript = {
      ...manuscript,
      volumes: manuscript.volumes.map((volume) => ({
        ...volume,
        chapters: volume.chapters.map((chapter) => ({
          ...chapter,
          scenes: chapter.scenes.map((scene) => ({
            ...scene,
            text: [
              "INT. 茶寮 - 夜",
              "",
              "沈砚",
              "今夜雨大，林清别走。",
              "",
              "林清",
              "茶放这边。",
            ].join("\n"),
          })),
        })),
      })),
    };
    const stats = buildDialogueStats(dialogueScript, preset);
    expect(stats.rows.map((row) => row.characterName)).toEqual(["林清", "沈砚"]);
    expect(stats.totalDialogueLines).toBe(2);
    expect(stats.totalDialogueCharacters).toBeGreaterThan(0);
  });

  it("拍摄通告单按天分组并输出纯文本与可打印 HTML，不伪造 PDF", () => {
    const callSheet = buildCallSheet(manuscript, preset, {
      title: "长夜录",
      author: "沈砚",
      sceneMeta: {
        1: { sceneId: "1", viewpoint: "沈砚", status: "draft", shootDay: "2027-01-03" },
      },
    });
    expect(callSheet.groups).toHaveLength(1);
    expect(callSheet.groups[0].shootDay).toBe("2027-01-03");
    expect(callSheet.plainText).toContain("拍摄通告单：长夜录");
    expect(callSheet.plainText).toContain("拍摄日：2027-01-03");
    expect(callSheet.plainText).toContain("视点：沈砚");
    expect(callSheet.printableHtml).toContain('<html lang="zh-CN">');
    expect(callSheet.printableHtml).not.toContain("window.print");
    expect(callSheet.printableHtml).not.toContain("<script");
  });
});
