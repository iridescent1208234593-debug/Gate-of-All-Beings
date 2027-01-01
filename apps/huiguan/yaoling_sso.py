"""小黑窝通行证 · 双向 SSO

正向（小黑窝 → 会馆）
    /api/yaoling/start     跳到通行证登录，回跳带 sso_ticket
    /api/yaoling/callback  用 sso_ticket 换身份，落到本地映射账号并签会话

反向（会馆账号 → 小黑窝登录页「站点账号」）
    /api/yaoling/identity/verify  校验通行证发来的签名请求，回签名用户资料

环境变量
    YAOLING_BASE          通行证根地址，默认 https://xiaoheiwo.cn
    YAOLING_SITE_ID       本站在小黑窝后台的站点 id
    YAOLING_SITE_SECRET   站点密钥，反向登录验签用
    YAOLING_AUTO_REGISTER 首次通行证登录是否自动建本地映射账号，默认 1
    YAOLING_CALLBACK      回调地址覆盖（默认按请求 Host 拼）
"""

import hashlib
import hmac
import json
import os
import re
import secrets
import time
import urllib.parse
import urllib.request

BASE = (os.environ.get("YAOLING_BASE") or "https://xiaoheiwo.cn").rstrip("/")
# 服务端到服务端（换票、拉资料）可以走直连入口，避开 Cloudflare 回国两跳。
# 直连走的是 frp 公网节点，必须带原域名的 Host 头才会被转发到源站。
API_BASE = (os.environ.get("YAOLING_API_BASE") or BASE).rstrip("/")


def _api_host_header():
    explicit = (os.environ.get("YAOLING_API_HOST") or "").strip()
    if explicit:
        return explicit
    target = urllib.parse.urlsplit(API_BASE).hostname or ""
    if target and target.replace(".", "").isdigit():
        # API_BASE 是 IP：借用主域做 Host
        return urllib.parse.urlsplit(BASE).hostname or ""
    return ""
SITE_ID = (os.environ.get("YAOLING_SITE_ID") or "").strip()
SITE_SECRET = (os.environ.get("YAOLING_SITE_SECRET") or "").strip()
AUTO_REGISTER = (os.environ.get("YAOLING_AUTO_REGISTER") or "1") != "0"
CALLBACK_PATH = "/api/yaoling/callback"
TIME_WINDOW = 300

# 通行证挂了 Cloudflare，默认 Python UA 会被拦成 403，这里带正常浏览器标识
UA = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36 HuiguanSSO/1.0")

_nonce_cache = {}


def enabled():
    return bool(SITE_ID)


def _apply_host_header(req, url):
    """直连入口按 IP 访问时补回主域 Host，frp 才会转发到源站。"""
    if not url.startswith(API_BASE):
        return
    host_header = _api_host_header()
    if host_header:
        req.add_header("Host", host_header)


def _post_json(url, payload, timeout=8):
    data = json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(url, data=data, method="POST")
    req.add_header("Content-Type", "application/json")
    req.add_header("Accept", "application/json")
    req.add_header("User-Agent", UA)
    _apply_host_header(req, url)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except Exception as exc:
        print("[yaoling] 请求失败", url, exc)
        return None


def _get_json(url, timeout=8):
    req = urllib.request.Request(url)
    req.add_header("Accept", "application/json")
    req.add_header("User-Agent", UA)
    _apply_host_header(req, url)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except Exception as exc:
        print("[yaoling] 请求失败", url, exc)
        return None


def sign(site, username, timestamp, nonce):
    base = "\n".join([str(site), str(username).lower(), str(timestamp), str(nonce)])
    return hmac.new(SITE_SECRET.encode("utf-8"), base.encode("utf-8"), hashlib.sha256).hexdigest()


