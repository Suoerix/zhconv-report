# zhconv-report 设计文档

## 1. 架构总览

```
┌─────────────┐     ┌──────────────┐     ┌──────────────┐
│  XML Dump   │────▶│   Scanner    │────▶│   Checker    │
│  (bz2 文件)  │     │ (流式解析页面) │     │ (繁简错误检测) │
└─────────────┘     └──────┬───────┘     └──────┬───────┘
                           │                     │
                    ┌──────▼───────┐     ┌──────▼───────┐
                    │   Parser     │     │   Reporter   │
                    │ (提取转换规则) │     │ (生成 HTML)   │
                    └──────────────┘     └──────────────┘

┌─────────────┐     ┌──────────────┐
│ OpenCC TXT  │────▶│  Charsets    │  ← 启动时加载一次
│  词典文件    │     │ (字符集构建)  │
└─────────────┘     └──────────────┘

┌─────────────┐     ┌──────────────┐
│ MediaWiki   │────▶│  API Client  │  ← 启动时查询一次
│  API        │     │ (模板重定向)  │
└─────────────┘     └──────────────┘
```

## 2. 模块设计

### 2.1 charsets.ts — 字符集构建

**职责**：解析 OpenCC 词典 TXT 文件，构建繁体/简体/异体字符 Set。

```typescript
interface CharsetData {
  hantChars: Set<string>;  // 繁体专用字（在简体规则中出现即为错误）
  hansChars: Set<string>;  // 简体专用字（在繁体规则中出现即为错误）
  hkVariants: Map<string, string>;  // 香港异体映射
  twVariants: Map<string, string>;  // 台湾异体映射
}

function loadCharsets(dictDir: string): CharsetData;
```

**算法**：

1. 读取 `STCharacters.txt`，解析每行 `简体字\t繁体字1 繁体字2 ...`
2. 读取 `TSCharacters.txt`，解析每行 `繁体字\t简体字1 简体字2 ...`
3. 构建繁体字符集 = TS 的所有 key
4. 构建简体字符集 = ST 的所有 key
5. 去除"繁简同形字"：如果 ST 的某个 key 的 value 列表中包含自身（如 `万\t萬 万`），说明该字简体中有效，从简体专用集中移除（因为它在繁体中也可能合法出现）；同理处理 TS
6. 最终：`hantChars` = 仅在繁体中使用的字符；`hansChars` = 仅在简体中使用的字符

### 2.2 parser.ts — 转换规则解析器

**职责**：从 wikitext 源码中提取所有转换规则。

```typescript
interface ConversionRule {
  source: 'inline' | 'noteta' | 'lan';
  type: 'bidirectional' | 'unidirectional';
  flag?: string;           // H, A, T, D, -
  variants: Map<string, string>;  // code → text
  from?: string;           // 单向规则的源文本
  line: number;            // 1-indexed
  col: number;             // 1-indexed
  excerpt: string;         // 原文摘录
}

function extractRules(
  wikitext: string,
  templateNames: TemplateNames
): ConversionRule[];
```

#### 2.2.1 行内转换解析策略

使用**嵌套感知的扫描器**（非正则）处理 `-{ ... }-`：

1. 扫描 wikitext，定位 `-{` 开始标记
2. 维护嵌套深度计数器，遇到 `-{` 深度+1，遇到 `}-` 深度-1
3. 当深度回到 0 时，得到完整的转换块内容
4. 对转换块内容解析旗标和规则：
   - 检查是否含有 `|`，有则分离旗标和规则体
   - 检查规则体是否含有 `:` 和 `;`，无则为"不转换"形式
   - 检查是否含有 `=>`，区分多向和单向规则
   - 按 `;` 分割各变体规则，按 `:` 分割 code 和 text

#### 2.2.2 模板解析策略

使用简化的**模板参数提取器**（不做完整 wikitext AST 解析）：

1. 匹配 `{{模板名` 开始标记（支持重定向名和大小写不敏感）
2. 维护 `{{`/`}}` 嵌套深度
3. 按 `|` 分割参数（注意嵌套模板和链接中的 `|`）
4. 对数字参数和 T 参数，按转换规则语法解析其值
5. 对 Lan 模板，将 `zh-xx=value` 形式的参数解析为变体映射

