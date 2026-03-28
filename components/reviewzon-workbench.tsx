"use client";

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type SVGProps,
} from "react";
import * as XLSX from "xlsx";

import {
  type AnalyzeStreamEvent,
  type ImportedReviewRow,
  type ReviewMappedRow,
  type ReviewThemeSummary,
} from "@/lib/review-analysis";

const sampleHeaders = ["asin", "content", "selling_points"];
const maxRowsPerBatch = 100;

const previewRows = [
  {
    id: "#001",
    content:
      "“Redness reduced significantly within 3 days. My golden retriever stopped scratching almost immediately. Amazing results!”",
    pros: ["Redness reduced", "Scratching stopped"],
    cons: [],
  },
  {
    id: "#002",
    content:
      '“The bacon flavor is a hit! He thinks it\'s a treat. However, the pump bottle is a bit leaky and messy to use.”',
    pros: ["Bacon flavor", "Treat-like"],
    cons: ["Leaky bottle", "Messy application"],
  },
  {
    id: "#003",
    content:
      "“Helped with his ear infection but it took nearly three weeks to see any real change. A bit slow compared to others.”",
    pros: ["Cleared infection"],
    cons: ["Slow results", "3-week timeline"],
  },
  {
    id: "#004",
    content:
      "“Very easy to apply to the skin. No strong medicinal smell which is a huge plus for us. Great value for the size.”",
    pros: ["Easy application", "No medicinal smell", "Good value"],
    cons: [],
  },
  {
    id: "#005",
    content:
      "“His coat looks much shinier now, but he seems to have developed a small dry patch where I applied it. Not sure if related.”",
    pros: ["Shiny coat"],
    cons: ["Dry patch developed"],
  },
];

function normalizeHeader(input: string): string {
  return input
    .replace(/^\uFEFF/, "")
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, "")
    .replace(/[^\p{L}\p{N}]/gu, "");
}

function mapHeaderKey(input: string): "asin" | "content" | "sellingPoints" | null {
  const key = normalizeHeader(input);

  if (["asin", "productid", "产品id"].includes(key)) {
    return "asin";
  }

  if (
    ["content", "review", "reviewcontent", "comment", "评论内容", "评论"].includes(
      key,
    )
  ) {
    return "content";
  }

  if (
    [
      "sellingpoints",
      "sellingpoint",
      "产品卖点",
      "卖点",
      "highlights",
      "bulletpoints",
    ].includes(key)
  ) {
    return "sellingPoints";
  }

  return null;
}

function normalizeTokenList(input: string): string[] {
  return input
    .split(/[\n;,，；]+/g)
    .map((value) => value.trim())
    .filter(Boolean);
}

function getCellText(value: unknown): string {
  if (value == null) {
    return "";
  }

  return String(value).trim();
}

function isBlankRow(row: Record<string, unknown>): boolean {
  return Object.values(row).every((value) => getCellText(value) === "");
}

function getRecognizedHeaders(rows: Record<string, unknown>[]) {
  const headers = new Set<"asin" | "content" | "sellingPoints">();

  for (const row of rows) {
    for (const rawKey of Object.keys(row)) {
      const mappedKey = mapHeaderKey(rawKey);
      if (mappedKey) {
        headers.add(mappedKey);
      }
    }
  }

  return headers;
}

function transformSheetRows(rows: Record<string, unknown>[]): ImportedReviewRow[] {
  return rows
    .filter((row) => !isBlankRow(row))
    .map((row, index) => {
      const normalized: Partial<Record<"asin" | "content" | "sellingPoints", string>> =
        {};

      for (const [rawKey, rawValue] of Object.entries(row)) {
        const mappedKey = mapHeaderKey(rawKey);
        if (!mappedKey) {
          continue;
        }
        normalized[mappedKey] = getCellText(rawValue);
      }

      return {
        id: `row-${index + 1}`,
        asin: normalized.asin ?? "",
        content: normalized.content ?? "",
        sellingPoints: normalizeTokenList(normalized.sellingPoints ?? ""),
      };
    })
    .filter((row) => row.asin || row.content);
}

function exportToWorkbook(
  rows: ReviewMappedRow[],
  summary: ReviewThemeSummary,
  locale: Locale,
) {
  const positiveSlotLabels = Array.from({ length: 5 }, (_, index) =>
    getSlotHeader(translations[locale].fixedHeaders.slotLabelPrefix, index + 1, locale),
  );
  const negativeSlotLabels = Array.from({ length: 5 }, (_, index) =>
    getSlotHeader(translations[locale].negativeHeaders.slotLabelPrefix, index + 1, locale),
  );
  const headerRow1 = [
    "ASIN",
    translations[locale].fixedHeaders.contentLabel,
    translations[locale].fixedHeaders.groupLabel,
    "",
    "",
    "",
    "",
    translations[locale].negativeHeaders.groupLabel,
    "",
    "",
    "",
    "",
  ];
  const headerRow2 = [
    "ASIN",
    translations[locale].fixedHeaders.contentLabel,
    ...positiveSlotLabels,
    ...negativeSlotLabels,
  ];
  const dataRows = rows.map((row) => [
    row.asin,
    row.content,
    ...row.positiveSlots.map((slot) => localizePointLabel(slot, locale)),
    ...row.negativeSlots.map((slot) => localizePointLabel(slot, locale)),
  ]);
  const worksheet = XLSX.utils.aoa_to_sheet([headerRow1, headerRow2, ...dataRows]);

  worksheet["!merges"] = [
    { s: { r: 0, c: 0 }, e: { r: 1, c: 0 } },
    { s: { r: 0, c: 1 }, e: { r: 1, c: 1 } },
    { s: { r: 0, c: 2 }, e: { r: 0, c: 6 } },
    { s: { r: 0, c: 7 }, e: { r: 0, c: 11 } },
  ];
  worksheet["!autofilter"] = {
    ref: `A2:L${Math.max(dataRows.length + 2, 2)}`,
  };
  worksheet["!cols"] = [
    { wch: 14 },
    { wch: 56 },
    ...Array.from({ length: 10 }, () => ({ wch: 18 })),
  ];

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, "Reviewzon");
  XLSX.writeFile(workbook, "reviewzon-analysis.xlsx");
}

