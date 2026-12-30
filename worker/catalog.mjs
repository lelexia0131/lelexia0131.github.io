// Academic year starts in autumn. The term, not the file timestamp, sets the order.
function past(id, pages, year, term, exam, note = "") {
  const season = term === 1 ? "秋冬" : "春夏";
  return { id, pages, type: "历年试卷", order: year * 2 + term,
    prefix: `${year}–${year + 1} 学年${season}学期`, title: `${exam}试卷${note}` };
}

function mock(id, pages, exam, number, note = "") {
  return { id, pages, type: "模拟试卷", title: `${exam}试卷（模拟卷${number}）${note}` };
}

function review(id, pages, title) {
  return { id, pages, type: "复习资料", title };
}

function assignment(id, title, subtype = "作业题") {
  return { id, type: "作业", subtype, title };
}

function experiments(start, titles) {
  return titles.map((title, i) => assignment(
    `lab-${String(start + i).padStart(2, "0")}`, `实验 ${start + i}　${title}（源码）`, "实验",
  ));
}

// Follow the curriculum timeline. Electives use the term of the corresponding work.
export const catalog = [
  { slug: "ethics", name: "思想道德与法治", files: [
    assignment("reading", "《红星照耀中国》读书报告"),
  ] },
  {
    slug: "linear", name: "线性代数（甲）", files:
      [[2016, 1], [2016, 2], [2017, 1], [2018, 1], [2019, 1], [2019, 2], [2020, 1], [2021, 1]]
        .map(([year, term]) => past(`final-${year}-${term}`, 1, year, term, "期末")),
  },
  { slug: "song", name: "宋代政治与文化", files: [
    assignment("letter", "汴京春闱见闻禀父母书"),
  ] },
  { slug: "food", name: "粮食安全", files: [
    assignment("digital", "数字信息技术对粮食安全的影响：生产到存储的全链条变革"),
  ] },
  {
    slug: "foundations", name: "数据结构基础", files: [
      assignment("project-01", "Project 1　搜索算法性能测量", "Project"),
      assignment("project-02", "Project 2　用二叉搜索树求解 A+B", "Project"),
      assignment("project-03", "Project 3　Dijkstra 序列", "Project"),
      assignment("project", "Project 评分要求（中文版）", "Project"),
    ],
  },
  {
    slug: "digital", name: "数字逻辑设计", files: [
      ...experiments(4, [
        "EDA 实验平台与实验环境运用", "变量译码器设计与应用", "七段数码管显示译码器设计与应用",
        "多路选择器设计及应用", "加法器、加减法器和 ALU", "锁存器与触发器",
        "同步时序电路设计", "寄存器和寄存器传输设计", "移位寄存器设计与应用", "计数器、定时器设计与应用",
      ]),
      assignment("project-sobel", "基于 FPGA 的 Sobel 图像边缘检测与 VGA 显示（报告）", "Project"),
      assignment("project-sobel-code", "基于 FPGA 的 Sobel 图像边缘检测与 VGA 显示（源码）", "Project"),
    ],
  },
  {
    slug: "advanced", name: "高级数据结构与算法分析", files: [
      assignment("project-01", "Project 1　不同搜索树的比较", "Project"),
      assignment("project-02", "Project 2　基于堆的最短路径算法", "Project"),
      assignment("project-05", "Project 5　三等和划分", "Project"),
      assignment("project-07", "Project 7　纹理装箱", "Project"),
      mock("midterm", 8, "期中", "一"),
      mock("midterm-answer", 11, "期中", "一", "答案解析"),
      mock("final", 14, "期末", "一"),
      mock("final-answer", 36, "期末", "一", "含解析"),
      review("practice", 13, "高难易错专项练习 50 题"),
      review("pitfalls", 6, "期中易错清单"),
      review("conclusions", 7, "期中结论清单"),
    ],
  },
  {
    slug: "organization", name: "计算机组成", files: [
      past("midterm-2026", 6, 2026, 1, "期中"),
      past("midterm-2026-answer", 12, 2026, 1, "期中", "答案解析"),
      mock("mock-1", 3, "期末", "一"),
      mock("mock-1-answer", 6, "期末", "一", "答案解析"),
      mock("mock-2", 6, "期末", "二"),
      mock("mock-2-answer", 10, "期末", "二", "答案解析"),
      mock("mock-3", 6, "期末", "三"),
      mock("mock-3-answer", 10, "期末", "三", "答案解析"),
      ...experiments(1, [
        "运算器、寄存器堆与有限状态机", "CPU 实验环境与外设集成", "整数乘除与浮点加减",
        "单周期 RISC-V 处理器", "五级流水线处理器", "两路组相联缓存",
      ]),
      review("midterm-tips", 3, "期中易错清单"),
      review("final-tips", 2, "期末易错清单"),
    ],
  },
  { slug: "marx", name: "马克思主义基本原理", files: [
    assignment("algorithm", "选择的丰富与自由的贫乏——算法推荐时代的单向度困境"),
  ] },
  {
    slug: "probability", name: "概率论与数理统计", files: [
      past("final-2024", 3, 2023, 2, "期末", "（重排版）"),
      past("final-2025", 2, 2024, 2, "期末", "（回忆版）"),
      mock("mock-1", 2, "期末", "一"),
      mock("mock-1-answer", 7, "期末", "一", "答案解析"),
      mock("mock-2", 2, "期末", "二"),
      mock("mock-2-answer", 7, "期末", "二", "答案解析"),
      review("review", 22, "期末复习讲义"),
    ],
  },
  {
    slug: "physics-2", name: "大学物理（乙）Ⅱ", files: [
      ...[[2017, 7], [2018, 7], [2019, 7], [2020, 7], [2021, 8], [2024, 11]].map(([year, pages]) =>
        past(`midterm-${year}`, pages, year, 1, "期中", year === 2024 ? "（含参考答案）" : "（A 卷，含参考答案）")),
      mock("final-a", 8, "期末", "一"),
      mock("final-a-answer", 10, "期末", "一", "答案解析"),
      mock("final-b", 8, "期末", "二"),
      mock("final-b-answer", 10, "期末", "二", "答案解析"),
      mock("quiz-4", 3, "第四次小测", "一"),
      mock("quiz-4-answer", 3, "第四次小测", "一", "答案解析"),
    ],
  },
  {
    slug: "physics-lab", name: "大学物理实验", files: [
      // Keep the original report keys while displaying the experiments in date order.
      assignment("report-06", "示波器的使用与声速测定（实验报告）", "实验"),
      assignment("report-08", "分光计的调整和使用与棱镜偏向角特性（实验报告）", "实验"),
      assignment("report-11", "光的偏振应用研究（实验报告）", "实验"),
      assignment("report-10", "光的衍射（实验报告）", "实验"),
      assignment("report-09", "等厚干涉（实验报告）", "实验"),
      assignment("report-07", "光速测量（实验报告）", "实验"),
      assignment("report-01", "固定均匀弦振动的研究（实验报告）", "实验"),
      assignment("report-04", "液体表面张力系数测定（实验报告）", "实验"),
      assignment("report-03", "动态法测量材料杨氏模量（实验报告）", "实验"),
      assignment("report-02", "金属材料杨氏模量的测定（实验报告）", "实验"),
      assignment("report-05", "直流电桥的应用（实验报告）", "实验"),
      assignment("polarization", "光偏振及应用研究（实验讲义）", "实验"),
    ],
  },
  { slug: "entrepreneurship", name: "创新创业实践启蒙", files: [
    assignment("analysis", "申昊科技调研报告 · 核心优势分析（个人部分）"),
  ] },
  { slug: "modern-history", name: "新中国史", files: [
    assignment("education", "从恢复高考到“科学的春天”：科教秩序的重建"),
  ] },
];
