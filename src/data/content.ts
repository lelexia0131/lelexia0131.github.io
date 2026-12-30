import type { Project } from "./projects";

export const profile = {
  home: "一名正在努力学习的学生。\n喜欢钻研数学与计算机难题，\n也喜欢开发独立游戏。",
  about: "一个热衷于钻研数学与计算机难题的人，\n一个喜欢开发独立游戏的创作者，\n一个正在努力学习的学生。",
};

export interface SiteContent {
  profile: typeof profile;
  projects: Project[];
}

export function hasFields(value: unknown, keys: string[]): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value)
    && Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
}

export function plainText(value: unknown, limit: number, lines = 1): value is string {
  return typeof value === "string" && value.length <= limit && value.split("\n").length <= lines
    && value.trim().length > 0 && !/[<>\u0000-\u0009\u000b-\u001f]|\/\/|www\.|(?:javascript|data|mailto):/i.test(value);
}

export function validProfile(value: unknown): value is SiteContent["profile"] {
  return hasFields(value, ["home", "about"]) && plainText(value.home, 96, 4) && plainText(value.about, 450, 12);
}
