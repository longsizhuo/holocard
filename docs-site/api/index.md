---
title: 分层闪卡与遮罩 API 参考
description: 从申请 API 密钥和提交图片开始，了解如何查询任务、获取卡片清单与各层图像、为平面卡生成不重叠的遮罩，并在网页中用播放器展示结果。接口参考还列出请求与响应示例、配额、错误码和结果文件的保留时间。
---

# HoloCard API

HoloCard API 将照片处理为分层全息卡片，返回卡片清单（manifest）与各层图像；配合 [`@holocard/player`](/player/) 可在任意网页中渲染。

## 快速开始

调用流程分为四步：

1. 获取 API Key；
2. 提交图片；
3. 轮询任务状态，完成后下载结果文件；
4. 使用播放器在网页中展示。

```bash
# 1. 提交图片（将 photo.jpg 替换为本地图片路径；PNG 图片请将 Content-Type 设为 image/png）
curl -X POST https://holocard.longsizhuo.com/v1/cards \
  -H "Authorization: Bearer hc_xxx" \
  -H "Content-Type: image/jpeg" --data-binary @photo.jpg
# 响应：202 {"id":"3f1c…","status":"queued","position":1,"url":"…"}

# 2. 查询任务状态（建议间隔数秒轮询；status 为 done 时返回清单及文件下载地址）
curl https://holocard.longsizhuo.com/v1/cards/3f1c… -H "Authorization: Bearer hc_xxx"

# 3. 下载结果文件（清单及各层图像，同样需要携带 API Key）
curl -O https://holocard.longsizhuo.com/v1/cards/3f1c…/files/manifest.json -H "Authorization: Bearer hc_xxx"
curl -O https://holocard.longsizhuo.com/v1/cards/3f1c…/files/layer-0.webp -H "Authorization: Bearer hc_xxx"
```

单张图片的处理时间通常为 30–60 秒，排队时会相应延长。**结果文件将在提交 24 小时后删除**，请及时下载并自行保存。

## 获取 API Key