function parseSseChunk(
  chunk: string,
  onEvent: (event: AnalyzeStreamEvent) => void,
) {
  const blocks = chunk.split("\n\n");
  const rest = blocks.pop() ?? "";

  for (const block of blocks) {
    const line = block
      .split("\n")
      .find((value) => value.startsWith("data: "));

    if (!line) {
      continue;
    }

    const payload = line.slice("data: ".length);
    onEvent(JSON.parse(payload) as AnalyzeStreamEvent);
  }

  return rest;
}

function cn(...values: Array<string | false | null | undefined>) {
  return values.filter(Boolean).join(" ");
}

function IconUpload(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" {...props}>
      <path d="M12 16V5" />
      <path d="m7.5 9.5 4.5-4.5 4.5 4.5" />
      <path d="M5 19.5h14" />
    </svg>
  );
}

function IconCheck(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" {...props}>
      <circle cx="12" cy="12" r="8.5" />
      <path d="m8.8 12.4 2.2 2.2 4.4-4.9" />
    </svg>
  );
}

function IconDownload(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" {...props}>
      <path d="M12 4.5v10" />
      <path d="m7.5 11.5 4.5 4.5 4.5-4.5" />
      <path d="M5 19.5h14" />
    </svg>
  );
}

function summaryReady(summary: ReviewThemeSummary | null): summary is ReviewThemeSummary {
  return Boolean(summary && (summary.topPros.length > 0 || summary.topCons.length > 0));
}

type Locale = "zh" | "en";
type StepState = "done" | "active" | "pending";

const pointTranslations: Record<string, { zh: string; en: string }> = {
  有效果: { zh: "有效果", en: "Effective" },
  瘙痒减轻: { zh: "瘙痒减轻", en: "Reduced itching" },
  气味好闻: { zh: "气味好闻", en: "Pleasant smell" },
  适口性好: { zh: "适口性好", en: "Palatable" },
  易于使用: { zh: "易于使用", en: "Easy to use" },
  成分天然: { zh: "成分天然", en: "Natural ingredients" },
  无副作用: { zh: "无副作用", en: "No side effects" },
  性价比高: { zh: "性价比高", en: "Good value" },
  没有效果: { zh: "没有效果", en: "No effect" },
  引起不适: { zh: "引起不适", en: "Causes discomfort" },
  气味难闻: { zh: "气味难闻", en: "Bad smell" },
  包装破损: { zh: "包装破损", en: "Damaged packaging" },
  产品有杂质: { zh: "产品有杂质", en: "Product debris" },
  使用不便: { zh: "使用不便", en: "Inconvenient to use" },
  见效慢: { zh: "见效慢", en: "Slow results" },
  虚假宣传: { zh: "虚假宣传", en: "Misleading claims" },
};

function localizePointLabel(label: string, locale: Locale): string {
  if (!label) {
    return "";
  }

  return pointTranslations[label]?.[locale] ?? label;
}

function getSlotHeader(prefix: string, index: number, locale: Locale): string {
  return locale === "zh" ? `${prefix}${index}` : `${prefix} ${index}`;
}

