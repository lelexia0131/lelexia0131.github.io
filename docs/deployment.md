# 前端和资源服务

本地按 [README](../README.md) 启动 Worker，使用 `npm run preview` 检查构建。Wrangler 的本地 D1 和 R2 与线上数据隔离。

[现有工作流](../.github/workflows/deploy.yml) 在推送到 `main` 或手动触发时使用 Node.js 24 构建，将 `dist/` 交给 GitHub Pages。保留 Vite 的根路径和 HashRouter，无需配置服务端路由。

前端构建不会部署 Worker 或上传资料。正式绑定保存在单独的 `wrangler.production.jsonc` 中，由 Git 忽略。换机器时，复制[本地配置](../wrangler.jsonc)并填入现有 D1、私有 R2 和 Worker 自定义域名配置，关闭默认子域和版本预览地址。Worker 代码变化时，使用 `npx wrangler deploy --config wrangler.production.jsonc` 单独发布。

生产库使用[数据库结构](../worker/schema.sql)。更新资料前先审核公开范围，按照[本地导入逻辑](../worker/seed.mjs)将普通 PDF 和只读预览页写入对应对象键，并同步目录。不要直接上传整个资料目录、个人文档、源码或压缩包，也不要迁移本地测试计数。上线前验证个人原件与下载接口均拒绝访问，单页预览和普通试卷的下载可用。

将 Worker 的公开 HTTPS 源地址配置在 GitHub Actions 仓库变量 `VITE_API_ORIGIN` 中，不附加 `/api`。这个地址会进入前端构建，不能放入密钥。没有配置该变量时，线上静态页面仍可浏览，资料和统计不会请求本地接口。

发布前检查首页标题与分享信息、浅深色主题、作品详情刷新、资源筛选、旧文章跳转和 404。核对 `dist/` 里的文件和[隐私检查清单](../README.md#发布前隐私检查)，确保不含测试资料或验收截图。