1. 访问 [HoloCard](https://holocard.longsizhuo.com/?lang=zh)，点击右上角「登录」，使用 involutionhell 账号登录（可通过 GitHub 注册）。
2. 点击右上角头像进入个人中心，在「对外接口（API）」中点击「申请 API key」。
3. API Key 以 `hc_` 开头，仅在创建时显示一次，请妥善保存；如遗失，可直接再申请一个，并吊销不再使用的。

每个账号同一时间最多持有 10 个有效的 API Key，共用同一份额度；吊销后立即失效。请求时在请求头中携带：

```http
Authorization: Bearer hc_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
```

::: warning 安全提示
API Key 代表账号身份，请仅在服务端使用，切勿写入前端代码或提交至公开代码仓库。
:::

## 接口

基础地址为 `https://holocard.longsizhuo.com`，响应格式为 JSON。请求失败时返回：

```json
{ "error": "错误说明", "code": "错误类型" }
```

### `POST /v1/cards` 提交图片

请求体为图片的二进制内容（非表单），`Content-Type` 为图片的 MIME 类型。支持 JPEG、PNG、WebP、AVIF、HEIC，大小不超过 16 MB。服务端会移除 EXIF 信息，并按拍摄方向校正图片。

成功时返回 `202 Accepted`：

```json
{ "id": "3f1c…", "status": "queued", "position": 1, "url": "https://holocard.longsizhuo.com/v1/cards/3f1c…" }
```

### `GET /v1/cards/{id}` 查询任务状态与结果

| 字段 | 说明 |
|---|---|
| `status` | 任务状态：`queued`（排队中）、`running`（处理中）、`done`（已完成）、`failed`（失败） |
| `position` | 排队位置（含当前任务） |
| `eta` | 预计剩余时间（秒），仅在排队或处理中返回 |
| `expiresAt` | 结果文件的删除时间 |
| `manifest` | 卡片清单，仅在已完成时返回，格式见[文件格式](/format/) |
| `files` | 文件名到下载地址的映射，仅在已完成时返回 |
| `error.code` | 失败原因，仅在失败时返回：`nsfw_rejected`（图片含裸露内容）、`moderation_unavailable`（内容检测暂不可用）、`processing_failed`（处理失败） |

### `GET /v1/cards/{id}/files/{name}` 下载文件

可下载的文件包括 `manifest.json`、各层图像 `layer-N.webp`（早期生成的卡片为 `.png`）以及去除 EXIF 的原图，文件名以响应中的 `files` 字段为准。

### `DELETE /v1/cards/{id}` 删除卡片

立即删除该卡片的全部文件，返回 `{"deleted": true}`；排队中的任务将一并取消。

### 注意事项

- 卡片仅对提交它的 API Key 可见；访问其他 Key 的卡片、已删除或已过期的卡片均返回 `404`。
- 通过 API 生成的卡片不会在网站上公开展示，也无法在网站上分享或导出。
- 结果交付前会进行裸露内容检测，完全裸露的图片将被拒绝（`nsfw_rejected`）。
- 网站用户的任务优先处理，API 任务在其后排队。

## 卡面遮罩

把一张做好的平面卡图拆成六张互不重叠的遮罩，用于给卡面不同区域套用不同的箔面效果（与网站的[卡面遮罩](https://holocard.longsizhuo.com/masks?lang=zh)相同）。鉴权、图片要求和 24 小时后删除的规则与上文相同。

```bash
curl -X POST https://holocard.longsizhuo.com/v1/masks \
  -H "Authorization: Bearer hc_xxx" \
  -H "Content-Type: image/png" --data-binary @card.png
# 响应：202 {"id":"9b2e…","status":"queued","url":"…"}

curl https://holocard.longsizhuo.com/v1/masks/9b2e… -H "Authorization: Bearer hc_xxx"
curl -O https://holocard.longsizhuo.com/v1/masks/9b2e…/files/character.png -H "Authorization: Bearer hc_xxx"
```

单张通常需要 20–40 秒。

### `POST /v1/masks` 提交卡图

请求体与 `POST /v1/cards` 相同。卡图长边超过 1400 像素时会按比例缩小，遮罩与缩小后的卡图同尺寸。成功时返回 `202 Accepted`：`{ "id", "status": "queued", "url" }`。

### `GET /v1/masks/{id}` 查询状态与结果

| 字段 | 说明 |
|---|---|
| `status` | `queued`、`running`、`done`、`failed` |
| `width`、`height` | 遮罩尺寸（像素），仅在已完成时返回 |
| `window` | 画框位置 `{x, y, w, h}`，按宽高归一化到 0–1；全图卡为 `null` |
| `panel` | 全图卡的内板位置，格式同 `window`；有画框的卡为 `null` |
| `lines` | 每行文字的位置和角色（`name`、`hp`、`body`、`footer`、`art`） |
| `effectsSource` | 特效遮罩的来源：`model` 为识别模型得出，`rules` 为识别服务不可用、按规则得出 |
| `files` | 文件名到下载地址的映射，仅在已完成时返回 |
| `error.code` | 失败时为 `processing_failed` |

服务重启时，未完成的任务会丢失，之后查询返回 `404 masks_not_found`，重新提交即可。

### `GET /v1/masks/{id}/files/{name}.png` 下载遮罩

| 文件 | 内容 |
|---|---|
| `card.png` | 缩放后的卡图 |
| `border.png` | 卡边 |
| `frame.png` | 框架 |
| `text.png` | 文字 |
| `character.png` | 主角 |
| `effects.png` | 特效：画中的光带、光晕、魔法阵、火焰、闪电、闪光点，以及主角轮廓内侧一圈 |
| `background.png` | 背景 |
| `labels.png` | 分区总览，每个像素按所属区域上色 |

遮罩为灰度加 alpha 的 PNG，两个通道取值相同，可直接用作 CSS 的 `mask-image`。六张遮罩互不重叠，合起来覆盖整张卡。

遮罩任务不计入 24 小时配额。所有 Key 的遮罩任务全站同时最多处理 2 个，排满时返回 `503 queue_full`，请稍后重试；提交频率限制与卡片相同。

## 配额与错误码

| 状态码 | code | 说明 |
|---|---|---|
| 401 | — | 未提供 API Key，或 Key 无效、已吊销 |
| 404 | `card_not_found` / `masks_not_found` / `file_not_found` | 卡片或遮罩不存在、不属于当前 Key，或已删除、已过期 |
| 413 | `too_large` | 图片超过 16 MB |
| 415 | `unsupported_image` | 无法识别的图片格式 |
| 429 | `quota_exceeded` | 超出 24 小时配额：个人申请的 Key 每个账号 20 张，账号下所有 Key 合计（吊销后重新申请不重置） |
| 429 | `too_many_in_flight` | 单个 Key 同时处于上传、排队或处理中的任务不超过 3 个 |
| 429 | `rate_limited` | 10 分钟内提交次数超过 30 次 |
| 503 | `api_daily_limit` / `queue_full` / `busy` | API 当日总量已用尽，或当前排队任务过多，请稍后重试 |
| 503 | `cardmask_unavailable` | 服务端未安装卡面遮罩所需的模型 |
| 507 | `disk_full` | 服务器存储空间不足，请稍后重试 |

如需更高配额，请联系站长。
