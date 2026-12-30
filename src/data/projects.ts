import { hasFields, plainText } from "./content";

interface Release {
  version: string;
  date: string;
  changes: string[];
  url: string;
  packages: { platform: string; file: string }[];
}

export type Project = {
  slug: string;
  name: string;
  englishName: string;
  genre: string;
  description: string;
  icon: string;
  screenshots: { src: string; caption: string; width: number; height: number }[];
  features: { title: string; description: string }[];
} & (
  | { kind: "download"; release: Release }
  | { kind: "showcase"; status: string; release?: never }
  | { kind: "website"; url: string; release?: never }
);

export function releaseFiles(version: string) {
  return {
    url: "https://github.com/lelexia0131/FiveRealms/releases/tag/v" + version,
    packages: [{ platform: "Windows", file: "FiveRealms-Setup-" + version + ".exe" }],
  };
}

export const projects: Project[] = [
  {
    kind: "download",
    slug: "fiverealms",
    name: "五域纷争",
    englishName: "FiveRealms",
    genre: "阵营卡牌策略游戏",
    description: "五名角色，两方阵营。你可以打出手里的最后一张牌追击对手，也可以留下它，等队友遇险时出手相救。",
    icon: "/games/fiverealms/icon.png",
    screenshots: [
      { src: "/games/fiverealms/gameplay.jpg", caption: "单人对局中的阵营与手牌", width: 1707, height: 960 },
    ],
    features: [
      { title: "两人对三人", description: "晨星与暮影的阵营公开。五人围坐一圈，座次和距离决定了你能对谁出牌。" },
      { title: "随时反制", description: "组合角色技能、战术牌和装备。即使还没轮到你，也有机会化解对手的攻势。" },
      { title: "单人或联机", description: "独自迎战四名电脑角色，或者在局域网里和朋友开一局，空缺的席位由电脑补齐。" },
    ],
    release: {
      version: "1.3.2",
      date: "2026-09-18",
      changes: [
        "单人对局可以积累经验，获得徽章，并在历史档案馆查看进度。",
        "联机支持队内和全体聊天、重选角色，以及在同一房间连续对局。",
        "修复 AI 长时间无响应的问题，优化概率计算和多人同步。",
      ],
      ...releaseFiles("1.3.2"),
    },
  },
  {
    kind: "showcase",
    slug: "wildgrid",
    name: "野格",
    englishName: "Wildgrid",
    genre: "卡通 3D 逻辑解谜游戏",
    description: "在一小片荒野上规划营地。对照行列线索，在山石和树林间给帐篷、长椅与篝火各找一个合适的位置。",
    status: "计划登陆 Steam",
    icon: "/games/wildgrid/icon.svg",
    screenshots: [
      { src: "/games/wildgrid/adventure.png", caption: "冒险模式的营地布局", width: 1280, height: 900 },
      { src: "/games/wildgrid/survival.png", caption: "荒野求生的随机地图", width: 1280, height: 900 },
    ],
    features: [
      { title: "从一顶帐篷开始", description: "从 6 × 6 的小营地走到 8 × 8 的地图，在 45 个冒险关卡中逐步熟悉设施的摆放规则。" },
      { title: "随机的荒野", description: "在荒野求生模式里选择难度。每张随机地图都有不同的地形，需要重新推敲布局。" },
      { title: "自己出一道谜题", description: "在沙盒里布置地形和设施，检查地图是否符合规则，再把地图代码分享给朋友。" },
    ],
  },
  {
    kind: "website",
    slug: "score-radar",
    name: "成绩雷达图分析系统",
    englishName: "Score Radar Dashboard",
    genre: "成绩分析与可视化",
    description: "把各科成绩画在一张雷达图上，看看哪几科表现突出。也可以选两个人叠图对比，或按学科查看整体分数分布。",
    url: "https://score-analysis-system.pages.dev/",
    icon: "/score-radar/icon.svg",
    screenshots: [
      { src: "/score-radar/radar.svg", caption: "双人雷达图对比示意", width: 1280, height: 720 },
    ],
    features: [
      { title: "录入与导入", description: "逐人填写各科分数，或按照模板整理好 CSV 文件，一次导入多人的成绩。" },
      { title: "双人对比", description: "选择两个人，把两组成绩叠在同一张雷达图上，沿各科对应的轴比较差距。" },
      { title: "整体分析", description: "按总分或单科查看排名与成绩分布，还可以导出排行榜和分析报告。" },
    ],
  },
];

function validRelease(value: unknown) {
  if (!hasFields(value, ["version", "date", "url", "packages", "changes"])) return false;
  const { version, date, changes, packages, url } = value;
  if (typeof version !== "string" || !/^\d{1,5}\.\d{1,5}\.\d{1,5}$/.test(version)) return false;
  const expected = releaseFiles(version);
  return typeof date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(date)
    && Number.isFinite(Date.parse(date)) && new Date(date).toISOString().startsWith(date)
    && url === expected.url && Array.isArray(packages) && packages.length === 1
    && hasFields(packages[0], ["platform", "file"]) && packages[0].platform === "Windows"
    && packages[0].file === expected.packages[0].file
    && Array.isArray(changes) && changes.length >= 1 && changes.length <= 12
    && changes.every(line => plainText(line, 240)) && new Set(changes).size === changes.length;
}

export function validProjects(value: unknown): value is Project[] {
  if (!Array.isArray(value) || value.length !== projects.length) return false;
  return projects.every((source, index) => {
    const item: unknown = value[index];
    if (!hasFields(item, Object.keys(source)) || item.slug !== source.slug || item.kind !== source.kind
      || item.icon !== source.icon || JSON.stringify(item.screenshots) !== JSON.stringify(source.screenshots)) return false;
    const { name, englishName, genre, description, features } = item;
    if (!plainText(name, 18) || !plainText(englishName, 32) || !plainText(genre, 32)
      || !plainText(description, 360, 4) || !Array.isArray(features) || features.length !== source.features.length
      || !features.every(f => hasFields(f, ["title", "description"]) && plainText(f.title, 36)
        && plainText(f.description, 180, 3))) return false;
    if (source.kind === "download") return validRelease(item.release);
    if (source.kind === "website") return item.url === source.url;
    return plainText(item.status, 32) && !/下载|安装包|仓库|愿望单|github|releases?|\.exe|\.apk/i.test(JSON.stringify(item));
  });
}
