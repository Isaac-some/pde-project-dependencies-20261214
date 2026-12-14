"use strict";

const $ = id => document.getElementById(id);
const directory = location.pathname.slice(0, location.pathname.lastIndexOf("/") + 1);
const storageKey = "筹备台/v1:" + directory;
const mobile = matchMedia("(max-width: 1000px)");
const labels = { all: "全部", ready: "可开工", blocked: "受阻", done: "已完成", late: "已逾期" };
const filters = { owner: "", phase: "", status: "all" };
const snapshot = tasks => ({ version: 1, tasks });
let tasks = [];
let selectedId = null;
let editingId = null;
let staged = null;
let importSequence = 0;
let noticeTimer;
let graph;
let today;
let loadedValue;
let startupProblem = "";

try {
  loadedValue = localStorage.getItem(storageKey);
  tasks = loadedValue === null ? demoTasks() : readArchive(JSON.parse(loadedValue));
  if (loadedValue === null) {
    loadedValue = JSON.stringify(snapshot(tasks));
    localStorage.setItem(storageKey, loadedValue);
  }
} catch {
  startupProblem = "无法读取或初始化本机存档。可以使用备份恢复。";
}

function element(tag, className, content) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (content !== undefined) node.textContent = content;
  return node;
}

function icon(name) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("aria-hidden", "true");
  const use = document.createElementNS(svg.namespaceURI, "use");
  use.setAttribute("href", "#i-" + name);
  svg.append(use);
  return svg;
}

function button(label, className, action, iconName) {
  const node = element("button", className);
  node.type = "button";
  if (iconName) node.append(icon(iconName));
  node.append(document.createTextNode(label));
  node.addEventListener("click", action);
  return node;
}

function showMessage(node, message, error = false) {
  node.hidden = !message;
  node.classList.toggle("error", error);
  node.textContent = message;
}

function notice(message, error = false) {
  clearTimeout(noticeTimer);
  showMessage($("notice"), message, error);
  if (!error) noticeTimer = setTimeout(() => showMessage($("notice"), ""), 3800);
}

function save(next, { overwrite = false, select = selectedId, message = "已保存到本机。" } = {}) {
  const validated = readArchive(snapshot(next));
  const value = JSON.stringify(snapshot(validated));
  try {
    const currentValue = localStorage.getItem(storageKey);
    if (!overwrite && currentValue !== loadedValue) {
      throw Error("存档已在另一个页面更新，请重新打开后继续。");
    }
    if (!overwrite && startupProblem) throw Error("本机存档暂不可用，请先恢复有效备份。");
    localStorage.setItem(storageKey, value);
    loadedValue = value;
  } catch (problem) {
    if (problem.name === "Error") throw problem;
    throw Error("无法写入本机存档。请检查浏览器存储设置或可用空间。");
  }
  startupProblem = "";
  tasks = validated;
  selectedId = select;
  render();
  notice(message);
}

function state(task) {
  if (graph.effective.has(task.id)) return "done";
  return missing(task, graph).length ? "blocked" : "ready";
}

function overdue(task) {
  return task.date < today && state(task) !== "done";
}

function badge(task) {
  const status = state(task);
  const node = element("span", "badge " + status);
  node.append(element("span", "badge-dot"), labels[status]);
  return node;
}

function taskOptions(key) {
  return [...new Set(tasks.map(task => task[key]))].sort((a, b) => a.localeCompare(b, "zh-CN"));
}

function renderFilters() {
  for (const [key, label] of [["owner", "全部负责人"], ["phase", "全部阶段"]]) {
    const values = taskOptions(key);
    const select = $(key + "-filter");
    if (filters[key] && !values.includes(filters[key])) filters[key] = "";
    select.replaceChildren(new Option(label, ""), ...values.map(value => new Option(value, value)));
    select.value = filters[key];
  }
  document.querySelectorAll("button[data-status]").forEach(control => {
    control.setAttribute("aria-pressed", String(control.dataset.status === filters.status));
  });
}

function renderOverview() {
  const percent = tasks.length ? Math.round(100 * graph.effective.size / tasks.length) : 0;
  $("percentage").textContent = percent + "%";
  $("progress-bar").value = tasks.length ? 100 * graph.effective.size / tasks.length : 0;
  $("progress-count").textContent = graph.effective.size + " / " + tasks.length + " 项有效完成";
  for (const status of ["ready", "blocked", "late"]) {
    $(status + "-count").textContent = tasks.filter(task => status === "late" ? overdue(task) : state(task) === status).length;
  }
  const hasDemos = tasks.some(task => task.demo);
  $("demo-label").hidden = !hasDemos;
  $("demo-section").hidden = !hasDemos;
  $("current-date").textContent = new Intl.DateTimeFormat("zh-CN", {
    month: "long", day: "numeric", weekday: "long"
  }).format(new Date());
  $("storage-text").textContent = startupProblem ? "本机存档不可用" : "本机工作区";
}

