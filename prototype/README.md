# 诊断层原型（基于 crawlie）

定位：crawlie 负责采集和通用规则，这里负责把 crawlie 的 JSON 输出变成**中文、结论先行**的诊断报告。

## 用法

```bash
# 1. 用 crawlie 跑页面，拿 JSON
npx -y crawlie audit "https://www.yami.com/us/en/collections/k-beauty" --format json -o crawlie.json -q

# 2. 生成中文诊断报告
node prototype/diagnose.mjs crawlie.json report.md
```

## 当前策略

- 主报告分三层：**结论** → **需要关注**（按根因合并，每条带证据和修法）→ **已通过**
- 低优先提示折叠不展示：安全响应头、图片 alt/尺寸、通用 GEO/Agent 建议、可读性等
- 失效外链会二次复核，只把确认 404/410/5xx 的报出来；抓取失败但无法确认的按反爬/网络问题忽略
- 软 404 会把 `noindex` / `canonical` / 无 H1 合并成一条诊断
- `schema-missing-recommended` 按类型合并成一条，不再平铺 100+ 条

## 与 crawlie 的边界

- crawlie 现有规则覆盖：TDK、H1、canonical、robots、重定向、坏链、结构化数据必填/推荐字段、渲染差异等
- crawlie 不覆盖、后续要补的：变种 URL（utm/track/sort）一致性、第 2 页对比、JSON-LD 字段级校验（@context / track 参数 / offers url）、Yami 商品卡片 SSR、UA 分流
