const slug = "iridescent1208234593-debug/Gate-of-All-Beings";
const repo = "https://github.com/" + slug;
const paths = { pulls: "pulls?state=all&sort=updated&direction=desc", issues: "issues?state=all&sort=updated&direction=desc",
  releases: "releases?", commits: "commits?sha=master" };
const lists = { pulls: "/pulls?q=is%3Apr", issues: "/issues?q=is%3Aissue", releases: "/releases", commits: "/commits/master/" };
const areas = { "shared-ui":"通用界面",cards:"众生牌录",huiguan:"西木会馆","art-orders":"共创工单","world-map":"世界地图",lab:"实验室" };
const prefixes = { fix:"修复",feat:"新增",docs:"文档",chore:"维护",test:"测试",refactor:"整理",ci:"自动检查",style:"样式",build:"构建",perf:"性能优化" };
function readable(title) {
  const merged = /^Merge pull request #(\d+) from /.exec(title);
  if (merged) return "合入第 " + merged[1] + " 号改动提案";
  return title.replace(/^([a-z]+)(?:\(([^)]+)\))?!?:\s*/i, (raw, type, area) =>
    Object.hasOwn(prefixes, type) ? prefixes[type] + (area ? "（" + (Object.hasOwn(areas, area) ? areas[area] : area) + "）" : "") + " · " : raw);
}
export function entry(kind, item) {
  if (kind === "issues" && item.pull_request) return null;
  if (kind === "commits") {
    if (!/^[a-f0-9]{40}$/.test(item.sha)) return null;
    return { title:readable(item.commit.message.split("\n")[0]), status:"已进入主线", at:item.commit.committer.date, url:repo + "/commit/" + item.sha };
  }
  if (kind === "releases") {
    if (item.draft || !item.tag_name) return null;
    return {title:item.name || item.tag_name, status:item.prerelease ? "试用版本" : "发布版本", at:item.published_at,
      url:repo + "/releases/tag/" + encodeURIComponent(item.tag_name)};
  }
  if (!Number.isSafeInteger(item.number) || item.number < 1) return null;
  const status = kind === "issues" ? (item.state === "open" ? "待处理或讨论中" : "已关闭")
    : item.merged_at ? "已合入主线" : item.state === "closed" ? "已关闭，未合入" : item.draft ? "方案草稿" : "待审改动";
  return { title:readable(item.title), status:kind === "pulls" && item.merged_at && item.base?.ref !== "master" ? "已合入目标分支" : status,
    at:item.updated_at, url:repo + (kind === "issues" ? "/issues/" : "/pull/") + item.number };
}
function appendEntry(list, row) {
  const li = document.createElement("li");
  const meta = document.createElement("small");
  meta.textContent = row.status + " · " + new Date(row.at).toLocaleDateString("zh-CN");
  const title = document.createElement("strong");
  title.textContent = row.title;
  const links = document.createElement("div");
  links.className = "links";
  const source = document.createElement("a");
  source.href = row.url; source.textContent = "查看原记录";
  const draft = document.createElement("a");
  draft.href = "./#" + new URLSearchParams({title:("跟进：" + row.title).slice(0,160),
    acceptance:"来源：" + row.url + "\n目标：" + row.title + "\n验收方式："}).toString();
  draft.textContent = "以此起草工单";
  links.append(source,draft); li.append(meta,title,links); list.append(li);
}
export function validateItems(items) {
  if (!items || typeof items !== "object" || Array.isArray(items) || !Object.keys(items).length)
    throw new Error("请选择完整物品表");
  for (const [id, item] of Object.entries(items)) {
    if (!/^[a-z][a-z0-9_]{0,63}$/.test(id) || !item || typeof item.name !== "string" ||
        !item.name.trim() || item.name.length > 80 || !Number.isSafeInteger(item.max_stack_size) ||
        item.max_stack_size < 1 || item.max_stack_size > 1000000 ||
        Object.keys(item).some(key => !["name","max_stack_size"].includes(key)))
      throw new Error("物品格式或范围与当前河陆物品表不符，请核对版本。");
  }
  return items;
}

