import type { ExportManuscript } from "./export-options";

export interface ExportEntry {
  anchorId: string;
  level: "volume" | "chapter" | "scene";
  levelNumber: string;
  displayTitle: string;
  volumeTitle: string;
  chapterTitle: string;
  sceneTitle: string;
  sceneIndex: number;
  relativePath?: string;
  text: string;
}

export interface ExportWordCount {
  total: number;
  volumes: Array<{ title: string; count: number; chapters: Array<{ title: string; count: number }> }>;
  characters: Array<{ name: string; mentions: number }>;
}

const CJK_IDEOGRAPH_PATTERN = /[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF]/u;

export function countManuscriptWords(text: string): number {
  const stripped = text.replace(/[\p{P}\p{S}\s]/gu, "");
  let count = 0;
  let latinRunActive = false;
  for (const character of stripped) {
    if (CJK_IDEOGRAPH_PATTERN.test(character)) {
      if (latinRunActive) {
        count += 1;
        latinRunActive = false;
      }
      count += 1;
    } else {
      latinRunActive = true;
    }
  }
  return count + (latinRunActive ? 1 : 0);
}

export function renderChapterTitleTemplate(
  template: string,
  parts: { act: string; sequence: string; scene: string; index: string; title: string },
): string {
  return template
    .replaceAll("{act}", parts.act)
    .replaceAll("{sequence}", parts.sequence)
    .replaceAll("{scene}", parts.scene)
    .replaceAll("{index}", parts.index)
    .replaceAll("{title}", parts.title)
    .trim();
}

export function makeExportAnchorId(level: string, index: number): string {
  return `xiopus-${level}-${index}`;
}

export function flattenExportEntries(manuscript: ExportManuscript, chapterTitleTemplate: string): ExportEntry[] {
  const entries: ExportEntry[] = [];
  let sceneIndex = 0;

  manuscript.volumes.forEach((volume, volumeIndex) => {
    entries.push({
      anchorId: makeExportAnchorId("volume", volumeIndex + 1),
      level: "volume",
      levelNumber: String(volumeIndex + 1),
      displayTitle: volume.title,
      volumeTitle: volume.title,
      chapterTitle: "",
      sceneTitle: "",
      sceneIndex: 0,
      text: "",
    });

    volume.chapters.forEach((chapter, chapterIndex) => {
      entries.push({
        anchorId: makeExportAnchorId("chapter", sceneIndex + chapterIndex + 1),
        level: "chapter",
        levelNumber: String(chapterIndex + 1),
        displayTitle: chapter.title,
        volumeTitle: volume.title,
        chapterTitle: chapter.title,
        sceneTitle: "",
        sceneIndex: 0,
        text: "",
      });

      chapter.scenes.forEach((scene) => {
        sceneIndex += 1;
        const displayTitle = renderChapterTitleTemplate(chapterTitleTemplate, {
          act: volume.title,
          sequence: chapter.title,
          scene: scene.title,
          index: String(sceneIndex),
          title: scene.title,
        });
        entries.push({
          anchorId: makeExportAnchorId("scene", sceneIndex),
          level: "scene",
          levelNumber: String(sceneIndex),
          displayTitle: displayTitle.length > 0 ? displayTitle : scene.title,
          volumeTitle: volume.title,
          chapterTitle: chapter.title,
          sceneTitle: scene.title,
          sceneIndex,
          relativePath: scene.relativePath,
          text: scene.text,
        });
      });
    });
  });

  return entries;
}

export function computeExportWordCount(manuscript: ExportManuscript): ExportWordCount {
  let total = 0;
  const characterMentions = new Map<string, number>();
  const volumes = manuscript.volumes.map((volume) => {
    let volumeCount = 0;
    const chapters = volume.chapters.map((chapter) => {
      let chapterCount = 0;
      for (const scene of chapter.scenes) {
        const sceneCount = countManuscriptWords(scene.text);
        chapterCount += sceneCount;
        for (const characterName of scene.characters ?? []) {
          const mentionCount = scene.text.split(characterName).length - 1;
          characterMentions.set(characterName, (characterMentions.get(characterName) ?? 0) + mentionCount);
        }
      }
      volumeCount += chapterCount;
      return { title: volume.title, count: chapterCount };
    });
    total += volumeCount;
    return { title: volume.title, count: volumeCount, chapters };
  });

  const characters = [...characterMentions.entries()]
    .map(([name, mentions]) => ({ name, mentions }));

  return { total, volumes, characters };
}

export function buildTableOfContentsLines(entries: ExportEntry[], markdown: boolean): string[] {
  const tocEntries = entries.filter(
    (entry) => entry.level === "volume" || entry.level === "chapter" || entry.level === "scene",
  );
  const lines: string[] = [];
  for (const entry of tocEntries) {
    const indent = entry.level === "volume" ? "" : entry.level === "chapter" ? "  " : "    ";
    lines.push(markdown ? `${indent}- ${entry.displayTitle}` : `${indent}${entry.displayTitle}`);
  }
  return lines;
}

export function buildAppendixLines(wordCount: ExportWordCount): string[] {
  const lines: string[] = [`全书字数：${wordCount.total}`];
  for (const volume of wordCount.volumes) {
    lines.push(`卷「${volume.title}」：${volume.count} 字`);
    for (const chapter of volume.chapters) {
      lines.push(`　章「${chapter.title}」：${chapter.count} 字`);
    }
  }
  if (wordCount.characters.length > 0) {
    lines.push("人物提及次数：" + wordCount.characters.map((item) => `${item.name} ${item.mentions}`).join("、"));
  }
  return lines;
}
