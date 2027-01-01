# 小黑窝通行证 · 双向 SSO 接入

更新日期：2027-01-02 · 适用站点：huiguan.iridescently.cn（西木会馆）
通行证站点 ID：`site_1797711426225`（西木会馆）

## 一、这次接入了什么

会馆原有三套身份：站内账号（主）、USSO OAuth（暂停）、`hx_sso` 跨站共享会话。这次在不改这三套的前提下，把小黑窝通行证接成第四个来源，方向是双向的：

| 方向 | 入口 | 行为 |
|---|---|---|
| 正向（小黑窝 → 会馆） | 登录弹窗「用小黑窝通行证登录」→ `/api/yaoling/start` | 跳通行证，登录后带 `sso_ticket` 回到 `/api/yaoling/callback`，换身份、建映射账号、签会话 |
| 反向（会馆 → 小黑窝） | 通行证登录页「站点账号」→ `POST /api/yaoling/identity/verify` | 校验账号密码后回签名资料，通行证侧建带前缀的独立账号 |

涉及文件：

| 文件 | 作用 |
|---|---|
| `apps/huiguan/yaoling_sso.py` | 新增，全部 SSO 逻辑（票据换取、签名、映射账号、两个 handler） |
| `apps/huiguan/server_huiguan.py` | 接入三处：`import yaoling_sso`、`init_user_db()` 建 `yaoling_links` 表、`do_GET` / `do_POST` 各一条路由 |
| `apps/huiguan/index.html` | 登录弹窗加「用小黑窝通行证登录」入口 |

## 二、上线需要配的东西

### 1. 会馆侧环境变量（启动 server_huiguan.py 之前）

    YAOLING_SITE_ID=site_1797711426225
    YAOLING_SITE_SECRET=<小黑窝后台给本站设的密钥>
    YAOLING_BASE=https://xiaoheiwo.cn          # 默认值，一般不用改
    YAOLING_AUTO_REGISTER=1                    # 首次通行证登录自动建映射账号
    # YAOLING_CALLBACK=https://huiguan.iridescently.cn/api/yaoling/callback   # 反代改写 Host 时才需要

`YAOLING_SITE_ID` 没配时，三个接口都返回 503「本站尚未接入小黑窝通行证」，不会半死不活地报错。

### 2. 小黑窝侧站点配置（yaoling-sites.json，管理员）

| 字段 | 值 | 说明 |
|---|---|---|
| `identityLogin` | `true` | 打开「站点账号登录小黑窝」 |
| `identityVerifyUrl` | `https://huiguan.iridescently.cn/api/yaoling/identity/verify` | 必须 HTTPS |
| `identitySecret` | 与会馆同一个密钥 | 双向共用，反向登录验签也用它 |
| `identityRequireSign` | `true` | 建议打开：通行证强制校验本站回包签名 |

正向登录不需要额外配置，`approved = true` 即可跳转；用户撤销授权走通行证账号页的「授权与登录」。

## 三、协议细节

### 正向：票据换身份

    GET  https://xiaoheiwo.cn/api/yaoLing/sso/launch?site=<站点id>&redirect=<回调>
    302  <回调>?sso_ticket=<一次性票据>      # 未登录先跳通行证登录页，登录后继续回跳
    POST https://xiaoheiwo.cn/api/yaoLing/verify  {"site":"<站点id>","ticket":"<票据>"}
    200  {"success":true,"siteToken":"...","user":{"username":"...","nickname":"...","avatar":"...","id":"..."}}
    GET  https://xiaoheiwo.cn/api/yaoLing/sso/me?siteToken=...&site=<站点id>   # 30 分钟内可重复拉资料

票据一次性、2 分钟有效；回调地址只接受已入驻站点的主机，防开放重定向。

首次授权会先跳到小黑窝的授权确认页（列出站点名、将获取的昵称 / 头像 / 用户 ID，并注明不会同步邮箱与私信），用户点「允许」才发票据，点「取消」回跳带 `sso_denied=1`。授权记录存在通行证侧 `user.siteGrants`，同一站点之后不再询问，可在「账号中心 · 授权与登录」撤销。

### 反向：签名核身

请求头与 body 二选一，建议都带：

    X-Yaoling-Site       站点 id
    X-Yaoling-Timestamp  毫秒时间戳
    X-Yaoling-Nonce      一次性随机串
    X-Yaoling-Signature  HMAC-SHA256(secret, "site\n用户名小写\ntimestamp\nnonce") 十六进制

回包必须原样带回 `timestamp`、`nonce`；开了 `identityRequireSign` 的站点还要带 `signature`，算法同上。会馆侧已实现：±5 分钟时间窗、nonce 5 分钟内不可复用、30 次/10 分钟失败限流、账号状态校验。

## 四、账号怎么落

- 首次通行证登录：按 `xhw_<通行证用户名>` 建一个本地账号（16 字符上限、重名自动加序号），昵称取通行证昵称，随机密码占位。
- 映射关系存在 `yaoling_links`（通行证 uid ↔ 本地 uid），同一通行证账号反复登录始终落到同一个本地账号。
- 会话 `kind` 仍是 `local`，所以角色卡、身份体系、管理后台、`hx_sso` 全部照旧可用，不需要新增分支。
- 反向登录用**本地账号密码**，站内老用户不用另建账号就能通。

## 五、给站长的几条建议

1. **先开正向、再开反向**。正向只涉及跳转与票据，风险低；反向要校验账号密码，建议先在测试环境用 curl 打一遍 `identity/verify` 再上。
2. **密钥只放环境变量**，别写进仓库。`server_huiguan.py` 里不要再出现明文 secret。
3. **打开 `identityRequireSign`**。通行证侧默认只记 `site_login_unsigned` 审计不拦截；打开后回包没签名直接拒绝，能挡住 DNS 被劫持后伪造的成功响应。
4. **降级提前铺好**。通行证不可用时用户仍能用站内账号密码登录，这是现有主路径，不用改；反过来，通行证账号首次进来建议在账户页设一个站内密码，避免某天跳不过去就登不进来。
5. **权限隔离**。`xhw_*` 账号默认是普通用户（`role='user'`），不要批量提管理员；通行证侧也已把外部映射账号排除在管理员判定之外。
6. **隐私最小化**。正向只取昵称、头像、用户 ID；反向只回这三个字段，邮箱、手机号、私信不要出站。
7. **审计**。站点侧建议记录每次 `identity/verify` 的成功/失败与 IP（会馆已有 `record_login` / `login_failed`），出问题能回溯到具体来源站。