const translations = {
  zh: {
    localeLabel: "语言",
    brand: "Reviewzon",
    heroTitle: "评论卖点整理助手",
    heroBody:
      "把 Amazon 评论整理成清晰的 Excel 结果，自动归纳高频好评点和差评点，方便你直接筛选、复盘和写卖点。",
    uploadTitle: "上传评论数据集",
    uploadDescriptionPrefix: "拖拽你的",
    uploadDescriptionSuffix: "文件到这里，或点击浏览",
    replaceFile: "更换文件",
    supports: "支持 XLSX / CSV",
    maxRows: "最多 100 行",
    file: "文件",
    noneSelected: "未选择",
    headers: "表头",
    rows: "行数",
    previewTitle: "结果预览",
    previewBadgeSample: "示例预览",
    previewBadgeLive: "前 5 行预览",
    previewStatusLoading: "高频好评点和差评点已经整理出来，正在补全剩余评论结果。",
    previewStatusComplete: "结果已经整理完成，这里只展示前 5 行，下载后可查看完整表格。",
    analyzingProgress: "正在分析",
    analysisBooting: "文件已接收，正在启动自动分析。",
    analysisDeckEyebrow: "评论整理进度",
    analysisDeckTitle: "正在整理评论卖点",
    analysisDeckDoneTitle: "评论整理完成",
    analysisDeckFailedTitle: "整理中断",
    analysisDeckBody: "系统会先找出评论里最常出现的好评点和差评点，再自动归类到表格里。",
    analysisDeckDoneBody: "好评点、差评点和完整表格都已经整理完成，可以直接下载使用。",
    analysisDeckFailedBody: "分析过程中断，你可以直接重新上传文件再次运行。",
    stepIngest: "导入评论",
    stepExtract: "识别买家反馈",
    stepSynthesize: "汇总高频卖点",
    stepMap: "整理到表格",
    stepDone: "已完成",
    stepActive: "进行中",
    stepPending: "等待中",
    reviewsUnit: "条评论",
    readyTitle: "上传后自动分析",
    analyzingTitle: "自动分析中",
    completeTitle: "分析完成",
    readyBody: "上传文件后会自动整理出 Top 5 好评点和差评点，并生成可直接筛选的 Excel。",
    completeBody: "评论已经整理成可直接筛选的 Excel。",
    analyzing: "分析中...",
    download: "下载 Excel",
    footerTitle: "The Digital Atelier",
    footerCopyright: "© 2024 Reviewzon Engine. All rights reserved.",
    privacy: "隐私政策",
    terms: "服务条款",
    support: "支持",
    sampleColumns: ["ID", "内容", "好评", "差评"],
    fixedHeaders: {
      groupLabel: "好评点",
      slotLabelPrefix: "好评点",
      contentLabel: "内容",
    },
    negativeHeaders: {
      groupLabel: "差评点",
      slotLabelPrefix: "差评点",
      contentLabel: "内容",
    },
    prosSummary: "高频好评点",
    consSummary: "高频差评点",
  },
  en: {
    localeLabel: "Language",
    brand: "Reviewzon",
    heroTitle: "Review Insights for Sellers",
    heroBody:
      "Turn Amazon reviews into an Excel report that highlights the most common pros and cons, so your team can filter, recap, and refine selling points faster.",
    uploadTitle: "Upload Review Dataset",
    uploadDescriptionPrefix: "Drag and drop your",
    uploadDescriptionSuffix: "file here, or click to browse",
    replaceFile: "Replace file",
    supports: "Supports XLSX / CSV",
    maxRows: "Max 100 rows",
    file: "File",
    noneSelected: "None selected",
    headers: "Headers",
    rows: "Rows",
    previewTitle: "Preview",
    previewBadgeSample: "Sample Preview",
    previewBadgeLive: "Top 5 Rows",
    previewStatusLoading:
      "Top review themes are ready. The remaining reviews are still being sorted into the report.",
    previewStatusComplete:
      "The report is ready. Only the first 5 rows are shown here before download.",
    analyzingProgress: "Analyzing",
    analysisBooting: "File received. Starting automatic analysis.",
    analysisDeckEyebrow: "Review workflow",
    analysisDeckTitle: "Organizing review highlights",
    analysisDeckDoneTitle: "Review summary is ready",
    analysisDeckFailedTitle: "Run interrupted",
    analysisDeckBody:
      "The app first finds the most common pros and cons, then sorts each review into the final spreadsheet.",
    analysisDeckDoneBody:
      "The top pros, top cons, and the final spreadsheet are all ready to download.",
    analysisDeckFailedBody:
      "The run was interrupted. Upload the file again to retry.",
    stepIngest: "Import reviews",
    stepExtract: "Read buyer feedback",
    stepSynthesize: "Group key selling points",
    stepMap: "Build the report",
    stepDone: "Done",
    stepActive: "Active",
    stepPending: "Pending",
    reviewsUnit: "reviews",
    readyTitle: "Auto Analysis",
    analyzingTitle: "Analyzing",
    completeTitle: "Analysis Complete",
    readyBody:
      "Uploading a file will automatically identify the top 5 pros and cons and build a filter-ready Excel report.",
    completeBody: "Your reviews have been organized into a filter-ready Excel report.",
    analyzing: "Analyzing...",
    download: "Download Excel Report",
    footerTitle: "The Digital Atelier",
    footerCopyright: "© 2024 Reviewzon Engine. All rights reserved.",
    privacy: "Privacy Policy",
    terms: "Terms of Service",
    support: "Support",
    sampleColumns: ["ID", "Content", "Pros", "Cons"],
    fixedHeaders: {
      groupLabel: "Pros",
      slotLabelPrefix: "Pro",
      contentLabel: "Content",
    },
    negativeHeaders: {
      groupLabel: "Cons",
      slotLabelPrefix: "Con",
      contentLabel: "Content",
    },
    prosSummary: "Top positive themes",
    consSummary: "Top negative themes",
  },
} as const;