def _nonce_seen(nonce):
    now = time.time()
    for k, exp in list(_nonce_cache.items()):
        if exp < now:
            _nonce_cache.pop(k, None)
    if nonce in _nonce_cache:
        return True
    _nonce_cache[nonce] = now + TIME_WINDOW
    return False


def exchange_ticket(ticket):
    """拿 sso_ticket 换站点令牌和用户资料。"""
    if not (ticket and SITE_ID):
        return None
    data = _post_json(API_BASE + "/api/yaoLing/verify", {"site": SITE_ID, "ticket": ticket})
    if not data or not data.get("success"):
        print("[yaoling] 票据校验失败", data)
        return None
    token = data.get("siteToken") or data.get("token") or ""
    user = data.get("user") or {}
    if not user.get("username") and data.get("username"):
        # verify 也会把资料平铺在顶层
        user = {"username": data.get("username"), "nickname": data.get("nickname"),
                "avatar": data.get("avatar"), "id": data.get("userId") or data.get("uid")}
    if token and not user.get("username"):
        for _ in range(2):
            me = _get_json(API_BASE + "/api/yaoLing/sso/me?"
                           + urllib.parse.urlencode({"siteToken": token, "site": SITE_ID}))
            if me and me.get("success"):
                user = me.get("user") or me
                break
    if not user.get("username"):
        return None
    return {"siteToken": token, "user": user}


def _absolute(value):
    """通行证返回的头像常是 /api/... 相对路径，先补成绝对地址。"""
    text = str(value or "").strip()
    if text.startswith("/"):
        return BASE + text
    return text


def _download_image(url, limit=5 * 1024 * 1024):
    """把通行证头像抓回本站，别让页面直接引外链。"""
    if not url:
        return None
    req = urllib.request.Request(url)
    req.add_header("User-Agent", UA)
    req.add_header("Accept", "image/*")
    try:
        with urllib.request.urlopen(req, timeout=10) as resp:
            mime = (resp.headers.get("Content-Type") or "").split(";")[0].strip().lower()
            if not mime.startswith("image/"):
                return None
            raw = resp.read(limit + 1)
    except Exception as exc:
        print("[yaoling] 头像下载失败", url, exc)
        return None
    if not raw or len(raw) > limit:
        return None
    return raw, _sniff_image_mime(raw) or mime


def _sniff_image_mime(raw):
    """按字节判断真实格式：对端 Content-Type 不可靠（通行证头像实际是 JPEG 却标了 png）。"""
    head = raw[:12]
    if head[:3] == bytes((0xFF, 0xD8, 0xFF)):
        return "image/jpeg"
    if head[:8] == bytes((0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A)):
        return "image/png"
    if head[:4] == b"GIF8":
        return "image/gif"
    if head[:4] == b"RIFF" and head[8:12] == b"WEBP":
        return "image/webp"
    return ""
def _local_avatar(g, avatar_url):
    """下载并落盘，失败就退回绝对外链。"""
    remote = _absolute(avatar_url)
    if not remote.startswith(("http://", "https://")):
        return ""
    image = _download_image(remote)
    if image:
        try:
            return g["store_avatar_image"](*image)
        except Exception as exc:
            print("[yaoling] 头像入库失败:", exc)
    return remote


def init_schema(conn):
    conn.execute("""
        CREATE TABLE IF NOT EXISTS yaoling_links (
            yaoling_uid TEXT PRIMARY KEY,
            yaoling_username TEXT,
            local_username TEXT,
            local_uid INTEGER,
            created_at TEXT,
            last_login TEXT
        )
    """)


def _free_username(conn, yao_username):
    base = "xhw_" + re.sub(r"[^0-9A-Za-z_\u4e00-\u9fa5]", "", yao_username or "")[:12]
    base = base[:16] or "xhw_user"
    name, n = base, 1
    while conn.execute("SELECT 1 FROM local_users WHERE username=?", (name,)).fetchone():
        n += 1
        if n > 99:
            return ("xhw_" + secrets.token_hex(4))[:16]
        name = (base[:12] + "_" + str(n))[:16]
    return name