### 2.3 checker.ts — 错误检测器

**职责**：对提取到的转换规则进行繁简字体错误检查。

```typescript
interface ConvError {
  page: string;
  source: 'inline' | 'noteta' | 'lan';
  errorType: 'hans-has-hant' | 'hant-has-hans';
  variantCode: string;
  text: string;
  chars: string[];     // 有问题的字符
  line: number;
  col: number;
  excerpt: string;
}

const HANS_VARIANTS = new Set(['zh-hans', 'zh-cn', 'zh-sg', 'zh-my']);
const HANT_VARIANTS = new Set(['zh-hant', 'zh-tw', 'zh-hk', 'zh-mo']);

function checkRule(
  rule: ConversionRule,
  charsets: CharsetData,
  page: string
): ConvError[];
```

**检测逻辑**：

```
for each (code, text) in rule.variants:
  if code in HANS_VARIANTS:
    for each char in text:
      if char in hantChars → 报告 hans-has-hant
  if code in HANT_VARIANTS:
    for each char in text:
      if char in hansChars → 报告 hant-has-hans
```

### 2.4 scanner.ts — XML Dump 扫描器

**职责**：流式读取 XML dump，逐页调用解析和检测。

复用 lint-wiki-dumps 的流式处理模式：

```typescript
function scan(
  dumpFile: string,
  charsets: CharsetData,
  templateNames: TemplateNames,
  onError: (errors: ConvError[]) => void
): Promise<ScanStats>;
```

核心流程：
1. `fs.createReadStream(file).pipe(bz2())` → `new XmlStream(readable)`
2. `stream.on('endElement: page', ...)` 逐页处理
3. 过滤 ns=0, model=wikitext
4. 调用 `extractRules()` + `checkRule()` 检测
5. 收集错误，回调输出

### 2.5 api.ts — MediaWiki API 客户端

**职责**：查询模板重定向列表。

```typescript
interface TemplateNames {
  noteTA: Set<string>;     // NoteTA 及其所有重定向名
  noteTALite: Set<string>; // NoteTA-lite 及其所有重定向名
  lan: Set<string>;        // Lan 及其所有重定向名
}

async function fetchTemplateRedirects(): Promise<TemplateNames>;
```

使用 MediaWiki API：
```
GET https://zh.wikipedia.org/w/api.php?action=query&prop=redirects&titles=Template:NoteTA|Template:NoteTA-lite|Template:Lan&rdlimit=max&format=json
```

### 2.6 report.ts — 报告生成器

**职责**：将检测结果输出为静态 HTML 报告。

复用 lint-wiki-dumps 的报告架构：

- 数据以 JS 文件形式输出：`globalThis.data = [...]`
- 报告页面通过 `<script>` 标签加载数据，客户端渲染表格

#### 报告页面结构

```
reports/
├── index.html          # 首页：错误类型汇总表
├── type.html           # 类型页：某错误类型下的所有页面
├── article.html        # 页面页：单个页面的所有错误详情
├── reports.css          # 样式（基于 lint-wiki-dumps）
├── data/
│   └── zh/
│       ├── index.js     # 汇总数据
│       ├── hans-has-hant-0.js  # 按类型分批
│       └── pages/
│           └── {hash}.js       # 按页面
└── dist/
    ├── index.js
    ├── type.js
    └── article.js
```

### 2.7 main.ts — 程序入口

```typescript
async function main() {
  // 1. 加载字符集
  const charsets = loadCharsets(dictDir);
  
  // 2. 查询模板重定向
  const templateNames = await fetchTemplateRedirects();
  
  // 3. 扫描 dump
  const errors = await scan(dumpFile, charsets, templateNames);
  
  // 4. 生成报告
  generateReport(errors);
}
```

## 3. 数据流

