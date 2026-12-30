# 前端和资源服务

本地按 [README](../README.md) 启动 Worker，使用 `npm run preview` 检查构建。Wrangler 的本地 D1 和 R2 与线上数据隔离。

[现有工作流](../.github/workflows/deploy.yml) 在推送到 `main` 或手动触发时使用 Node.js 24 构建，将 `dist/` 交给 GitHub Pages。保留 Vite 的根路径和 HashRouter，无需配置服务端路由。

前端构建不会部署 Worker 或上传资料。正式绑定保存在单独的 `wrangler.production.jsonc` 中，由 Git 忽略。换机器时，复制[本地配置](../wrangler.jsonc)并填入现有 D1、私有 R2 和 Worker 自定义域名配置，关闭默认子域和版本预览地址。Worker 代码变化时，使用 `npx wrangler deploy --config wrangler.production.jsonc` 单独发布。

生产库先应用[基础表](../worker/schema.sql)，再按顺序应用 [资源访问控制](../worker/resources.sql)、[站点内容](../worker/content.sql)、[管理会话](../worker/auth.sql)、[留言板](../worker/messages.sql) 和 [公告](../worker/announcements.sql)。已有库只需要补充缺失的结构。不要直接上传整个资料目录、个人文档、源码或压缩包，也不要迁移本地测试计数。上线前验证个人原件与下载接口均拒绝访问，单页预览和普通试卷的下载可用。

## 站主身份验证

仅在确认启用真实登录后，注册专用 GitHub App。仅用于验证用户身份，无需仓库写权限。使用 [GitHub 用户授权流程](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-a-user-access-token-for-a-github-app)。在 Worker 设置以下变量，敏感项用 Worker Secrets，禁止写入 `VITE_*` 或仓库。

- `ADMIN_ORIGIN` 为前端的完整 HTTPS 源地址，不含路径和末尾斜杠。前端和 Worker 应位于同一站点下的 HTTPS 子域。
- `ADMIN_CALLBACK_URL` 是 Worker 源地址加 `/api/admin/callback`，须与 GitHub 注册的回调完全相同。
- `ADMIN_GITHUB_ID` 是唯一允许登录的 GitHub 数字用户 ID，使用仓库所有者 ID 而非用户名或邮箱。另需 `GITHUB_CLIENT_ID`、`GITHUB_CLIENT_SECRET`。若未配置，管理请求会失败关闭。
- 登录后使用 8 小时有效的 HttpOnly 会话。退出会撤销数据库会话。模拟身份逻辑只存在于本机预览工具，绝不能将其部署为公网服务。

## 留言板和公告上线

### 本地验证

使用 Node.js 24，在项目根目录执行 `npm ci`、`npm test` 和 `npm run build`。构建包含前端和 Worker 的 TypeScript 检查。测试使用临时 Miniflare 数据库，模拟外部授权和验证响应。普通本地开发库用 `npm run migrate:local` 补表，此命令不导入课程文件。不要把本地测试数据复制到公网。

