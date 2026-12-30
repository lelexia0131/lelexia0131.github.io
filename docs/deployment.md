# 前端和资源服务

本地按 [README](../README.md) 启动 Worker，使用 `npm run preview` 检查构建。Wrangler 的本地 D1 和 R2 与线上数据隔离。

[现有工作流](../.github/workflows/deploy.yml) 在推送到 `main` 或手动触发时使用 Node.js 24 构建，将 `dist/` 交给 GitHub Pages。保留 Vite 的根路径和 HashRouter，无需配置服务端路由。

前端构建不会部署 Worker 或上传资料。正式绑定保存在单独的 `wrangler.production.jsonc` 中，由 Git 忽略。换机器时，复制[本地配置](../wrangler.jsonc)并填入现有 D1、私有 R2 和 Worker 自定义域名配置，关闭默认子域和版本预览地址。Worker 代码变化时，使用 `npx wrangler deploy --config wrangler.production.jsonc` 单独发布。

生产库先应用[基础表](../worker/schema.sql)，再按顺序应用 [资源访问控制](../worker/resources.sql)、[站点内容](../worker/content.sql) 和 [管理会话](../worker/auth.sql)。已有库只需要补充缺失的结构。不要直接上传整个资料目录、个人文档、源码或压缩包，也不要迁移本地测试计数。上线前验证个人原件与下载接口均拒绝访问，单页预览和普通试卷的下载可用。

## 站主身份验证

仅在确认启用真实登录后，注册专用 GitHub App。仅用于验证用户身份，无需仓库写权限。使用 [GitHub 用户授权流程](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-a-user-access-token-for-a-github-app)。在 Worker 设置以下变量，敏感项用 Worker Secrets，禁止写入 `VITE_*` 或仓库。

- `ADMIN_ORIGIN` 为前端的完整 HTTPS 源地址，不含路径和末尾斜杠。前端和 Worker 应位于同一站点下的 HTTPS 子域。
- `ADMIN_CALLBACK_URL` 是 Worker 源地址加 `/api/admin/callback`，须与 GitHub 注册的回调完全相同。
- `ADMIN_GITHUB_ID` 是唯一允许登录的 GitHub 数字用户 ID，使用仓库所有者 ID 而非用户名或邮箱。另需 `GITHUB_CLIENT_ID`、`GITHUB_CLIENT_SECRET`。若未配置，管理请求会失败关闭。
- 登录后使用 8 小时有效的 HttpOnly 会话。退出会撤销数据库会话。模拟身份逻辑只存在于本机预览工具，绝不能将其部署为公网服务。

## 用量统计

Worker 通过 `CF_ACCOUNT_ID`、`CF_D1_ID`、`CF_R2_BUCKET` 定位账户和本站资源。`CF_ANALYTICS_TOKEN` 使用限定账户的 Account Analytics Read 令牌。账户容量优先取 R2 账户指标和 D1 数据库清单。没有完整清单时，用最近 24 小时内各标准存储桶或数据库的最新上报值求和，标为估算。本站桶单列文件大小，必要时最多调用 5 次列表请求核对。不要将 Wrangler 的登录令牌交给浏览器或 Worker。

可选的 `CF_BILLING_TOKEN` 作为独立的 Worker Secret 保存，权限仅为目标账户 Billing Read。该权限也能读取发票等资料。后台只请求[当前账期用量](https://developers.cloudflare.com/api/billing/usage/methods/get-v1/)，只汇总明确以 GB·月计量的 R2 标准存储记录，未返回记录时不会显示为零。原始账单、其他产品、账号和订阅标识不会发往前端。隔离预览的本地快照不使用账单令牌。

用量按[免费 D1 口径](https://developers.cloudflare.com/d1/platform/pricing/)、[D1 容量上限](https://developers.cloudflare.com/d1/platform/limits/)、[R2 Standard 定价](https://developers.cloudflare.com/r2/pricing/)和 [Workers 免费日额度](https://developers.cloudflare.com/workers/platform/limits/)提示。每日读写量与请求量以 UTC 零点为界。R2 操作按 UTC 自然月统计，实际账期可能不同。当前存储占用与按每日峰值平均计算的 GB·月不同。面板只用于提醒，不能替代 Cloudflare 账单。

将 Worker 的公开 HTTPS 源地址配置在 GitHub Actions 仓库变量 `VITE_API_ORIGIN` 中，不附加 `/api`。这个地址会进入前端构建，不能放入密钥。没有配置该变量时，线上静态页面仍可浏览，资料和统计不会请求本地接口。

发布前检查首页标题与分享信息、浅深色主题、作品详情刷新、资源筛选、旧文章跳转和 404。核对 `dist/` 里的文件和[隐私检查清单](../README.md#发布前隐私检查)，确保不含测试资料或验收截图。