function taskRow(task) {
  const row = element("li");
  const control = element("button", "task-row");
  control.type = "button";
  control.dataset.task = task.id;
  if (task.id === selectedId) control.setAttribute("aria-current", "true");
  control.addEventListener("click", () => showDetail(task.id, true));
  const name = element("span", "task-name");
  const title = element("span", "row-title");
  title.append(element("span", "", task.title));
  if (task.demo) title.append(element("span", "row-demo", "演示"));
  name.append(title, element("small", "", task.phase));
  const owner = element("span", "row-owner");
  owner.append(element("span", "avatar", Array.from(task.owner)[0]), element("span", "", task.owner));
  const date = element("time", overdue(task) ? "row-date is-late" : "row-date", task.date);
  date.dateTime = task.date;
  if (overdue(task)) date.append(element("small", "", "逾期"));
  control.append(name, owner, date, badge(task), icon("right"));
  row.append(control);
  return row;
}

function renderList() {
  renderFilters();
  const visible = tasks.filter(task => {
    const matchesStatus = filters.status === "all" || (filters.status === "late" ? overdue(task) : state(task) === filters.status);
    return matchesStatus && (!filters.owner || task.owner === filters.owner) && (!filters.phase || task.phase === filters.phase);
  });
  $("result-count").textContent = visible.length + " 项";
  $("tasks").replaceChildren(...visible.map(taskRow));
  showMessage($("empty-list"), visible.length ? "" : tasks.length ? "没有符合筛选条件的任务。" : "还没有任务。新增一项，开始安排筹备工作。");
}

function connectedList(ids) {
  const list = element("ul", "connection-list");
  for (const id of ids) {
    const task = graph.byId.get(id);
    const row = element("li");
    const jump = button("", "connection", () => showDetail(id, true));
    const text = element("span", "connection-name");
    text.append(element("strong", "", task.title), element("small", "", task.owner + " · " + labels[state(task)]));
    jump.append(text, icon("right"));
    row.append(jump);
    list.append(row);
  }
  return list;
}

function detailHeading(container, task) {
  const bar = element("div", "detail-bar");
  const label = element("span", "", "任务详情");
  label.prepend(icon("link"));
  const close = button("", "icon-btn", () => {
    if ($("mobile-dialog").open) $("mobile-dialog").close();
    else {
      const previous = selectedId;
      selectedId = null;
      renderList();
      renderDetail();
      document.querySelector('[data-task="' + previous + '"]')?.focus();
    }
  }, "close");
  close.setAttribute("aria-label", "关闭详情");
  bar.append(label, close);
  const title = element("h2", "", task.title);
  title.id = container === $("mobile-detail") ? "detail-title" : "side-title";
  title.tabIndex = -1;
  const meta = element("div", "detail-meta");
  meta.append(badge(task));
  if (overdue(task)) meta.append(element("span", "badge late", "已逾期"));
  if (task.demo) meta.append(element("span", "demo-label", "演示"));
  const facts = element("dl", "facts");
  for (const [key, value] of [["负责人", task.owner], ["阶段", task.phase], ["到期日", task.date]]) {
    const cell = element("div");
    cell.append(element("dt", "", key), element("dd", "", value));
    facts.append(cell);
  }
  return [bar, title, meta, facts];
}

function detailRelations(task) {
  const prerequisites = element("section", "detail-section");
  const blocked = missing(task, graph);
  const met = task.deps.filter(id => graph.effective.has(id));
  prerequisites.append(element("h3", "", "前置任务"));
  if (!task.deps.length) prerequisites.append(element("p", "muted", "这项任务没有前置要求。"));
  if (blocked.length) {
    prerequisites.append(element("p", "relation-label waiting", "等待完成 · " + blocked.length + " 项"), connectedList(blocked));
    if (task.done) prerequisites.append(element("p", "muted", "完成标记已保留，前置恢复后将重新计入进度。"));
  }
  if (met.length) prerequisites.append(element("p", "relation-label", "已满足 · " + met.length + " 项"), connectedList(met));
  const affected = element("section", "detail-section");
  const { direct, indirect } = impact(task.id, graph);
  const people = new Set([...direct, ...indirect].map(id => graph.byId.get(id).owner)).size;
  affected.append(element("h3", "", "延期影响"));
  if (direct.length) {
    affected.append(element("p", "muted", "可能波及 " + (direct.length + indirect.length) + " 项后续任务，涉及 " + people + " 位负责人。"));
    affected.append(element("p", "relation-label", "直接后续 · " + direct.length + " 项"), connectedList(direct));
    if (indirect.length) affected.append(element("p", "relation-label", "间接后续 · " + indirect.length + " 项"), connectedList(indirect));
  } else affected.append(element("p", "muted", "暂无后续任务。"));
  return [prerequisites, affected];
}

