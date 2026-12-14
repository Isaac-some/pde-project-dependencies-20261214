"use strict";

const byId = id => document.getElementById(id);
const dialog = byId("dialog");
const directory = location.pathname.replace(/\/[^/]+\.html$/i, "/").replace(/\/?$/, "/");
const key = "event-desk:v1:" + directory;
const stateText = { ready: "可开工", blocked: "受阻", done: "已完成" };
const glyphs = {
  home: '<path d="M3 11 12 4l9 7v9H3zm6 9v-6h6v6"/>',
  archive: '<path d="M4 8h16v12H4zM3 4h18v4H3zm6 8h6"/>',
  layers: '<path d="m12 3 9 5-9 5-9-5zm-9 9 9 5 9-5m-18 4 9 5 9-5"/>',
  activity: '<path d="M3 17h4l4-10 4 7h6"/>',
  play: '<path d="m8 5 12 7-12 7Z"/>',
  lock: '<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 4v3"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  arrow: '<path d="M5 12h14m-6-6 6 6-6 6"/>',
  next: '<path d="m9 6 6 6-6 6"/>',
  flag: '<path d="M5 21V4c5-4 9 4 14 0v10c-5 4-9-4-14 0"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>'
};
function icon(name, size = 17) {
  return '<svg aria-hidden="true" width="' + size + '" height="' + size + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">' + glyphs[name] + '</svg>';
}
document.querySelectorAll("[data-icon]").forEach(node => { node.innerHTML = icon(node.dataset.icon); });
function safe(value) {
  return String(value).replace(/[&<>"']/g, symbol => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[symbol]);
}
function localDate(offset = 0) {
  const date = new Date();
  date.setDate(date.getDate() + offset);
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");
}
function fullDate(iso) {
  const [year, month, day] = iso.split("-");
  return year + "年" + Number(month) + "月" + Number(day) + "日";
}
function listDate(iso) {
  const [year, month, day] = iso.split("-");
  const prefix = year === localDate().slice(0, 4) ? "" : year + "年";
  return prefix + Number(month) + "月" + Number(day) + "日";
}
function makeDemo() {
  const rows = [
    ["budget", "确认活动预算", "许宁", "立项", -5, true, []],
    ["notice", "发布摊主招募", "周然", "筹备", -4, true, ["budget"]],
    ["visual", "确认市集视觉", "陈默", "筹备", -2, true, ["budget"]],
    ["vendors", "汇总摊主报名", "周然", "筹备", -1, false, ["notice"]],
    ["map", "敲定场地图", "许宁", "筹备", 1, false, ["budget"]],
    ["zones", "确定摊位分区", "陈默", "筹备", 2, false, ["vendors", "map"]],
    ["signs", "制作现场导视", "陈默", "落地", 4, false, ["zones", "visual"]],
    ["brief", "发送进场须知", "林晓", "落地", 5, false, ["signs"]]
  ];
  const tasks = rows.map(([id, title, owner, stage, offset, done, deps]) => ({ id, title, owner, stage, due: localDate(offset), done, deps }));
  return { version: 1, demo: true, tasks };
}
function validDate(iso) {
  if (typeof iso !== "string" || !/^\d{4}-\d\d-\d\d$/.test(iso) || iso.startsWith("0000")) return false;
  const date = new Date(iso + "T00:00:00Z");
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === iso;
}
function analyze(tasks) {
  const byTask = new Map(tasks.map(task => [task.id, task]));
  const children = new Map(tasks.map(task => [task.id, []]));
  const remaining = new Map();
  for (const task of tasks) {
    remaining.set(task.id, task.deps.length);
    for (const dep of task.deps) {
      if (!byTask.has(dep)) throw new Error("任务「" + task.title + "」引用了不存在的前置任务。");
      children.get(dep).push(task.id);
    }
  }
  const queue = tasks.filter(task => !task.deps.length).map(task => task.id);
  const info = new Map();
  const today = localDate();
  for (let index = 0; index < queue.length; index += 1) {
    const id = queue[index];
    const task = byTask.get(id);
    const waiting = task.deps.filter(dep => info.get(dep).state !== "done");
    const state = waiting.length ? "blocked" : task.done ? "done" : "ready";
    const roots = new Set();
    for (const dep of waiting) {
      const prior = info.get(dep);
      if (prior.state === "ready") roots.add(dep);
      else for (const root of prior.roots) roots.add(root);
    }
    info.set(id, { state, waiting, roots, late: state !== "done" && task.due < today });
    for (const child of children.get(id)) {
      const count = remaining.get(child) - 1;
      remaining.set(child, count);
      if (count === 0) queue.push(child);
    }
  }
  if (info.size !== tasks.length) {
    const path = [];
    const visited = new Map();
    let current = tasks.find(task => !info.has(task.id)).id;
    while (!visited.has(current)) {
      visited.set(current, path.length);
      path.push(current);
      current = byTask.get(current).deps.find(dep => !info.has(dep));
    }
    const involved = [...path.slice(visited.get(current)), current].map(id => "「" + byTask.get(id).title + "」");
    throw new Error("前置关系形成循环：" + involved.join(" → ") + "。请调整前置任务后再保存。");
  }
  return { byTask, info, children };
}
function readProject(value) {
  if (!value || value.version !== 1 || typeof value.demo !== "boolean" || !Array.isArray(value.tasks)) {
    throw new Error("备份格式不正确，请选择筹备台导出的 JSON 文件。");
  }
  if (value.tasks.length > 500) throw new Error("一个工作区最多可容纳 500 项任务。");
  const limits = { title: 100, owner: 40, stage: 40 };
  const clean = (value, max) => typeof value === "string" && value.trim().length > 0 && value.length <= max;
  const isId = id => typeof id === "string" && /^[A-Za-z0-9_-]{1,80}$/.test(id);
  const seen = new Set();
  const tasks = value.tasks.map((task, index) => {
    if (!task || !isId(task.id) || seen.has(task.id) || !validDate(task.due) || typeof task.done !== "boolean" ||
        !Array.isArray(task.deps) || task.deps.length > 500 || !task.deps.every(isId) ||
        new Set(task.deps).size !== task.deps.length || !Object.entries(limits).every(([field, max]) => clean(task[field], max))) {
      throw new Error("第 " + (index + 1) + " 项任务的字段、日期或编号无效。");
    }
    seen.add(task.id);
    return { id: task.id, title: task.title.trim(), owner: task.owner.trim(), stage: task.stage.trim(), due: task.due, done: task.done, deps: [...task.deps] };
  });
  const graph = analyze(tasks);
  return { data: { version: 1, demo: value.demo, tasks }, graph };
}

let data = makeDemo();
let graph = analyze(data.tasks);
let savedValue = null;
let storageWarning = "";
try {
  savedValue = localStorage.getItem(key);
  if (savedValue !== null) ({ data, graph } = readProject(JSON.parse(savedValue)));
} catch {
  storageWarning = "本机数据暂时无法读取。可通过备份恢复。";
}
function save() {
  try {
    if (localStorage.getItem(key) !== savedValue) {
      storageWarning = "此目录的数据已在其他页面更新。当前改动留在本页，可导出备份。";
      return;
    }
    const value = JSON.stringify(data);
    localStorage.setItem(key, value);
    savedValue = value;
    storageWarning = "";
  } catch {
    storageWarning = "浏览器无法保存。请导出备份，保留当前改动。";
  }
}
if (savedValue === null && !storageWarning) save();

const owner = byId("owner");
const stage = byId("stage");
const state = byId("state");
let filters = { owner: "", stage: "", state: "" };
let backTrail = [];
let returnFocus = null;
let toastTimer;
let pendingRestore = null;
let restoreRead = 0;
function options(values, label, previous) {
  const unique = [...new Set(values)].sort((first, second) => first.localeCompare(second, "zh-CN"));
  return '<option value="">' + label + '</option>' + unique.map(value =>
    '<option value="' + safe(value) + '"' + (value === previous ? " selected" : "") + '>' + safe(value) + '</option>'
  ).join("");
}
function matches(id) {
  const item = graph.info.get(id);
  return !filters.state || (filters.state === "late" ? item.late : item.state === filters.state);
}
function pill(item) {
  return '<span class="pill ' + item.state + '">' + stateText[item.state] + '</span>';
}
function downstream(id) {
  const direct = new Set(graph.children.get(id));
  const all = [...direct];
  const seen = new Set(all);
  for (let index = 0; index < all.length; index += 1) {
    for (const child of graph.children.get(all[index])) {
      if (seen.has(child)) continue;
      seen.add(child);
      all.push(child);
    }
  }
  return { direct, all };
}
function render() {
  const tasks = data.tasks;
  byId("demoTag").hidden = !data.demo;
  byId("startBlank").hidden = !data.demo;
  byId("projectLine").textContent = storageWarning || (data.demo ? "周末市集 · 示例任务" : "查看进度、协调卡点和安排下一步。");
  byId("device").textContent = storageWarning ? "本机保存异常" : "已保存在本机";
  byId("today").textContent = fullDate(localDate());
  const counts = { done: 0, ready: 0, blocked: 0, late: 0 };
  for (const entry of graph.info.values()) {
    counts[entry.state] += 1;
    if (entry.late) counts.late += 1;
  }
  const percent = tasks.length ? Math.round(counts.done / tasks.length * 100) : 0;
  byId("percent").textContent = percent + "%";
  byId("fraction").textContent = counts.done + " / " + tasks.length + " 项有效完成";
  byId("progressTrack").setAttribute("aria-valuenow", percent);
  byId("fillBar").style.width = percent + "%";
  byId("metricReady").textContent = counts.ready;
  byId("metricBlocked").textContent = counts.blocked;
  byId("metricLate").textContent = counts.late;
  for (const metric of document.querySelectorAll("[data-filter]")) {
    metric.setAttribute("aria-pressed", metric.dataset.filter === filters.state);
  }
  const ownerOptions = options(tasks.map(task => task.owner), "全部负责人", filters.owner);
  const stageOptions = options(tasks.map(task => task.stage), "全部阶段", filters.stage);
  if (owner.dataset.options !== ownerOptions) {
    owner.innerHTML = ownerOptions;
    owner.dataset.options = ownerOptions;
  }
  if (stage.dataset.options !== stageOptions) {
    stage.innerHTML = stageOptions;
    stage.dataset.options = stageOptions;
  }
  filters.owner = owner.value;
  filters.stage = stage.value;
  state.value = filters.state;
  const rank = { ready: 0, blocked: 1, done: 2 };
  const display = tasks.filter(task => (!filters.owner || task.owner === filters.owner) &&
    (!filters.stage || task.stage === filters.stage) && matches(task.id));
  display.sort((first, second) => rank[graph.info.get(first.id).state] - rank[graph.info.get(second.id).state] || first.due.localeCompare(second.due));
  byId("taskCount").textContent = display.length + " 项";
  byId("taskList").innerHTML = display.map(task => {
    const item = graph.info.get(task.id);
    return '<button type="button" class="task-row" data-open="' + task.id + '">' +
      '<span class="task-main"><span class="task-title">' + safe(task.title) + '</span><span class="task-stage">' + safe(task.stage) + '</span></span>' +
      '<span class="task-owner"><span class="avatar" aria-hidden="true">' + safe(Array.from(task.owner)[0]) + '</span><span>' + safe(task.owner) + '</span></span>' +
      '<span class="task-date' + (item.late ? ' overdue' : '') + '"><time datetime="' + task.due + '">' + listDate(task.due) + '</time>' +
      (item.late ? ' <span class="late-word">逾期</span>' : '') + '</span>' + pill(item) + '<span class="row-arrow">' + icon("next", 14) + '</span></button>';
  }).join("") || '<p class="empty"><strong>' + (tasks.length ? '没有符合条件的任务' : '当前没有任务') +
    '</strong>' + (tasks.length ? '调整负责人、阶段或状态后查看。' : '新建第一项筹备任务，或从备份恢复工作区。') + '</p>';
  const priority = tasks.filter(task => graph.info.get(task.id).state !== "done").map(task => ({
    task, item: graph.info.get(task.id), affected: downstream(task.id).all.length
  })).filter(entry => entry.item.late || (entry.item.state === "ready" && entry.affected));
  priority.sort((first, second) => Number(second.item.late) - Number(first.item.late) ||
    second.affected - first.affected || first.task.due.localeCompare(second.task.due));
  byId("attentionList").innerHTML = priority.slice(0, 4).map(({ task, item, affected }) =>
    '<button type="button" class="attention-item" data-open="' + task.id + '"><span class="attention-title">' +
    safe(task.title) + '</span><span class="attention-description">' + safe(task.owner) + ' · ' +
    (item.late ? '已逾期' + (affected ? '，可能波及 ' + affected + ' 项' : '') : '前置任务，可能波及 ' + affected + ' 项') +
    '</span><span data-icon>' + icon("next", 15) + '</span></button>'
  ).join("") || '<p class="empty">暂无逾期任务或待办前置。</p>';
}
function notify(message) {
  const toast = byId("toast");
  clearTimeout(toastTimer);
  toast.textContent = message;
  toastTimer = setTimeout(() => { toast.textContent = ""; }, 4800);
}
function showDialog(title, body, back = false) {
  dialog.innerHTML = '<header class="dialog-head">' +
    (back ? '<button class="button" type="button" data-action="back">返回上项</button>' : '') +
    '<h2 id="dialogTitle" tabindex="-1">' + safe(title) + '</h2>' +
    '<button class="button" type="button" data-action="close" aria-label="关闭">' + icon("close") + '</button></header>' +
    '<div class="dialog-body">' + body + '</div>';
  if (!dialog.open) dialog.showModal();
  byId("dialogTitle").focus();
  dialog.scrollTop = 0;
}
function linkRow(id, detail, extra) {
  const task = graph.byTask.get(id);
  return '<button type="button" class="link-row" data-open="' + id + '" data-from="' + detail + '">' +
    '<span><span>' + safe(task.title) + '</span><small>' + safe(task.owner) + (extra ? ' · ' + safe(extra) : '') +
    '</small></span>' + pill(graph.info.get(id)) + '</button>';
}
function showDetail(id, notice = "") {
  const task = graph.byTask.get(id);
  const item = graph.info.get(id);
  const { direct, all } = downstream(id);
  const meta = '<dl class="detail-meta"><div><dt>负责人</dt><dd>' + safe(task.owner) + '</dd></div><div><dt>阶段</dt><dd>' + safe(task.stage) +
    '</dd></div><div><dt>到期日</dt><dd>' + fullDate(task.due) + '</dd></div></dl>';
  let status = item.waiting.length ? '等待 ' + item.waiting.length + ' 项前置任务。' :
    (item.state === "done" ? '已计入整体进度。' : '前置条件已满足，可以开工。');
  if (item.state === "blocked" && task.done) status += '已保留完成记录，解阻后自动计回进度。';
  if (item.late) status += '已逾期。';
  if (storageWarning) status += ' ' + storageWarning;
  const stateNote = '<div class="detail-note">' + pill(item) + '<p>' + safe(status) + '</p>' +
    (notice ? '<p role="status">' + safe(notice) + '</p>' : '') + '</div>';
  const prereqs = task.deps.length ? '<div class="link-list">' +
    task.deps.map(dep => linkRow(dep, id, item.waiting.includes(dep) ? "正在等待" : "")).join("") + '</div>' : '<p>无需等待前置任务。</p>';
  const upstream = [...item.roots].filter(root => !task.deps.includes(root));
  const rootList = upstream.length ? '<section><h3>上游待办</h3><div class="link-list">' +
    upstream.map(dep => linkRow(dep, id, "")).join("") + '</div></section>' : '';
  const impact = all.length ? '<p>若此项延期，可能波及 ' + all.length + ' 项任务、' +
    new Set(all.map(next => graph.byTask.get(next).owner)).size + ' 位负责人。</p><div class="link-list">' +
    all.map(next => linkRow(next, id, direct.has(next) ? "直接后续" : "间接后续")).join("") + '</div>' : '<p>没有后续任务依赖此项。</p>';
  const actions = '<div class="dialog-actions">' +
    '<button type="button" class="button" data-action="edit" data-id="' + id + '">编辑任务</button>' +
    (task.done || item.state === "ready" ? '<button type="button" class="button primary" data-action="toggle" data-id="' + id + '">' +
      (task.done ? "重新打开" : "标记完成") + '</button>' : '') + '</div>';
  showDialog(task.title, meta + stateNote + '<section><h3>前置任务</h3>' + prereqs + '</section>' + rootList +
    '<section><h3>延期影响</h3>' + impact + '</section>' + actions, !!backTrail.length);
}
function editorField(name, label, value, max, suggestions = "") {
  const list = suggestions ? ' list="' + name + 'Hints"' : "";
  return '<label class="field"><span>' + label + '</span><input name="' + name + '" value="' + safe(value) +
    '" maxlength="' + max + '"' + list + ' required></label>' + suggestions;
}
function showEditor(id) {
  const task = id ? graph.byTask.get(id) : { title: "", owner: "", stage: "", due: "", deps: [] };
  const suggestions = field => '<datalist id="' + field + 'Hints">' +
    [...new Set(data.tasks.map(item => item[field]))].map(value => '<option value="' + safe(value) + '"></option>').join("") +
    '</datalist>';
  const choices = data.tasks.filter(item => item.id !== id);
  const checkboxes = choices.map(item => '<label class="dependency-choice"><input type="checkbox" name="deps" value="' +
    item.id + '"' + (task.deps.includes(item.id) ? ' checked' : '') + '><span><strong>' + safe(item.title) +
    '</strong><small>' + safe(item.owner) + ' · ' + safe(item.stage) + '</small></span></label>').join("");
  showDialog(id ? "编辑任务" : "新建任务", '<form id="taskForm" data-id="' + (id || '') + '" class="editor">' +
    editorField("title", "任务名称", task.title, 100) + '<div class="field-pair">' +
    editorField("owner", "负责人", task.owner, 40, suggestions("owner")) +
    editorField("stage", "阶段", task.stage, 40, suggestions("stage")) + '</div>' +
    '<label class="field"><span>到期日</span><input name="due" type="date" value="' + task.due + '" min="0001-01-01" max="9999-12-31" required></label>' +
    '<fieldset><legend>前置任务 <small>可多选</small></legend>' +
    (checkboxes ? '<div class="dependency-list">' + checkboxes + '</div>' : '<p>当前没有可选前置任务。</p>') +
    '</fieldset><p class="feedback" id="formError" tabindex="-1" role="alert"></p><div class="dialog-actions">' +
    '<button type="submit" class="button primary">保存任务</button>' +
    '<button type="button" class="button" data-action="cancel-edit" data-id="' + (id || '') + '">取消</button>' +
    (id ? '<button type="button" class="button danger delete-button" data-action="delete" data-id="' + id + '">删除任务</button>' : '') +
    '</div></form>');
}
function showFormError(message) {
  const error = byId("formError");
  error.textContent = message;
  error.focus();
}
function saveTask(form) {
  const id = form.dataset.id;
  const values = new FormData(form);
  const title = values.get("title").trim();
  const owner = values.get("owner").trim();
  const stage = values.get("stage").trim();
  if (!title || !owner || !stage) {
    showFormError("请填写任务名称、负责人和阶段。");
    return;
  }
  const task = {
    id: id || "t-" + Array.from(crypto.getRandomValues(new Uint32Array(4)), value => value.toString(36)).join("-"),
    title, owner, stage, due: values.get("due"), deps: values.getAll("deps"),
    done: id ? graph.byTask.get(id).done : false
  };
  const tasks = id ? data.tasks.map(item => item.id === id ? task : item) : [...data.tasks, task];
  let checked;
  try { checked = readProject({ ...data, tasks }); }
  catch (error) { showFormError(error.message); return; }
  ({ data, graph } = checked);
  save();
  render();
  showDetail(task.id, id ? "任务已更新。" : "任务已创建。");
}
function removeTask(id) {
  const children = graph.children.get(id);
  if (children.length) {
    const entry = graph.byTask.get(children[0]);
    showFormError("「" + entry.title + "」" + (children.length > 1 ? "等 " + children.length + " 项任务" : "") +
      "仍依赖此项。请先在后续任务里移除该前置关系。");
    return;
  }
  if (!confirm("删除「" + graph.byTask.get(id).title + "」？")) return;
  ({ data, graph } = readProject({ ...data, tasks: data.tasks.filter(task => task.id !== id) }));
  save();
  render();
  dialog.close();
  notify(storageWarning || "任务已删除。");
}
function exportData() {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "choubeitai-" + localDate() + ".json";
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  byId("backupStatus").textContent = "已请求下载当前工作区。";
}
function showBackup(notice = "") {
  restoreRead += 1;
  pendingRestore = null;
  showDialog("备份与恢复", '<section class="backup-card"><h3>导出备份</h3><p>下载全部任务、完成记录和前置关系，用于交接或留存。</p>' +
    '<button class="button" type="button" data-action="export">下载 JSON</button><p id="backupStatus" role="status">' + safe(notice) + '</p></section>' +
    '<section class="backup-card"><h3>恢复工作区</h3><p>选取备份，通过校验并确认后替换当前工作区。</p>' +
    '<input type="file" id="restore" aria-label="选择 JSON 备份" accept=".json,application/json"><p class="feedback" id="restoreError" role="alert"></p>' +
    '<div id="restoreConfirm" hidden><p id="restoreSummary"></p><button class="button primary" type="button" data-action="restore">确认恢复</button></div></section>' +
    (data.demo ? '<section class="backup-card"><h3>演示项目</h3><p>清除当前工作区的全部任务后，从空白开始。可先导出留存。</p><button class="button danger" type="button" data-action="clear">清除演示</button></section>' : ''));
}
async function previewRestore(input) {
  const revision = ++restoreRead;
  const file = input.files[0];
  pendingRestore = null;
  byId("restoreConfirm").hidden = true;
  byId("restoreError").textContent = "";
  if (!file) return;
  try {
    if (file.size > 16 * 1024 * 1024) throw new Error("备份文件超过 16 MB，无法读取。");
    const raw = await file.text();
    let parsed;
    try { parsed = JSON.parse(raw); } catch { throw new Error("无法读取 JSON，请选择有效的备份文件。"); }
    const checked = readProject(parsed);
    if (revision !== restoreRead || !input.isConnected || !dialog.open) return;
    pendingRestore = checked;
    byId("restoreSummary").textContent = "备份含 " + checked.data.tasks.length + " 项任务。确认后将替换当前 " + data.tasks.length + " 项任务。";
    byId("restoreConfirm").hidden = false;
  } catch (error) {
    if (revision === restoreRead && input.isConnected && dialog.open) byId("restoreError").textContent = error.message || "无法读取这份备份。";
  }
}
function applyProject(checked) {
  ({ data, graph } = checked);
  filters = { owner: "", stage: "", state: "" };
  owner.value = "";
  stage.value = "";
  save();
  render();
}
function replaceProject(checked, notice) {
  applyProject(checked);
  showBackup(storageWarning || notice);
}
function toggle(id) {
  const task = graph.byTask.get(id);
  if (!task || (!task.done && graph.info.get(id).state !== "ready")) return;
  const previous = [...graph.info.values()].filter(item => item.state === "done").length;
  const updated = { ...data, tasks: data.tasks.map(item => item.id === id ? { ...item, done: !task.done } : item) };
  ({ data, graph } = readProject(updated));
  const current = [...graph.info.values()].filter(item => item.state === "done").length;
  save();
  render();
  showDetail(id, (task.done ? "任务已重新打开。" : "任务已标记完成。") + "有效完成项由 " + previous + " 变为 " + current + "。");
}

owner.addEventListener("change", () => { filters.owner = owner.value; render(); });
stage.addEventListener("change", () => { filters.stage = stage.value; render(); });
state.addEventListener("change", () => { filters.state = state.value; render(); });
byId("overview").addEventListener("click", () => {
  filters = { owner: "", stage: "", state: "" };
  owner.value = "";
  stage.value = "";
  render();
  window.scrollTo(0, 0);
});
byId("backup").addEventListener("click", event => { returnFocus = event.currentTarget; showBackup(); });
dialog.addEventListener("close", () => {
  restoreRead += 1;
  pendingRestore = null;
  backTrail = [];
  const target = returnFocus;
  returnFocus = null;
  if (typeof target === "string") (document.querySelector('[data-open="' + target + '"]') || state).focus();
  else if (target && target.isConnected) target.focus();
});
dialog.addEventListener("submit", event => {
  if (event.target.id !== "taskForm") return;
  event.preventDefault();
  saveTask(event.target);
});
document.addEventListener("change", event => {
  if (event.target.id === "restore") previewRestore(event.target);
});
document.addEventListener("click", event => {
  const button = event.target.closest("button");
  if (!button) return;
  const { filter, open, from, action, id } = button.dataset;
  if (filter) {
    filters.state = filters.state === filter ? "" : filter;
    render();
  }
  if (open) {
    if (from) backTrail.push(from);
    else returnFocus = open;
    showDetail(open);
  }
  if (action === "new") {
    returnFocus = button;
    showEditor();
  }
  if (action === "edit") showEditor(id);
  if (action === "cancel-edit") {
    if (id) showDetail(id);
    else dialog.close();
  }
  if (action === "delete") removeTask(id);
  if (action === "close") dialog.close();
  if (action === "back") showDetail(backTrail.pop());
  if (action === "toggle") toggle(id);
  if (action === "export") exportData();
  if (action === "restore" && pendingRestore) replaceProject(pendingRestore, "备份已恢复。");
  if (action === "clear" && data.demo && confirm("清除当前工作区全部 " + data.tasks.length + " 项任务，从空白开始？")) {
    const empty = readProject({ version: 1, demo: false, tasks: [] });
    if (dialog.open) replaceProject(empty, "演示项目已清除。");
    else {
      applyProject(empty);
      notify(storageWarning || "已清除演示，可以新建任务。");
      byId("addTask").focus();
    }
  }
});
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) {
    graph = analyze(data.tasks);
    render();
  }
});
render();
