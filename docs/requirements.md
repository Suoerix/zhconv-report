# zhconv-report 需求规格

## 1. 项目目标

为中文维基百科生成字词转换规则的繁简字体错误报告。扫描 XML Dumps 中所有条目空间（ns=0）页面的字词转换规则，检测其中存在的繁简字体错误，并输出结构化的报告。

## 2. 功能需求

### 2.1 转换规则提取

从 wikitext 源码中提取以下来源的转换规则：

#### 2.1.1 行内转换语法 `-{ ... }-`

- 支持嵌套的 `-{ ... }-` 语法
- 识别旗标（H, A, T, D, -）并正确关联
- 提取一般（多向）转换规则中各变体 code 及其文本值
- 提取单向转换规则中的源文本、目标变体 code 及其文本值
- 识别并跳过"不转换"形式：`-{不含冒号和分号的纯文本}-`
- 识别并跳过"显示模式选择"形式：`-{zh;zh-hans;zh-hant|文本}-`

#### 2.1.2 NoteTA / NoteTA-lite 模板

- 提取数字参数（1, 2, 3, ...）中的多向/单向转换规则
- 提取 T 参数中的标题转换规则
- 忽略 G 参数（公共转换组，不在本阶段处理）
- 支持模板名称的大小写变体和重定向（通过 API 查询）

#### 2.1.3 Lan 模板

- 提取 zh、zh-hans、zh-hant、zh-cn、zh-tw、zh-hk、zh-mo、zh-sg、zh-my 参数
- 视为一般（多向）转换规则处理
- 支持模板名称的重定向

### 2.2 模板重定向发现

- 每次运行时，通过 MediaWiki API 查询以下模板的重定向列表：
  - `Template:NoteTA`
  - `Template:NoteTA-lite`（若存在）
  - `Template:Lan`
- API 端点：`https://zh.wikipedia.org/w/api.php`
- 使用 `action=query&prop=redirects&titles=Template:NoteTA|Template:NoteTA-lite|Template:Lan` 等查询

### 2.3 繁简字体错误检测

#### 2.3.1 字符集构建

基于 OpenCC 词典的 **字符级** 映射文件构建判定字符集：

- **繁体字符集**：`TSCharacters.txt` 中所有 key（左列），这些字在简体变体规则中不应出现
- **简体字符集**：`STCharacters.txt` 中所有 key（左列），这些字在繁体变体规则中不应出现
- **排除集（繁简同形字）**：同时出现在 ST 和 TS key 中的字符应小心处理
  - 如果一个字作为 STCharacters 的 key，其值列表中包含自身（如 `万\t萬 万`），说明该字在简体中也有效
  - 如果一个字作为 TSCharacters 的 key，其值列表中包含自身（如 `乾\t干 乾`），说明该字在繁体中也有效
- **异体字集**（可选阶段）：`HKVariants.txt` 和 `TWVariants.txt` 的映射

#### 2.3.2 检测规则

对每条提取到的转换规则中的各变体文本进行逐字符扫描：

| 变体 code | 期望字体 | 错误条件 |
|-----------|---------|---------|
| zh-hans | 简体 | 包含繁体字符集中的字 |
| zh-cn | 简体 | 包含繁体字符集中的字 |
| zh-sg | 简体 | 包含繁体字符集中的字 |
| zh-my | 简体 | 包含繁体字符集中的字 |
| zh-hant | 繁体 | 包含简体字符集中的字 |
| zh-tw | 繁体 | 包含简体字符集中的字 |
| zh-hk | 繁体 | 包含简体字符集中的字 |
| zh-mo | 繁体 | 包含简体字符集中的字 |
| zh | 不检测 | — |

#### 2.3.3 错误分类维度

报告应支持按以下维度分类展示：

1. **按错误类型**
   - `hans-has-hant`: 简体变体规则中出现繁体字
   - `hant-has-hans`: 繁体变体规则中出现简体字

2. **按来源类型**
   - 行内转换 (`inline`)
   - NoteTA/NoteTA-lite 模板 (`noteta`)
   - Lan 模板 (`lan`)

3. **按页面**：每个页面独立报告

### 2.4 报告生成

#### 2.4.1 报告内容

每条错误记录包含：

| 字段 | 说明 |
|------|------|
| `page` | 页面标题 |
| `source` | 规则来源（inline / noteta / lan） |
| `errorType` | 错误类型（hans-has-hant / hant-has-hans） |
| `variantCode` | 出错的变体代码（如 zh-hans） |
| `text` | 出错的文本内容 |
| `chars` | 具体出错的字符列表 |
| `line` | wikitext 中的行号（1-indexed） |
| `col` | wikitext 中的列号（1-indexed） |
| `excerpt` | 转换规则原文摘录（截断至合理长度） |

#### 2.4.2 输出格式

- **静态 HTML 报告**：复用 lint-wiki-dumps 的报告样式和结构
  - 首页：错误类型汇总
  - 类型页：按错误类型列出涉及的页面
  - 页面页：单个页面的所有错误详情

- **JSON 数据**：结构化的中间数据，方便后续处理

### 2.5 数据源

- **XML Dumps**：`https://dumps.wikimedia.org/zhwiki/latest/zhwiki-latest-pages-articles*.xml.bz2`
- **Toolforge 路径**：`/public/dumps/public/zhwiki/latest/`
- 仅扫描条目空间 (ns=0)，content model 为 wikitext 的页面

## 3. 非功能需求

### 3.1 性能

- 支持流式处理，内存占用可控（不将整个 dump 加载到内存）
- 中文维基百科约 130 万条目，应在合理时间内完成（参考 lint-wiki-dumps 的处理速度）
- 考虑未来支持并行处理（多分片 dump 文件时使用 cluster）

### 3.2 部署

- 目标运行环境为 Wikimedia Toolforge
- Toolforge 使用 Kubernetes，Node.js 可用
- 不依赖 C++ 原生编译的包（如不依赖 OpenCC npm 包，直接使用 TXT 词典）

### 3.3 可维护性

- TypeScript 全量类型安全
- 模块化设计，各组件职责单一
- 词典数据与代码分离

## 4. 范围外（本阶段不实现）

- 公共转换组（`Module:CGroup` 子页面）的解析
- 词组级繁简检测（仅做字符级）
- 自动修复功能
- 数据库持久化（先使用文件系统存储）
- 增量更新（每次全量扫描）