export function ReviewzonWorkbench() {
  const [isMounted, setIsMounted] = useState(false);
  const [locale, setLocale] = useState<Locale>("zh");
  const [fileName, setFileName] = useState("");
  const [importedRows, setImportedRows] = useState<ImportedReviewRow[]>([]);
  const [results, setResults] = useState<ReviewMappedRow[]>([]);
  const [summary, setSummary] = useState<ReviewThemeSummary | null>(null);
  const [parsingError, setParsingError] = useState<string | null>(null);
  const [analysisError, setAnalysisError] = useState<string | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [completedCount, setCompletedCount] = useState(0);
  const [isComplete, setIsComplete] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const resultOrder = useMemo(
    () => new Map(importedRows.map((row, index) => [row.id, index])),
    [importedRows],
  );

  const sortedResults = useMemo(() => {
    return [...results].sort(
      (left, right) =>
        (resultOrder.get(left.id) ?? Number.MAX_SAFE_INTEGER) -
        (resultOrder.get(right.id) ?? Number.MAX_SAFE_INTEGER),
    );
  }, [resultOrder, results]);
  const previewResultRows = useMemo(() => sortedResults.slice(0, 5), [sortedResults]);
  const t = translations[locale];

  useEffect(() => {
    setIsMounted(true);
  }, []);

  const progressValue =
    importedRows.length > 0
      ? Math.min(100, Math.round((completedCount / importedRows.length) * 100))
      : 0;

  const readySummary = summaryReady(summary);
  const readyPositiveHeaders = Array.from({ length: 5 }, (_, index) =>
    getSlotHeader(t.fixedHeaders.slotLabelPrefix, index + 1, locale),
  );
  const readyNegativeHeaders = Array.from({ length: 5 }, (_, index) =>
    getSlotHeader(t.negativeHeaders.slotLabelPrefix, index + 1, locale),
  );
  const outputColumns = readySummary
    ? ["ASIN", t.fixedHeaders.contentLabel, ...readyPositiveHeaders, ...readyNegativeHeaders]
    : t.sampleColumns;
  const showAnalysisDeck = importedRows.length > 0;
  const analysisStageLabel = analysisError
    ? t.analysisDeckFailedTitle
    : isComplete
      ? t.analysisDeckDoneTitle
      : t.analysisDeckTitle;
  const analysisStageBody = analysisError
    ? t.analysisDeckFailedBody
    : isComplete
      ? t.analysisDeckDoneBody
      : t.analysisDeckBody;
  const stepItems: Array<{ label: string; detail: string; state: StepState }> = [
    {
      label: t.stepIngest,
      detail: fileName || t.noneSelected,
      state: importedRows.length > 0 ? "done" : "pending",
    },
    {
      label: t.stepExtract,
      detail: `${completedCount} / ${importedRows.length || 0}`,
      state:
        readySummary || completedCount > 0
          ? "done"
          : isAnalyzing
            ? "active"
            : importedRows.length > 0
              ? "active"
              : "pending",
    },
    {
      label: t.stepSynthesize,
      detail: readySummary
        ? `${summary?.topPros.length ?? 0} + ${summary?.topCons.length ?? 0}`
        : "Top 5 + Top 5",
      state:
        readySummary ? "done" : completedCount >= importedRows.length && importedRows.length > 0 ? "active" : "pending",
    },
    {
      label: t.stepMap,
      detail: `${results.length} / ${importedRows.length || 0}`,
      state:
        isComplete ? "done" : readySummary || isAnalyzing ? "active" : "pending",
    },
  ];

  function getStepBadge(stepState: StepState) {
    if (stepState === "done") {
      return {
        label: t.stepDone,
        className:
          "border-[#bfe2cd] bg-[#e8f6ee] text-[#1b6b43]",
      };
    }

    if (stepState === "active") {
      return {
        label: t.stepActive,
        className:
          "border-[color:rgba(153,70,42,0.24)] bg-[color:rgba(255,219,208,0.48)] text-[var(--brand-primary)]",
      };
    }

    return {
      label: t.stepPending,
      className:
        "border-[var(--border-subtle)] bg-[var(--surface-secondary)] text-[var(--text-tertiary)]",
    };
  }

  async function handleFileSelection(file: File) {
    setParsingError(null);
    setAnalysisError(null);
    setSummary(null);
    setResults([]);
    setCompletedCount(0);
    setIsComplete(false);

    try {
      const buffer = await file.arrayBuffer();
      const workbook = XLSX.read(buffer, { type: "array" });
      const firstSheetName = workbook.SheetNames[0];

      if (!firstSheetName) {
        throw new Error("文件里没有可读取的工作表。");
      }

      const worksheet = workbook.Sheets[firstSheetName];
      const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(worksheet, {
        defval: "",
      });

      const recognizedHeaders = getRecognizedHeaders(rows);
      if (!recognizedHeaders.has("asin") || !recognizedHeaders.has("content")) {
        throw new Error("没有识别到 asin / content 表头。请确认第一行就是表头。");
      }

      const transformedRows = transformSheetRows(rows);

      if (transformedRows.length === 0) {
        throw new Error("没有解析到有效评论，请检查文件内容。");
      }

      if (transformedRows.length > maxRowsPerBatch) {
        throw new Error(`当前版本单次最多处理 ${maxRowsPerBatch} 条评论，请拆分文件后重试。`);
      }

      const invalidRows = transformedRows
        .map((row, index) => ({ row, index }))
        .filter(({ row }) => row.asin.trim() === "" || row.content.trim() === "");

      if (invalidRows.length > 0) {
        const rowNumbers = invalidRows
          .slice(0, 5)
          .map(({ index }) => index + 2)
          .join(", ");
        throw new Error(`以下行缺少 asin 或 content：第 ${rowNumbers} 行。`);
      }

      setFileName(file.name);
      setImportedRows(transformedRows);
      await startAnalysis(transformedRows);
    } catch (error) {
      setImportedRows([]);
      setFileName("");
      setParsingError(
        error instanceof Error ? error.message : "文件解析失败，请重试。",
      );
    }
  }

  async function onFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) {
      return;
    }

    await handleFileSelection(file);
  }

  async function startAnalysis(rowsOverride?: ImportedReviewRow[]) {
    const rowsToAnalyze = rowsOverride ?? importedRows;

    if (rowsToAnalyze.length === 0 || isAnalyzing) {
      return;
    }

    setIsAnalyzing(true);
    setIsComplete(false);
    setAnalysisError(null);
    setSummary(null);
    setResults([]);
    setCompletedCount(0);

    try {
      const response = await fetch("/api/analyze-reviews", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ rows: rowsToAnalyze }),
      });

      if (!response.ok || !response.body) {
        throw new Error("评论分析失败，请稍后重试。");
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let pending = "";

      while (true) {
        const { done, value } = await reader.read();

        if (done) {
          break;
        }

        pending += decoder.decode(value, { stream: true });
        pending = parseSseChunk(pending, (event) => {
          if (event.type === "summary") {
            setSummary({
              topPros: event.topPros,
              topCons: event.topCons,
            });
            return;
          }

          if (event.type === "chunk") {
            setResults((current) => {
              const merged = new Map(current.map((row) => [row.id, row]));
              for (const row of event.rows) {
                merged.set(row.id, row);
              }
              return [...merged.values()];
            });
            return;
          }

          if (event.type === "progress") {
            setCompletedCount(event.completed);
            return;
          }

          if (event.type === "done") {
            setCompletedCount(event.completed);
            setIsComplete(true);
            return;
          }

          if (event.type === "error") {
            throw new Error(event.message);
          }
        });
      }
    } catch (error) {
      setAnalysisError(
        error instanceof Error ? error.message : "评论分析失败，请稍后重试。",
      );
    } finally {
      setIsAnalyzing(false);
    }
  }

  return (
    <>
      <nav className="paper-shadow sticky top-0 z-50 w-full bg-[var(--background)]">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-8 py-6">
          <div className="flex items-center gap-4">
            <span className="font-editorial text-2xl italic tracking-tight text-[var(--text-primary)]">
              {t.brand}
            </span>
          </div>
          {isMounted ? (
            <label className="flex items-center gap-3 text-xs uppercase tracking-[0.16em] text-[var(--text-secondary)]">
              <span>{t.localeLabel}</span>
              <select
                value={locale}
                onChange={(event) => setLocale(event.target.value as Locale)}
                className="rounded-md border border-[var(--border-subtle)] bg-[var(--surface-elevated)] px-3 py-2 text-[11px] tracking-[0.12em] text-[var(--text-primary)] outline-none transition-colors focus:border-[var(--brand-primary)]"
              >
                <option value="zh">中文</option>
                <option value="en">English</option>
              </select>
            </label>
          ) : (
            <div aria-hidden="true" className="h-9 w-[136px]" />
          )}
        </div>
      </nav>

      <main className="mx-auto flex w-full max-w-4xl flex-1 flex-col px-6 py-16 md:py-24">
        <header className="mb-16 text-center md:text-left">
          <h1 className="font-editorial mb-4 text-5xl font-bold italic tracking-tight text-[var(--text-primary)] md:text-6xl">
            {t.heroTitle}
          </h1>
          <p className="max-w-xl text-lg leading-relaxed text-[var(--text-secondary)]">
            {t.heroBody}
          </p>
        </header>

        <section className="mb-16">
          <input
            ref={fileInputRef}
            accept=".csv,.xlsx,.xls"
            className="hidden"
            type="file"
            onChange={onFileChange}
          />

          {showAnalysisDeck ? (
            <div className="relative overflow-hidden rounded-[1.25rem] border border-[color:rgba(153,70,42,0.18)] bg-[linear-gradient(135deg,rgba(255,252,247,0.98),rgba(248,241,234,0.94))] p-7 shadow-[0_24px_80px_rgba(153,70,42,0.08)] md:p-8">
              <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-[linear-gradient(90deg,transparent,rgba(153,70,42,0.45),transparent)]" />
              <div className="pointer-events-none absolute -right-16 -top-16 h-40 w-40 rounded-full bg-[radial-gradient(circle,rgba(255,219,208,0.7),transparent_68%)] blur-2xl" />
              <div className="pointer-events-none absolute -left-12 bottom-0 h-28 w-28 rounded-full bg-[radial-gradient(circle,rgba(236,224,215,0.72),transparent_72%)] blur-2xl" />

              <div className="relative flex flex-col gap-8">
                <div className="flex flex-col gap-5 md:flex-row md:items-start md:justify-between">
                  <div className="flex gap-4">
                    <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-[color:rgba(255,219,208,0.56)] text-[var(--brand-primary)] shadow-[inset_0_1px_0_rgba(255,255,255,0.8)]">
                      {isComplete ? (
                        <IconCheck className="h-7 w-7" />
                      ) : (
                        <div className="relative h-7 w-7">
                          <span className="absolute inset-0 rounded-full border border-[color:rgba(153,70,42,0.26)]" />
                          <span className="absolute inset-[5px] rounded-full bg-[var(--brand-primary)] opacity-80" />
                        </div>
                      )}
                    </div>
                    <div className="space-y-2">
                      <p className="text-[11px] uppercase tracking-[0.24em] text-[var(--text-tertiary)]">
                        {t.analysisDeckEyebrow}
                      </p>
                      <h3 className="font-editorial text-3xl italic text-[var(--text-primary)]">
                        {analysisStageLabel}
                      </h3>
                      <p className="max-w-2xl text-sm leading-6 text-[var(--text-secondary)]">
                        {analysisStageBody}
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--surface-elevated)] px-4 py-2 text-[11px] uppercase tracking-[0.18em] text-[var(--text-secondary)] transition-colors hover:border-[var(--brand-primary)] hover:text-[var(--brand-primary)]"
                  >
                    {t.replaceFile}
                  </button>
                </div>

                <div className="space-y-3">
                  <div className="flex items-center justify-between text-[11px] uppercase tracking-[0.18em] text-[var(--text-tertiary)]">
                    <span>{fileName || t.noneSelected}</span>
                    <span>
                      {completedCount} / {importedRows.length || 0}
                    </span>
                  </div>
                  <div className="h-3 overflow-hidden rounded-full bg-[color:rgba(236,224,215,0.75)]">
                    <div
                      className="h-full rounded-full bg-[linear-gradient(90deg,#99462a_0%,#c86d48_48%,#f4b8a4_100%)] shadow-[0_0_24px_rgba(153,70,42,0.28)] transition-all duration-500"
                      style={{ width: `${Math.max(progressValue, isAnalyzing ? 8 : isComplete ? 100 : 0)}%` }}
                    />
                  </div>
                  <p className="text-sm text-[var(--text-secondary)]">
                    {analysisError
                      ? analysisError
                      : isComplete
                        ? t.previewStatusComplete
                        : `${t.analyzingProgress} ${completedCount} / ${importedRows.length} ${t.reviewsUnit}`}
                  </p>
                </div>

                <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
                  {stepItems.map((step) => {
                    const badge = getStepBadge(step.state);

                    return (
                      <div
                        key={step.label}
                        className="rounded-2xl border border-[color:rgba(186,186,176,0.22)] bg-[color:rgba(255,255,255,0.46)] p-4 shadow-[inset_0_1px_0_rgba(255,255,255,0.65)]"
                      >
                        <div className="mb-3 flex items-center justify-between gap-3">
                          <span className="text-[11px] uppercase tracking-[0.18em] text-[var(--text-tertiary)]">
                            {step.label}
                          </span>
                          <span
                            className={cn(
                              "rounded-full border px-2.5 py-1 text-[10px] uppercase tracking-[0.16em]",
                              badge.className,
                            )}
                          >
                            {badge.label}
                          </span>
                        </div>
                        <p className="text-sm text-[var(--text-primary)]">{step.detail}</p>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          ) : (
            <div className="group relative cursor-pointer">
              <input
                accept=".csv,.xlsx,.xls"
                className="absolute inset-0 z-20 h-full w-full cursor-pointer opacity-0"
                type="file"
                onChange={onFileChange}
              />
              <div className="rounded-xl border-2 border-dashed border-[color:rgba(153,70,42,0.2)] bg-[var(--surface-secondary)] p-12 text-center transition-all duration-300 group-hover:border-[color:rgba(153,70,42,0.5)] group-hover:bg-[var(--surface-strong)]/50 group-hover:shadow-[0_12px_40px_rgba(153,70,42,0.08)] md:p-20">
                <div className="flex flex-col items-center gap-6">
                  <div className="flex h-20 w-20 items-center justify-center rounded-full bg-[color:rgba(255,219,208,0.55)] text-[var(--brand-primary)] transition-transform duration-500 group-hover:scale-110">
                    <IconUpload className="h-10 w-10" />
                  </div>
                  <div className="space-y-2">
                    <h3 className="font-editorial text-3xl italic text-[var(--text-primary)]">
                      {t.uploadTitle}
                    </h3>
                    <p className="font-body text-[var(--text-secondary)]">
                      {t.uploadDescriptionPrefix}{" "}
                      <span className="font-semibold text-[var(--brand-primary)]">
                        .xlsx
                      </span>{" "}
                      {t.uploadDescriptionSuffix}
                    </p>
                  </div>
                  <div className="flex flex-wrap justify-center gap-4 pt-4">
                    <span className="rounded-full bg-[var(--surface-strong)] px-4 py-1.5 text-[10px] uppercase tracking-[0.18em] text-[var(--text-secondary)]">
                      {t.supports}
                    </span>
                    <span className="rounded-full bg-[var(--surface-strong)] px-4 py-1.5 text-[10px] uppercase tracking-[0.18em] text-[var(--text-secondary)]">
                      {t.maxRows}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          )}

          <div className="mt-5 flex flex-wrap items-center gap-3 text-[12px] uppercase tracking-[0.16em] text-[var(--text-tertiary)]">
            <span>{t.file}: {fileName || t.noneSelected}</span>
            <span>{t.headers}: {sampleHeaders.join(" / ")}</span>
            <span>{t.rows}: {importedRows.length}</span>
          </div>

          {parsingError ? (
            <div
              role="alert"
              className="mt-6 rounded-xl border border-[#efc9bf] bg-[#fff4f0] px-5 py-4 text-[14px] leading-6 text-[#7f3f2b]"
            >
              {parsingError}
            </div>
          ) : null}

          {analysisError ? (
            <div
              role="alert"
              className="mt-6 rounded-xl border border-[#efc9bf] bg-[#fff4f0] px-5 py-4 text-[14px] leading-6 text-[#7f3f2b]"
            >
              {analysisError}
            </div>
          ) : null}
        </section>

        <section className="mb-16 space-y-8">
          <div className="flex items-end justify-between border-b border-[var(--border-subtle)] pb-4">
            <h2 className="font-editorial text-3xl font-semibold text-[var(--text-primary)]">
              {t.previewTitle}
            </h2>
            <span className="text-[10px] uppercase tracking-[0.2em] text-[var(--text-tertiary)]">
              {readySummary ? t.previewBadgeLive : t.previewBadgeSample}
            </span>
          </div>

          {readySummary ? (
            <>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[1200px] border-collapse text-left">
                  <thead>
                    <tr className="bg-[color:rgba(240,238,229,0.5)]">
                      {outputColumns.map((label) => (
                        <th
                          key={label}
                          className="border-b border-[var(--border-subtle)] p-4 text-xs uppercase tracking-[0.18em] text-[var(--text-secondary)]"
                        >
                          {label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="text-sm">
                    {previewResultRows.map((row) => (
                      <tr
                        key={row.id}
                        className="border-b border-[color:rgba(186,186,176,0.12)] transition-colors hover:bg-[var(--surface-secondary)]"
                      >
                        <td className="p-4 font-mono text-xs text-[var(--text-tertiary)]">
                          {row.asin}
                        </td>
                        <td className="max-w-[420px] p-4 align-top italic text-[var(--text-primary)]">
                          {row.content}
                        </td>
                        {row.positiveSlots.map((slot, index) => (
                          <td
                            key={`${row.id}-pros-${index + 1}`}
                            className="p-4 align-top text-[var(--text-primary)]"
                          >
                            {slot ? (
                              <span
                                className="rounded bg-[color:rgba(236,224,215,0.45)] px-2 py-0.5 text-[11px] text-[var(--text-primary)]"
                              >
                                {localizePointLabel(slot, locale)}
                              </span>
                            ) : (
                              <span className="text-[var(--text-tertiary)]">—</span>
                            )}
                          </td>
                        ))}
                        {row.negativeSlots.map((slot, index) => (
                          <td
                            key={`${row.id}-cons-${index + 1}`}
                            className="p-4 align-top text-[var(--text-primary)]"
                          >
                            {slot ? (
                              <span className="rounded bg-[color:rgba(254,137,131,0.18)] px-2 py-0.5 text-[11px] text-[#8a4a4a]">
                                {localizePointLabel(slot, locale)}
                              </span>
                            ) : (
                              <span className="text-[var(--text-tertiary)]">—</span>
                            )}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div>
                <div className="h-2 overflow-hidden rounded-full bg-[var(--surface-secondary)]">
                  <div
                    className="brand-gradient h-full rounded-full"
                    style={{ width: `${progressValue}%` }}
                  />
                </div>
                <p className="mt-3 text-sm text-[var(--text-secondary)]">
                  {isAnalyzing
                    ? `${t.analyzingProgress} ${completedCount} / ${importedRows.length} ${t.reviewsUnit}`
                    : isComplete
                      ? t.previewStatusComplete
                      : t.previewStatusLoading}
                </p>
              </div>

              <div className="grid gap-4 md:grid-cols-2">
                <div className="rounded-2xl border border-[color:rgba(186,186,176,0.22)] bg-[color:rgba(255,255,255,0.48)] p-5">
                  <p className="mb-3 text-[11px] uppercase tracking-[0.18em] text-[var(--text-tertiary)]">
                    {t.prosSummary}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {Array.from({ length: 5 }, (_, index) => summary.topPros[index] ?? "").map(
                      (slot, index) =>
                        slot ? (
                          <span
                            key={`summary-pro-${index + 1}`}
                            className="rounded-full bg-[color:rgba(236,224,215,0.52)] px-3 py-1 text-[12px] text-[var(--text-primary)]"
                          >
                            {getSlotHeader(t.fixedHeaders.slotLabelPrefix, index + 1, locale)}:{" "}
                            {localizePointLabel(slot, locale)}
                          </span>
                        ) : null,
                    )}
                  </div>
                </div>
                <div className="rounded-2xl border border-[color:rgba(186,186,176,0.22)] bg-[color:rgba(255,255,255,0.48)] p-5">
                  <p className="mb-3 text-[11px] uppercase tracking-[0.18em] text-[var(--text-tertiary)]">
                    {t.consSummary}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {Array.from({ length: 5 }, (_, index) => summary.topCons[index] ?? "").map(
                      (slot, index) =>
                        slot ? (
                          <span
                            key={`summary-con-${index + 1}`}
                            className="rounded-full bg-[color:rgba(254,137,131,0.16)] px-3 py-1 text-[12px] text-[#8a4a4a]"
                          >
                            {getSlotHeader(t.negativeHeaders.slotLabelPrefix, index + 1, locale)}:{" "}
                            {localizePointLabel(slot, locale)}
                          </span>
                        ) : null,
                    )}
                  </div>
                </div>
              </div>
            </>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left">
                  <thead>
                    <tr className="bg-[color:rgba(240,238,229,0.5)]">
                      {outputColumns.map((label) => (
                        <th
                          key={label}
                          className="border-b border-[var(--border-subtle)] p-4 text-xs uppercase tracking-[0.18em] text-[var(--text-secondary)]"
                        >
                          {label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="text-sm">
                    {previewRows.map((row) => (
                      <tr
                        key={row.id}
                        className="border-b border-[color:rgba(186,186,176,0.12)] transition-colors hover:bg-[var(--surface-secondary)]"
                      >
                        <td className="p-4 font-mono text-xs text-[var(--text-tertiary)]">
                          {row.id}
                        </td>
                        <td className="p-4 italic text-[var(--text-primary)]">{row.content}</td>
                        <td className="p-4">
                          {row.pros.length > 0 ? (
                            <div className="flex flex-wrap gap-1">
                              {row.pros.map((item) => (
                                <span
                                  key={`${row.id}-${item}`}
                                  className="rounded bg-[color:rgba(236,224,215,0.45)] px-2 py-0.5 text-[11px] text-[var(--text-primary)]"
                                >
                                  {item}
                                </span>
                              ))}
                            </div>
                          ) : (
                            <span className="text-[var(--text-tertiary)]">—</span>
                          )}
                        </td>
                        <td className="p-4">
                          {row.cons.length > 0 ? (
                            <div className="flex flex-wrap gap-1">
                              {row.cons.map((item) => (
                                <span
                                  key={`${row.id}-${item}`}
                                  className="rounded bg-[color:rgba(254,137,131,0.18)] px-2 py-0.5 text-[11px] text-[#8a4a4a]"
                                >
                                  {item}
                                </span>
                              ))}
                            </div>
                          ) : (
                            <span className="text-[var(--text-tertiary)]">—</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

            </>
          )}
        </section>

        <section className="flex flex-col items-center justify-between gap-8 rounded-xl border border-[color:rgba(186,186,176,0.24)] bg-[color:rgba(234,232,222,0.3)] p-8 md:flex-row">
          <div className="flex items-center gap-6">
            <div className="flex h-16 w-16 items-center justify-center rounded-full bg-[#dcfce7] text-[#15803d]">
              <IconCheck className="h-8 w-8" />
            </div>
            <div>
              <h4 className="font-editorial text-2xl font-semibold italic text-[var(--text-primary)]">
                {isComplete ? t.completeTitle : isAnalyzing ? t.analyzingTitle : t.readyTitle}
              </h4>
              <p className="text-sm text-[var(--text-secondary)]">
                {isComplete
                  ? `${importedRows.length} ${t.reviewsUnit} ${locale === "zh" ? "已整理进可直接筛选的表格。" : "have been organized into a filter-ready report."}`
                  : t.readyBody}
              </p>
            </div>
          </div>
          <div className="flex w-full flex-col gap-3 md:w-auto md:flex-row">
            <button
              type="button"
              onClick={() => summary && exportToWorkbook(sortedResults, summary, locale)}
              disabled={!isComplete || !summary || sortedResults.length === 0}
              className="inline-flex w-full items-center justify-center gap-3 rounded-md bg-[var(--text-primary)] px-8 py-4 font-medium text-[var(--surface-elevated)] shadow-md transition-all hover:bg-[color:rgba(56,56,49,0.92)] disabled:cursor-not-allowed disabled:opacity-45 md:w-auto"
            >
              <IconDownload className="h-5 w-5" />
              <span>{t.download}</span>
            </button>
          </div>
        </section>
      </main>

      <footer className="mt-auto w-full border-t border-[color:rgba(186,186,176,0.2)] bg-[var(--surface-secondary)]">
        <div className="mx-auto flex w-full max-w-7xl flex-col items-center justify-between gap-8 px-12 py-16 md:flex-row">
          <div>
            <span className="font-editorial text-lg italic text-[var(--text-primary)]">
              {t.footerTitle}
            </span>
            <p className="mt-2 text-xs uppercase tracking-[0.18em] text-[var(--text-primary)]/80">
              {t.footerCopyright}
            </p>
          </div>
          <div className="flex gap-10">
            {[t.privacy, t.terms, t.support].map((item) => (
              <a
                key={item}
                href="#"
                className="text-xs uppercase tracking-[0.18em] text-[var(--text-primary)]/80 transition-colors hover:text-[var(--brand-primary)] hover:opacity-100"
              >
                {item}
              </a>
            ))}
          </div>
        </div>
      </footer>
    </>
  );
}