def ensure_local_user(g, yuser):
    """通行证账号 ↔ 本地账号：没有映射就建一个，返回本地 uid。"""
    yao_uid = str(yuser.get("id") or yuser.get("uid") or yuser.get("username") or "")
    if not yao_uid:
        return None
    now = g["now_iso"]()
    conn = g["db"]()
    try:
        row = conn.execute("SELECT * FROM yaoling_links WHERE yaoling_uid=?", (yao_uid,)).fetchone()
        if row:
            conn.execute("UPDATE yaoling_links SET last_login=? WHERE yaoling_uid=?", (now, yao_uid))
            conn.commit()
            # 头像没落地过（旧的相对路径 / 空）就补抓一次，用户自己换过的不动
            try:
                local = conn.execute("SELECT picture FROM local_users WHERE uid=?", (row["local_uid"],)).fetchone()
                current = (local["picture"] or "") if local else ""
                if not current or current.startswith("/api/") or current.startswith("http"):
                    fresh = _local_avatar(g, yuser.get("avatar"))
                    if fresh and fresh != current:
                        conn.execute("UPDATE local_users SET picture=? WHERE uid=?", (fresh, row["local_uid"]))
                        conn.commit()
            except Exception as exc:
                print("[yaoling] 头像更新跳过:", exc)
            return row["local_uid"]
        if not AUTO_REGISTER:
            return None
        username = _free_username(conn, yuser.get("username"))
        # 占位随机密码：本站密码登录对它无效，用户可在账户页另设
        pass_hash = g["hash_password"](secrets.token_urlsafe(24))
        nick = (yuser.get("nickname") or yuser.get("username") or "")[:20]
        picture = _local_avatar(g, yuser.get("avatar"))
        conn.execute(
            "INSERT INTO local_users (username, pass_hash, nickname, picture, created_at, last_login)"
            " VALUES (?,?,?,?,?,?)",
            (username, pass_hash, nick, picture, now, now))
        uid = conn.execute("SELECT uid FROM local_users WHERE username=?", (username,)).fetchone()["uid"]
        conn.execute(
            "INSERT INTO yaoling_links (yaoling_uid, yaoling_username, local_username, local_uid, created_at, last_login)"
            " VALUES (?,?,?,?,?,?)",
            (yao_uid, yuser.get("username") or "", username, uid, now, now))
        conn.commit()
        print("[yaoling] 新建映射账号", yuser.get("username"), "->", username)
        return uid
    finally:
        conn.close()


def _safe_next(value):
    nxt = (value or "/").strip()
    if not nxt.startswith("/") or nxt.startswith("//"):
        return "/"
    return nxt[:200]


def _callback_url(handler):
    override = (os.environ.get("YAOLING_CALLBACK") or "").strip()
    if override:
        return override
    host = (handler.headers.get("Host") or "").strip()
    # 本地起服务时用 http，线上走 https
    scheme = "http" if host.startswith(("127.0.0.1", "localhost", "[::1]")) else "https"
    return scheme + "://" + host + CALLBACK_PATH


def _redirect(handler, location):
    handler.send_response(302)
    handler.send_header("Location", location)
    handler.send_header("Content-Length", "0")
    handler.end_headers()


def _redirect_with_cookies(handler, location, cookies):
    handler.send_response(302)
    handler.send_header("Location", location)
    for c in cookies:
        handler.send_header("Set-Cookie", c)
    handler.send_header("Content-Length", "0")
    handler.end_headers()