```
XML Dump ──bz2解压──▶ XML Stream ──SAX解析──▶ Page { title, ns, text }
                                                      │
                                              ┌───────▼────────┐
                                              │  extractRules()  │
                                              │  从 wikitext 中  │
                                              │  提取转换规则     │
                                              └───────┬────────┘
                                                      │
                                              ┌───────▼────────┐
                                              │  checkRule()     │
                                              │  逐字符检测      │
                                              │  繁简错误        │
                                              └───────┬────────┘
                                                      │
                                              ┌───────▼────────┐
                                              │  ConvError[]     │──▶ report.ts
                                              └────────────────┘
```

## 4. 关键实现细节

### 4.1 `-{ ... }-` 解析的边界情况

1. **嵌套**：`-{zh-cn:-{zh-cn:内层}-;zh-tw:外层}-` — 需要正确处理嵌套深度
2. **不转换**：`-{纯文本，没有冒号}-` — 无 `:` 且无 `;` 时跳过
3. **显示选择**：`-{zh;zh-hans|文本}-` — 旗标位置是变体代码列表时跳过
4. **末尾分号**：可选的，`zh-cn:X;zh-tw:Y` 和 `zh-cn:X;zh-tw:Y;` 都有效
5. **空白处理**：code 和文本前后的空白应 trim

### 4.2 模板参数解析的边界情况

1. **嵌套模板**：`| 1 = zh-cn:{{某模板}};zh-tw:繁` — 参数中可能有嵌套的 `{{...}}`
2. **wiki 链接**：`| 1 = zh-cn:[[链接|显示]];zh-tw:繁` — 参数中可能有 `[[...|...]]`
3. **HTML 注释**：参数中可能有 `<!-- ... -->` 
4. **换行**：参数值可以跨多行

### 4.3 繁简同形字处理

OpenCC 中部分字同时出现在 ST 和 TS 中，因为它们有多个映射：

- `万\t萬 万`（ST）：万→萬 或 万→万，说明"万"在简体中合法
- `萬\t万`（TS）：萬→万，说明"萬"是纯繁体字

**策略**：如果一个字作为 ST 的 key，其 value 中包含自身，则它不是"纯简体字"，从 `hansChars` 中排除。同理对 TS。

### 4.4 性能优化

- 字符集使用 `Set<string>` 的 `has()` 方法，O(1) 查找
- wikitext 中大量页面不含转换规则，可先用 `indexOf('-{')` 和 `indexOf('{{')` 快速过滤
- 模板名匹配使用预编译的正则

## 5. 依赖列表

| 包名 | 版本 | 用途 |
|------|------|------|
| `unbzip2-stream` | ^1.4.3 | 流式 bz2 解压 |
| `xml-stream` | ^0.4.5 | SAX 风格 XML 流式解析 |
| `typescript` | ^5.x | TypeScript 编译 |
| `esbuild` | ^0.x | 前端 JS 打包 |
| `@types/node` | ^20.x | Node.js 类型 |
| `@types/unbzip2-stream` | ^1.4.3 | 类型声明 |

## 6. 脚本与配置

### scan.sh

```bash
#!/bin/bash
# 下载 dump + 扫描 + 生成报告
bash download.sh zh "$1"
node dist/main.js zh "$1"
```

### scan-toolforge.sh

```bash
#!/bin/bash
# Toolforge 模式，直接读取 NFS 路径
path="/public/dumps/public/zhwiki/latest"
node dist/main.js zh "$path/zhwiki-latest-pages-articles.xml.bz2"
```

### tsconfig.json

```json
{
  "include": ["src/*.ts"],
  "compilerOptions": {
    "target": "ES2024",
    "module": "NodeNext",
    "rootDir": "src",
    "outDir": "dist",
    "strict": true,
    "skipLibCheck": true
  }
}
```

## 7. 未来扩展

1. **公共转换组**：解析 `Module:CGroup` 子页面中的规则
2. **并行处理**：参考 lint-wiki-dumps 的 `parallel.ts`，使用 cluster 处理多分片 dump
3. **增量更新**：记录上次扫描的时间戳，跳过未修改的页面
4. **数据库模式**：将结果写入 MariaDB（Toolforge 提供），支持 PexBot 等工具读取
5. **异体字检测**：使用 `HKVariants.txt` 和 `TWVariants.txt` 检测地区异体字错误