function renderDetail() {
  const container = mobile.matches ? $("mobile-detail") : $("side-detail");
  const other = mobile.matches ? $("side-detail") : $("mobile-detail");
  other.replaceChildren();
  const task = graph.byId.get(selectedId);
  if (!task) {
    if ($("mobile-dialog").open) $("mobile-dialog").close();
    container.replaceChildren(element("div", "detail-placeholder", "选择一项任务查看前置关系和延期影响。"));
    return;
  }
  const actions = element("div", "detail-actions");
  const actionError = element("p", "error");
  actionError.setAttribute("role", "alert");
  actionError.hidden = true;
  actions.append(button("编辑任务", "secondary", () => openEditor(task), "edit"));
  if (task.done || state(task) === "ready") {
    actions.append(button(task.done ? "重开任务" : "标记完成", "primary", () => {
      try {
        save(tasks.map(entry => entry.id === task.id ? { ...entry, done: !entry.done } : entry),
          { message: task.done ? "任务已重开，关联进度已更新。" : "已标记完成，关联进度已更新。" });
        container.querySelector("h2")?.focus({ preventScroll: true });
      } catch (error) {
        showMessage(actionError, error.message, true);
      }
    }, task.done ? null : "check"));
  }
  container.replaceChildren(...detailHeading(container, task), actions, actionError, ...detailRelations(task));
}

function showDetail(id, focusTitle = false) {
  selectedId = id;
  // Update selection in place so the dialog can return focus to the invoking row.
  document.querySelectorAll("[data-task]").forEach(row => {
    if (row.dataset.task === id) row.setAttribute("aria-current", "true");
    else row.removeAttribute("aria-current");
  });
  renderDetail();
  const dialog = $("mobile-dialog");
  if (mobile.matches && !dialog.open) dialog.showModal();
  if (mobile.matches) dialog.scrollTop = 0;
  if (focusTitle || mobile.matches) {
    const title = $(mobile.matches ? "detail-title" : "side-title");
    title?.focus({ preventScroll: true });
    if (!mobile.matches) title?.scrollIntoView({ block: "nearest" });
  }
}

function render() {
  today = localDate();
  graph = analyze(tasks);
  if (!graph.byId.has(selectedId)) selectedId = null;
  renderOverview();
  renderList();
  renderDetail();
}

function openEditor(task) {
  editingId = task?.id ?? null;
  $("editor-title").textContent = task ? "编辑任务" : "新增任务";
  $("task-name").value = task?.title ?? "";
  $("task-owner").value = task?.owner ?? "";
  $("task-phase").value = task?.phase ?? "";
  $("task-date").value = task?.date ?? today;
  $("owners").replaceChildren(...taskOptions("owner").map(value => new Option(value)));
  $("phases").replaceChildren(...taskOptions("phase").map(value => new Option(value)));
  const choices = tasks.filter(entry => entry.id !== editingId).map(entry => {
    const label = element("label", "choice");
    const input = element("input");
    input.type = "checkbox";
    input.name = "deps";
    input.value = entry.id;
    input.checked = task?.deps.includes(entry.id) ?? false;
    label.append(input, element("span", "", entry.title + " · " + entry.owner + (entry.demo ? " · 演示" : "")));
    return label;
  });
  $("dependency-options").replaceChildren(...(choices.length ? choices : [element("p", "muted", "暂无可选的前置任务。")]));
  showMessage($("edit-error"), "");
  $("editor").showModal();
}