执行 `npm run preview:admin` 会单独构建前端，并在 127.0.0.1:4184 建立临时 D1 和 R2，不需要真实凭据。在一个标签页打开 [留言板](http://127.0.0.1:4184/#/guestbook)，另一个标签页打开 [后台](http://127.0.0.1:4184/#/admin) 走模拟站主登录。验证匿名和私密提交、通过与隐藏、站主回复、公告定时与重发。刷新访客页后核对公开内容、未读和横幅，退出登录后确认管理接口拒绝访问。停止预览后临时数据清空。

### 正式发布顺序

若 GitHub Pages 先于 Worker 上线，旧接口返回 404 时前台会隐藏留言板和公告铃铛，旧版后台概览也不会显示尚未支持的管理入口和统计。按以下步骤升级 D1 和 Worker 后刷新页面即可启用，无需重新发布已更新的前端。

1. 确认目标账号、D1 绑定和可用的备份或恢复点。已有四份基础表的生产库仅需以下两条[远程 D1 命令](https://developers.cloudflare.com/d1/cli-commands/#d1-execute)。其中 `DB` 是 `wrangler.production.jsonc` 中的 D1 绑定名。两个脚本只创建缺少的对象和初始化缺失的设置，重复执行不会重置数据。

   ```sh
   npx wrangler d1 execute DB --remote --config wrangler.production.jsonc --file worker/messages.sql
   npx wrangler d1 execute DB --remote --config wrangler.production.jsonc --file worker/announcements.sql
   ```

2. 保留原 GitHub、D1、R2 和用量监控配置。核对 `ADMIN_ORIGIN` 是实际访客前端的完整源地址。新功能没有必填的新变量。按需配置下方两项 Turnstile 参数。
3. 执行 `npx wrangler deploy --config wrangler.production.jsonc` 发布 Worker。先确认公开的 `GET /api/guestbook/settings`、`GET /api/messages`、`GET /api/announcements` 可用，新库的列表应为空。匿名请求 `/api/admin/messages` 和 `/api/admin/announcements` 应被拒绝。
4. 确认仓库变量 `VITE_API_ORIGIN` 指向该 Worker，经审核后使用现有 GitHub Pages 工作流发布前端。检查 `/#/guestbook` 直达、后台登录、站主设置和公告空状态。实际公告由站主按需发布。若需回退，先回退前端，再回退 Worker，保留新增表和记录。

### 可选的 Turnstile

在 Cloudflare Turnstile 创建适用于前端域名的站点，允许实际博客主机名。在 Worker 的变量与密钥中同时设置以下两项，保存并发布。也可以在私有生产配置的 `vars` 中保留公开站点键，使用 [Worker Secret](https://developers.cloudflare.com/workers/configuration/secrets/) 设置私钥。不要将私钥放入前端、Git 或构建日志。

| Worker 变量 | 用途 |
| --- | --- |
| `TURNSTILE_SITE_KEY` | 公开的站点键。浏览器从留言板设置读取，按需加载 [Turnstile 组件](https://developers.cloudflare.com/turnstile/get-started/client-side-rendering/)，操作名为 `guestbook` |
| `TURNSTILE_SECRET` | 仅限 Worker 的密钥。服务端调用 [Siteverify](https://developers.cloudflare.com/turnstile/get-started/server-side-validation/)，检查验证结果、主机名和操作名 |

两项均未配置时不加载组件，仍执行审核和限频。只设置一项、验证失败或超时都会拒绝新留言。启用后先确认站点键可读取、私钥未公开，再验证组件可完成挑战。若要关闭，请同时移除两项。隔离预览不连接真实验证服务。

### 数据与权限

- 公开列表、总数和点赞都基于 `public_messages` 视图，只接受已通过、未隐藏且非私密的留言。私密属性在提交后固定，单条或批量审核都不会改变它。私密留言不能置顶，其原有回复仅作为站主内部备注显示，不计入「已回复」。删除留言级联删除对应回复、备注和点赞。管理操作走 `/api/admin/` 的 GitHub 站主会话、来源和请求头校验。
- 默认冷却 30 秒，可设为 0–3600 秒。同一来源 5 分钟内不能重复提交相同正文，每分钟最多提交 10 条留言、发起 60 次点赞操作。使用加盐的 IP 摘要及正文摘要做限频，不向访客返回这些信息。每次写入限频记录时清理一小时前的记录，空闲期间不单独运行清理任务。共享出口的访客可能共用限额。
- 公告用 UTC Unix 秒保存。后台时间和今日留言按北京时间 UTC+8 计算。公开列表和详情共用 `active_announcements`，在发布时间起可读，到结束时间立即失效。无需 Cron。列表只传摘要，打开详情时重新检查有效性。路由切换按 30 秒节流，窗口获得焦点或打开面板按 5 秒节流。已打开页面按服务端时间差移除到期公告，新增或撤回内容在下次请求后同步。
- 留言和公告使用 `marked` 分词，React 按元素白名单渲染。危险链接、原始 HTML、脚本与远程图片不会作为可执行内容插入。不要在其他客户端直接把接口正文当 HTML 使用。

## 用量统计

Worker 通过 `CF_ACCOUNT_ID`、`CF_D1_ID`、`CF_R2_BUCKET` 定位账户和本站资源。`CF_ANALYTICS_TOKEN` 使用限定账户的 Account Analytics Read 令牌。账户容量优先取 R2 账户指标和 D1 数据库清单。没有完整清单时，用最近 24 小时内各标准存储桶或数据库的最新上报值求和，标为估算。本站桶单列文件大小，必要时最多调用 5 次列表请求核对。不要将 Wrangler 的登录令牌交给浏览器或 Worker。

可选的 `CF_BILLING_TOKEN` 作为独立的 Worker Secret 保存，权限仅为目标账户 Billing Read。该权限也能读取发票等资料。后台只请求[当前账期用量](https://developers.cloudflare.com/api/billing/usage/methods/get-v1/)，只汇总明确以 GB·月计量的 R2 标准存储记录，未返回记录时不会显示为零。原始账单、其他产品、账号和订阅标识不会发往前端。隔离预览的本地快照不使用账单令牌。

用量按[免费 D1 口径](https://developers.cloudflare.com/d1/platform/pricing/)、[D1 容量上限](https://developers.cloudflare.com/d1/platform/limits/)、[R2 Standard 定价](https://developers.cloudflare.com/r2/pricing/)和 [Workers 免费日额度](https://developers.cloudflare.com/workers/platform/limits/)提示。每日读写量与请求量以 UTC 零点为界。R2 操作按 UTC 自然月统计，实际账期可能不同。当前存储占用与按每日峰值平均计算的 GB·月不同。面板只用于提醒，不能替代 Cloudflare 账单。

将 Worker 的公开 HTTPS 源地址配置在 GitHub Actions 仓库变量 `VITE_API_ORIGIN` 中，不附加 `/api`。这个地址会进入前端构建，不能放入密钥。没有配置该变量时，线上静态页面仍可浏览，资料和统计不会请求本地接口。

发布前检查首页标题与分享信息、浅深色主题、作品详情刷新、资源筛选、旧文章跳转和 404。核对 `dist/` 里的文件和[隐私检查清单](../README.md#发布前隐私检查)，确保不含测试资料或验收截图。
