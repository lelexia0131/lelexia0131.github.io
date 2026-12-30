import { api } from "../api";

export const categories = ["历年试卷", "模拟试卷", "作业", "复习资料", "其它"] as const;
export const homeworkTypes = ["作业题", "实验", "Project", "其它"] as const;

export interface Material {
  id: string;
  name: string;
  type: typeof categories[number];
  subtype: typeof homeworkTypes[number] | null;
  bytes: number;
  pages: number;
  views: number;
  downloads: number;
  likes: number;
  viewOnly: boolean;
  labels?: string[];
  hasPdf?: boolean;
  hasPreviews?: boolean;
  hidden?: boolean;
}

export type UpdateCount = (id: string, change: { views: number } | { downloads: number } | { likes: number }) => void;

export interface Course {
  slug: string;
  name: string;
  files: Material[];
}

export function fileUrl(file: Material, download = false) {
  return `${api}/files/${encodeURIComponent(file.id)}${download ? "?download=1" : ""}`;
}