$("task-form").addEventListener("submit", event => {
  event.preventDefault();
  const previous = graph.byId.get(editingId);
  const id = editingId ?? ("task-" + Array.from(crypto.getRandomValues(new Uint32Array(4)), value => value.toString(16).padStart(8, "0")).join(""));
  const task = {
    id, title: $("task-name").value.trim(), owner: $("task-owner").value.trim(),
    phase: $("task-phase").value.trim(), date: $("task-date").value,
    done: previous?.done ?? false, demo: previous?.demo ?? false,
    deps: new FormData(event.currentTarget).getAll("deps")
  };
  try {
    save(previous ? tasks.map(entry => entry.id === id ? task : entry) : [...tasks, task], { select: id });
    $("editor").close();
    showDetail(id, true);
  } catch (error) {
    showMessage($("edit-error"), error.message, true);
    $("edit-error").scrollIntoView({ block: "nearest" });
  }
});

function resetImport() {
  importSequence++;
  staged = null;
  $("import-file").value = "";
  $("restore").hidden = true;
  showMessage($("backup-message"), "");
}

$("import-file").addEventListener("change", async event => {
  const sequence = ++importSequence;
  staged = null;
  $("restore").hidden = true;
  const file = event.currentTarget.files[0];
  showMessage($("backup-message"), file ? "正在检查备份…" : "");
  if (!file) return;
  try {
    if (file.size > 16 * 1024 * 1024) throw Error("备份文件超过 16 MB。");
    const content = await file.text();
    if (sequence !== importSequence) return;
    staged = readArchive(JSON.parse(content.replace(/^\uFEFF/, "")));
    showMessage($("backup-message"), "校验通过，备份含 " + staged.length + " 项任务。");
    $("restore").hidden = false;
  } catch (error) {
    if (sequence !== importSequence) return;
    showMessage($("backup-message"), error instanceof SyntaxError ? "文件不是有效的 JSON 备份。" : error.message, true);
  }
});

$("restore").addEventListener("click", () => {
  if (!staged || !confirm("将用备份里的 " + staged.length + " 项任务替换当前 " + tasks.length + " 项任务。确定恢复吗？")) return;
  try {
    save(staged, { overwrite: true, select: null, message: "已恢复备份。" });
    filters.owner = filters.phase = "";
    filters.status = "all";
    renderList();
    $("backup").close();
  } catch (error) {
    showMessage($("backup-message"), error.message, true);
  }
});

$("export").addEventListener("click", () => {
  const url = URL.createObjectURL(new Blob([JSON.stringify(snapshot(tasks))], { type: "application/json" }));
  const link = element("a");
  link.href = url;
  link.download = "choubeitai-" + localDate() + ".json";
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  showMessage($("backup-message"), "已生成备份文件。");
});

$("clear-demo").addEventListener("click", () => {
  const real = tasks.filter(task => !task.demo);
  const dependent = real.find(task => task.deps.some(id => graph.byId.get(id).demo));
  if (dependent) {
    showMessage($("backup-message"), "「" + dependent.title + "」引用了演示任务。请先在任务详情中移除这项前置关系。", true);
    return;
  }
  if (!confirm("确定清除所有演示任务吗？")) return;
  try {
    save(real, { message: "已清除演示任务。" });
    $("backup").close();
  } catch (error) {
    showMessage($("backup-message"), error.message, true);
  }
});

for (const key of ["owner", "phase"]) {
  $(key + "-filter").addEventListener("change", event => {
    filters[key] = event.currentTarget.value;
    renderList();
  });
}

document.querySelectorAll("[data-status]").forEach(control => control.addEventListener("click", () => {
  filters.status = control.dataset.status;
  renderList();
  if (control.classList.contains("metric")) $("task-list").scrollIntoView({ block: "nearest" });
}));

function updateNavigation() {
  document.querySelectorAll(".rail nav a").forEach(link => {
    const active = link.hash === (location.hash === "#task-list" ? "#task-list" : "#overview");
    link.classList.toggle("current", active);
    if (active) link.setAttribute("aria-current", "location");
    else link.removeAttribute("aria-current");
  });
}
window.addEventListener("hashchange", updateNavigation);
updateNavigation();

document.querySelectorAll("[data-close]").forEach(control => control.addEventListener("click", () => control.closest("dialog").close()));
document.querySelectorAll("[data-backup]").forEach(control => control.addEventListener("click", () => {
  resetImport();
  $("backup").showModal();
}));
$("backup").addEventListener("close", resetImport);
$("new-task").addEventListener("click", () => openEditor());
mobile.addEventListener("change", () => {
  if (!mobile.matches && $("mobile-dialog").open) $("mobile-dialog").close();
  renderDetail();
});
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && today !== localDate()) render();
});
if (!mobile.matches) selectedId = tasks.find(task => !task.done && task.deps.length)?.id ?? tasks[0]?.id ?? null;
render();
if (startupProblem) notice(startupProblem, true);