def handle_get(handler, path, query, g):
    """GET /api/yaoling/start 与 /api/yaoling/callback。"""
    if not enabled():
        return handler._json(503, {"error": "本站尚未接入小黑窝通行证"})

    if path == "/api/yaoling/start":
        nxt = _safe_next((query.get("next") or ["/"])[0])
        callback = _callback_url(handler) + "?" + urllib.parse.urlencode({"next": nxt})
        url = BASE + "/api/yaoLing/sso/launch?" + urllib.parse.urlencode({"site": SITE_ID, "redirect": callback})
        return _redirect(handler, url)

    if path == CALLBACK_PATH:
        if (query.get("sso_denied") or [""])[0]:
            return _redirect(handler, "/?yaoling=denied")
        ticket = (query.get("sso_ticket") or query.get("ticket") or [""])[0]
        nxt = _safe_next((query.get("next") or ["/"])[0])
        data = exchange_ticket(ticket)
        if not data:
            return _redirect(handler, "/?yaoling=error")
        uid = ensure_local_user(g, data["user"])
        if not uid:
            return _redirect(handler, "/?yaoling=disabled")
        sid = g["create_session"]("local", uid, g["request_root"](handler))
        ident = g["resolve_identity"]("local", uid)
        g["record_login"]("local", uid, handler._client_ip())
        cookies = [handler._session_cookie(sid)]
        # 跨站共享会话依赖 hx_sso 配置，没配也不能把通行证登录一起拖死
        try:
            cookies.append(handler._sso_cookie(uid, "local", ident.get("name") or ""))
        except Exception as exc:
            print("[yaoling] 共享会话 cookie 跳过:", exc)
        return _redirect_with_cookies(handler, nxt, cookies)

    return handler._json(404, {"error": "Not Found"})


def handle_identity_verify(handler, g):
    """POST /api/yaoling/identity/verify：小黑窝拿站点账号密码来核身。"""
    if not enabled() or not SITE_SECRET:
        return handler._json(503, {"success": False, "error": "本站未开启站点账号校验"})
    body = handler._read_json()
    if body is None:
        return

    site = str(body.get("site") or handler.headers.get("X-Yaoling-Site") or "")
    username = str(body.get("username") or "").strip()
    password = str(body.get("password") or "")
    timestamp = str(body.get("timestamp") or handler.headers.get("X-Yaoling-Timestamp") or "")
    nonce = str(body.get("nonce") or handler.headers.get("X-Yaoling-Nonce") or "")
    signature = str(body.get("signature") or handler.headers.get("X-Yaoling-Signature") or "").lower()

    if site != SITE_ID:
        return handler._json(403, {"success": False, "error": "站点标识不匹配"})
    if not (timestamp.isdigit() and abs(time.time() - int(timestamp) / 1000.0) <= TIME_WINDOW):
        return handler._json(403, {"success": False, "error": "请求已过期"})
    if not nonce or _nonce_seen(nonce):
        return handler._json(403, {"success": False, "error": "请求重复"})
    if not signature or not hmac.compare_digest(sign(site, username, timestamp, nonce), signature):
        return handler._json(403, {"success": False, "error": "签名不正确"})

    ip = handler._client_ip()
    if g["login_throttled"](username, ip):
        return handler._json(429, {"success": False, "error": "尝试次数过多，请稍后再试"})

    user = g["get_local_user_by_name"](username) if username else None
    ok = bool(user) and user.get("status") == "active" and g["verify_password"](password, user["pass_hash"])
    if not ok:
        g["login_failed"](username, ip)
        return handler._json(401, {"success": False, "error": "账号或密码不正确"})

    g["record_login"]("local", user["uid"], ip)
    avatar = user.get("picture") or ""
    if avatar.startswith("/"):
        avatar = "https://" + (handler.headers.get("Host") or "") + avatar
    payload = {
        "success": True,
        "user": {
            "username": user["username"],
            "nickname": user.get("nickname") or user["username"],
            "avatar": avatar,
            "uid": str(user["uid"]),
        },
        "nonce": nonce,
        "timestamp": timestamp,
        "signature": sign(site, username, timestamp, nonce),
    }
    return handler._json(200, payload, sanitize_images=False)
