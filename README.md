# Session search（@weipc2026/plugin-session-search）

给 DSH 右侧栏加一个「会话搜索」标签：输入关键词，检索所有会话的消息全文，命中按会话分组列出并高亮关键词，点一条结果直接跳到对应会话。

插件不自建索引，检索走宿主自己的会话索引（`@deepseek-ai/dsh-session-query-sqlite`），所以结果与 DSH 内置的会话检索一致。

## 功能

- 右侧栏标签「会话搜索」，以及开始页空面板里的「会话搜索」卡片，两个入口。
- 输入关键词回车即检索，支持「全部会话」范围，结果按会话分组，每条显示会话标题、命中时间与带高亮的片段。
- 点结果直接打开该会话并定位到对应位置。
- 界面文案随 DSH 语言切换（中文 / 英文）。

## 安装

在 DSH 插件管理器里点击「添加插件」，输入本包名：

```
@weipc2026/plugin-session-search
```

或直接安装本仓库目录：

```
dsh plugin install link:<本仓库本地路径>
```

安装后重启 DSH，右侧栏即出现「会话搜索」标签。

## 必读：宿主默认关闭全文索引

DSH 出厂配置把会话全文索引关掉了（`session-query-sqlite` 的 `openAt: never`，`:memory:`）。此时面板能打开、能提交，但会直接报：

```
session search is disabled: this deployment configures the session-query index with openAt "never"
```

这是宿主侧的开关，不是插件的问题。要在 profile 的 `cordis.patch.yml` 里补一层覆盖，把索引打开并给一个持久路径：

```yaml
- id: session-query-sqlite
  name: '@deepseek-ai/dsh-session-query-sqlite'
  config:
    path: !!js dshHomePath('session-search.db')
    openAt: first-search
```

注意 `config` 是整体替换、不做深合并，覆盖时要把字段写全。`openAt` 可选 `first-search`（首次检索时建索引，推荐）或 `startup`；`path` 指向专用派生索引文件，不要指向会话持久化库。改完重启 DSH。

## 检索能力的边界

索引使用 SQLite 的 `unicode61` 分词器，匹配的是词与短语，**不做任意子串匹配**：搜 `AI` 不会命中 `BRAID`。中文同样受分词限制，较长的中文短语可能搜不到，建议用短词或连续词组。

## 实现

- `index.js` 是 Host 半边空壳（`apply()` 无逻辑），全部工作在浏览器半边，无构建步骤。
- `client.js` 以 `window.__ModuleLoader__.load({ id, factory })` 形态加载，向右侧栏注册原生标签，并向 `dsh-better-sidebar` 注册同名标签作为兜底。
- 检索通过 `sessions.search(term, signal)` 走宿主 Remote，结果按会话聚合后在面板内渲染。
- 文案走客户端 locale 服务，zh/en 两套字典随语言切换。
- `ctx.inject(['服务名'], scope => ...)` 分座位注入，服务未就绪时静默等待，不做 `ctx.get()` 硬取。

## 文件

- `package.json` — bundle 声明（patch + web 客户端注入）
- `cordis.patch.yml` — 向 profile 插入本插件行
- `index.js` — Host 半边
- `client.js` — 浏览器半边（ModuleLoader 形态，无需构建）
- `locale/zh.json`、`locale/en.json` — 管理页标题与说明
- `icon.svg` — 管理页图标
- `docs/DETAIL.md`、`docs/DETAIL.zh.md`、`docs/preview.svg` — 详情页文档

## 许可

MIT