function itemEditor(get) {
  const picker = get("catalog"), form = get("edit"), select = get("item"), download = get("download");
  const status = get("catalog-status");
  let initial, current, version;
  function fill() {
    const item = current[select.value];
    get("key").value = select.value;
    get("key").readOnly = !!item;
    get("name").value = item?.name ?? "";
    get("limit").value = item?.max_stack_size ?? 1;
  }
  function renderItems(id) {
    select.replaceChildren(...Object.entries(current).map(([key, item]) => new Option(item.name + " · " + key,key)),
      new Option("＋ 新增物品",""));
    select.value = id;
    fill();
    const changes = [];
    for (const [key, item] of Object.entries(current)) {
      const old = initial[key];
      if (old?.name === item.name && old.max_stack_size === item.max_stack_size) continue;
      const before = old ? old.name + " × " + old.max_stack_size : "新增";
      changes.push(key + " · " + before + " → " + item.name + " × " + item.max_stack_size);
    }
    status.textContent = Object.keys(current).length + " 种物品，已修改 " + changes.length + " 种。原表版本 " + version;
    get("diff").textContent = changes.join("\n");
    if (download.href) URL.revokeObjectURL(download.href);
    download.hidden = !changes.length;
    if (changes.length) download.href = URL.createObjectURL(new Blob([JSON.stringify(current)], {type:"application/json"}));
  }
  picker.onchange = async () => {
    const file = picker.files[0];
    form.hidden = download.hidden = true;
    get("diff").textContent = status.textContent = "";
    if (!file) return;
    try {
      if (file.size > 1024 * 1024) throw new Error("请选择 1 MB 以内的物品表。");
      const bytes = await file.arrayBuffer();
      const hash = await crypto.subtle.digest("SHA-256", bytes);
      if (picker.files[0] !== file) return;
      initial = validateItems(JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes)));
      current = {...initial};
      version = Array.from(new Uint8Array(hash).slice(0,8), n => n.toString(16).padStart(2,"0")).join("");
      form.hidden = false;
      renderItems(Object.keys(current)[0]);
    } catch (error) {
      if (picker.files[0] === file) status.textContent = error instanceof SyntaxError ? "无法读取物品表，请检查文件格式。" : error.message;
    }
  };
  select.onchange = fill;
  form.onsubmit = event => {
    event.preventDefault();
    const key = select.value || get("key").value;
    if (!select.value && key in current) {
      status.textContent = "该编号已存在，请另选编号。";
      return;
    }
    const item = {name:get("name").value.trim(),max_stack_size:get("limit").valueAsNumber};
    try {
      validateItems({[key]:item});
      current[key] = item;
      renderItems(key);
    } catch (error) { status.textContent = error.message; }
  };
}

if (typeof document !== "undefined") {
  const get = id => document.getElementById(id);
  itemEditor(get);
  let latest = 0;
  async function refresh() {
    const request = ++latest, kind = get("kind").value;
    get("more").href = repo + lists[kind];
    get("items").replaceChildren();
    const status = get("status");
    status.className = "entry-state";
    status.setAttribute("aria-busy", "true");
    status.setAttribute("role", "status");
    status.textContent = "正在读取主仓库…";
    try {
      const response = await fetch("https://api.github.com/repos/" + slug + "/" + paths[kind] + "&per_page=50",
        { credentials:"omit", referrerPolicy:"no-referrer", signal:AbortSignal.timeout(15000) });
      if (!response.ok) throw new Error();
      const rows = (await response.json()).map(item => entry(kind,item)).filter(Boolean).slice(0,15);
      if (latest !== request) return;
      for (const row of rows) appendEntry(get("items"),row);
      if (rows.length) status.className = "project-status";
      status.textContent = rows.length ? "最近 " + rows.length + " 条 · 来自 GitHub 公开记录" : "本次读取范围内没有记录。";
    } catch {
      if (latest !== request) return;
      status.setAttribute("role", "alert");
      status.textContent = "暂时无法读取 GitHub。可查看下方仓库完整列表，稍后刷新。";
    } finally {
      if (latest === request) status.removeAttribute("aria-busy");
    }
  }
  get("kind").onchange = refresh;
  get("filters").onsubmit = event => { event.preventDefault(); void refresh(); };
  void refresh();
}
