# zhconv-report 项目概述

本项目用于扫描中文维基百科的 XML Dumps，检测字词转换规则（`-{ ... }-`、NoteTA/NoteTA-lite/Lan 模板）中的繁简字体错误，并生成可视化报告。

## 技术栈

- **语言**: TypeScript (Node.js)
- **XML 处理**: `xml-stream` + `unbzip2-stream` 流式解析（复用 lint-wiki-dumps 模式）
- **繁简判定**: 基于 OpenCC 词典 TXT 文件构建字符集（不依赖 OpenCC C++ 库）
- **报告输出**: 静态 HTML + JS（复用 lint-wiki-dumps 报告样式）
- **目标环境**: Wikimedia Toolforge (Node.js)

## 参考项目

### lint-wiki-dumps

[lint-wiki-dumps](../lint-wiki-dumps) 是一个基于 [WikiLint](https://www.npmjs.com/package/wikilint) 的维基百科文章 wikitext 语法检查工具。本项目复用其以下架构：

#### XML Dumps 下载与流式处理

- **下载流程**: `download.sh` 从 `dumps.wikimedia.org` 下载 bz2 压缩的 XML dumps
- **Toolforge 模式**: 直接使用 `/public/dumps/public/` 路径下的 NFS 挂载文件，无需下载
- **流式解析**: `util.ts` 中的 `getXmlStream()` 使用 `unbzip2-stream` 解压 + `xml-stream` 逐条解析 `<page>` 元素
- **页面过滤**: `isArticle()` 过滤 ns=0 且 model=wikitext 的条目
- **XmlStream 类型声明**: `global.d.ts` 中定义了 `Page` 接口和 `xml-stream` 模块声明

```
Page {
  title: string;
  ns: string;
  id: string;
  revision: {
    model: string;
    timestamp: string;
    text: { $text: string };
  };
}
```

#### 并行处理架构

- **单文件模式**: `parser.ts` + `parser-common.ts`，用于小型 wiki 或合并 dump
- **多文件并行模式**: `parallel.ts` 使用 Node.js `cluster` 模块，按 dump 分片文件数量 fork worker
- **处理器抽象**: `ProcessorBase` 基类统一日志、计数、错误处理

#### 报告生成

- **数据格式**: 以 JS 文件形式输出 (`globalThis.data=...`)，由浏览器端加载
- **目录结构**: `reports/data/{lang}/` 下存放各语言版本的报告数据
- **报告页面**: `index.html`（汇总）→ `wiki.html`（按规则分类）→ `rule.html`（按规则列举）→ `article.html`（单页详情）
- **样式**: `reports.css` 提供简洁的表格式报告样式

#### 关键依赖

| 包名 | 用途 |
|------|------|
| `unbzip2-stream` | 流式 bz2 解压 |
| `xml-stream` | SAX 风格 XML 流式解析 |
| `@bhsd/nodejs` | 终端输出工具（refreshStdout, green, red） |
| `esbuild` | 前端 JS 打包 |

### OpenCC 词典

[OpenCC](../OpenCC) 的 `data/dictionary/` 目录下维护着繁简转换的字符级和词组级对应表，以纯文本 TSV 格式存储：

#### 词典文件说明

| 文件 | 说明 | 行数 |
|------|------|------|
| `STCharacters.txt` | 简→繁 字符级映射 | ~3981 行 |
| `TSCharacters.txt` | 繁→简 字符级映射 | ~4114 行 |
| `STPhrases.txt` | 简→繁 词组级映射 | ~49193 行 |
| `TSPhrases.txt` | 繁→简 词组级映射 | ~5703 行 |
| `HKVariants.txt` | 标准繁体→香港异体字映射 | ~64 行 |
| `TWVariants.txt` | 标准繁体→台湾异体字映射 | ~40 行 |
| `HKVariantsRevPhrases.txt` | 香港异体→标准繁体词组 | — |
| `TWVariantsRevPhrases.txt` | 台湾异体→标准繁体词组 | — |
| `TWPhrases.txt` | 标准繁体→台湾地区用词 | — |
| `TWPhrasesRev.txt` | 台湾用词→标准繁体 | — |

#### 词典格式

```
# 注释行以 # 开头
简体字<TAB>繁体字1 繁体字2 ...
```

- 一个简体字可能对应多个繁体字（空格分隔），如 `万\t萬 万`
- 一个繁体字也可能对应多个简体字，如 `乾\t干 乾`

#### 核心用途（本项目）

本项目仅使用 OpenCC 词典的**字符级映射**（`STCharacters.txt` 和 `TSCharacters.txt`）来构建：

1. **繁体字符集 (hant_chars)**: `TSCharacters.txt` 中所有 key（即繁体字） — 这些字在 zh-hans/zh-cn/zh-sg/zh-my 规则中不应出现
2. **简体字符集 (hans_chars)**: `STCharacters.txt` 中有繁体对应的 key（即简体字） — 这些字在 zh-hant/zh-tw/zh-hk/zh-mo 规则中不应出现
3. **异体字集 (variant_chars)**: `HKVariants.txt` 和 `TWVariants.txt` 中的映射 — 用于检测在特定地区规则中出现的异体字

注意：词组级映射（`STPhrases.txt`, `TSPhrases.txt`）暂不使用，因为词级检测复杂度高且容易误报。字符级检测已能覆盖绝大多数繁简混用错误。

## 中文维基百科字词转换系统

### 用字模式层级

```
zh
├── zh-hans（简体中文）
│   ├── zh-cn（大陆）
│   ├── zh-sg（新加坡）
│   └── zh-my（大马）
└── zh-hant（繁体中文）
    ├── zh-tw（台湾）
    ├── zh-hk（香港）
    └── zh-mo（澳门）
```

### 转换规则语法

#### 行内转换 `-{ ... }-`

1. **不转换**: `-{文本}-`（内容原样输出）
2. **无旗标的一般转换**: `-{zh-cn:简;zh-tw:繁}-`
3. **带旗标**: `-{H|zh-cn:简;zh-tw:繁}-`
   - `H`: 隐式全文规则
   - `A`: 全文规则+原地输出
   - `T`: 标题转换
   - `D`: 描述/调试模式
   - `-`: 移除全文规则
4. **显示模式选择**: `-{zh;zh-hans;zh-hant|文本}-`（指定显示给哪些变体的用户）

#### 转换规则形式

- **多向（一般）规则**: `zh-cn:X;zh-tw:Y;zh-hk:Z`
- **单向规则**: `原文=>zh-cn:X;原文=>zh-tw:Y`

#### NoteTA / NoteTA-lite 模板

```wikitext
{{NoteTA
| G1 = CGroupName
| T  = zh-hans:简;zh-tw:繁;
| 1  = zh-cn:简;zh-hk:繁;
| 2  = 原文=>zh-cn:替换;
}}
```

- 数字参数 (1, 2, ...) 为全文手动转换规则（同旗标 H）
- `T` 参数为标题转换（同旗标 T）
- `G` 参数为公共转换组引用（暂不处理）

#### Lan 模板

```wikitext
{{lan|zh=原文|zh-hans=简体|zh-hant=繁體|zh-cn=大陆|zh-tw=台灣|zh-hk=香港|zh-sg=新马}}
```

效果等同于无旗标的一般多向转换规则。

### 错误类型定义

| 错误类型 | 说明 | 示例 |
|---------|------|------|
| `hans-has-hant` | zh-hans/cn/sg/my 规则中包含繁体字 | `zh-hans:軟件` |
| `hant-has-hans` | zh-hant/tw/hk/mo 规则中包含简体字 | `zh-hant:软件` |
| `hans-has-variant` | zh-hans/cn/sg/my 规则中包含异体字 | — |
| `hant-has-variant` | zh-hant/tw/hk/mo 规则中包含异体字 | — |

## 项目结构（规划）

```
zhconv-report/
├── AGENTS.md              # 本文件
├── docs/
│   ├── requirements.md    # 需求文档
│   └── design.md          # 设计文档
├── src/
│   ├── charsets.ts         # OpenCC 词典解析，构建字符集
│   ├── parser.ts           # wikitext 转换规则解析器
│   ├── scanner.ts          # XML dump 流式扫描器
│   ├── checker.ts          # 繁简错误检测器
│   ├── api.ts              # MediaWiki API 查询（模板重定向）
│   ├── report.ts           # 报告生成器
│   ├── main.ts             # 入口
│   ├── util.ts             # 工具函数（复用 lint-wiki-dumps 模式）
│   └── global.d.ts         # 类型声明
├── reports/
│   ├── index.html
│   ├── wiki.html
│   ├── article.html
│   ├── reports.css
│   └── src/                # 前端 TS
├── data/
│   └── opencc/             # OpenCC 词典文件（构建时复制或引用）
├── scan.sh                 # 入口脚本
├── scan-toolforge.sh       # Toolforge 模式脚本
├── package.json
└── tsconfig.json
```

## 开发说明

### 构建与运行

```bash
# 编译
npm run build

# 本地运行
bash scan.sh zh ~/Downloads/dumps

# Toolforge 运行
npm run toolforge zh
```

### 关键设计决策

1. **不依赖 OpenCC C++ 库**：直接解析 OpenCC 的 TXT 词典文件，避免原生编译依赖，简化 Toolforge 部署
2. **仅做字符级检测**：不使用词组级映射，避免误报
3. **不使用 WikiLint**：本项目不需要完整的 wikitext AST 解析，仅需要提取转换规则中的文本
4. **正则+状态机解析转换语法**：使用精心设计的正则表达式和嵌套状态机来解析 `-{ ... }-` 语法
5. **API 查询模板重定向**：每次运行时通过 MediaWiki API 查询 NoteTA/NoteTA-lite/Lan 的所有重定向名，以正确识别模板
