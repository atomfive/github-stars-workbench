# GitHub 星标项目检索工作台

一个静态网页工作台，用于检索和管理 GitHub 账号 `atomfive` 的 175 个星标项目。

## 功能

- 左侧两级分类树 + 右侧项目卡片列表
- 搜索：名称、标签、中文简介（空格分词，多词同时命中）
- 标签双来源：GitHub Topics（绿色）+ 本地标签（蓝色），点击可筛选
- 管理模式：编辑中文简介、指定分类、添加本地标签
- 近 7 天新 star 显示 `NEW` 标记
- 本地数据（分类树、标签、简介修正）支持导入/导出 JSON 备份
- 跟随系统深色/浅色主题

## 数据更新

`data/stars.json` 由 GitHub Actions 每天北京时间 08:00 自动更新（也可在 Actions 页面手动触发）。

更新逻辑：
1. 通过 GitHub API 抓取全部星标项目的元数据与 README
2. 按项目数字 `id` 与上一版比对
3. 仅对**新增项目**或**描述/topics 变化**的项目调用 DeepSeek `deepseek-flash` 重新生成中文简介
4. README 经清洗后截取前 8000 字符作为生成素材

## 配置

仓库需要配置 Secret：

- `DEEPSEEK_API_KEY` — DeepSeek API Key（用于生成中文简介）

路径：Settings → Secrets and variables → Actions → New repository secret

## 本地预览

在项目根目录启动任意静态文件服务器，例如：

```bash
python -m http.server 8000
```

然后访问 http://localhost:8000

## 数据结构

`data/stars.json` 字段：

| 字段 | 说明 |
|------|------|
| id | GitHub 仓库数字 ID（主键） |
| full_name | 完整仓库名 owner/repo |
| name | 仓库名 |
| html_url | GitHub 链接 |
| description | 原始英文描述 |
| description_zh | 生成的中文简介 |
| topics | GitHub Topics 数组 |
| stargazers_count | Star 数 |
| language | 主要语言 |
| starred_at | 加星时间 |
| readme_excerpt | README 清洗后摘录（生成素材） |
