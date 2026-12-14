'use strict';

const $ = selector => document.querySelector(selector);
const directory = location.pathname.replace(/[^/]*$/, '');
const storageKey = '筹备台:v1:' + directory;
const maxTasks = 400;
const standardStages = ['筹划', '制作', '执行', '收尾'];
const statusNames = { ready: '可开工', waiting: '等待前置', done: '已完成', late: '已逾期' };
const editor = $('#editor');
const backup = $('#backup');
const openTasks = new Set();
let plan;
let storedValue = null;
let editing = null;
let pendingBackup = null;
let noticeTimer;
let loadProblem = '';
let renderedDay;

function dateKey(offset = 0) {
  const date = new Date();
  date.setDate(date.getDate() + offset);
  const pad = value => String(value).padStart(2, '0');
  return [date.getFullYear(), pad(date.getMonth() + 1), pad(date.getDate())].join('-');
}

function demoPlan() {
  const entries = [
    ['确认活动场地', '林夏', '筹划', -3, false, []],
    ['定稿活动主视觉', '周禾', '制作', -1, false, ['demo-a']],
    ['锁定活动流程', '陈屿', '筹划', 2, true, []],
    ['上线报名页面', '许橙', '制作', 4, false, ['demo-b', 'demo-c']],
    ['准备签到物料', '周禾', '执行', 6, false, ['demo-b', 'demo-d']],
    ['确认摄影档期', '林夏', '筹划', 2, false, []],
    ['完成现场彩排', '陈屿', '执行', 8, false, ['demo-e', 'demo-f']],
    ['整理活动预算', '许橙', '筹划', -4, true, []]
  ];
  return { version: 1, tasks: entries.map(([name, owner, stage, day, done, deps], index) => ({
    id: 'demo-' + String.fromCharCode(97 + index), name, owner, stage, due: dateKey(day), done, deps, demo: true
  })) };
}

function node(tag, className = '', content) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (content !== undefined) element.textContent = content;
  return element;
}

function action(text, css, callback) {
  const button = node('button', css, text);
  button.type = 'button';
  button.addEventListener('click', callback);
  return button;
}

function announce(message) {
  const notice = $('#notice');
  notice.textContent = message;
  notice.hidden = false;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => { notice.hidden = true; }, 5000);
}

function validDate(value) {
  if (typeof value !== 'string' || !/^[1-9][0-9]{3}-[0-9]{2}-[0-9]{2}$/.test(value)) return false;
  const date = new Date(value + 'T00:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function validate(input) {
  if (!input || input.version !== 1 || !Array.isArray(input.tasks)) throw Error('无法识别备份格式。');
  if (input.tasks.length > maxTasks) throw Error('一份计划最多可保存 ' + maxTasks + ' 项任务。');
  const textField = (value, limit) => typeof value === 'string' && value.trim() && value.length <= limit;
  const ids = new Set();
  const tasks = input.tasks.map(task => {
    if (!task || typeof task.id !== 'string' || !/^[a-zA-Z0-9-]{1,80}$/.test(task.id) || ids.has(task.id)) {
      throw Error('任务标识无效或重复。');
    }
    ids.add(task.id);
    if (!textField(task.name, 80) || !textField(task.owner, 30) || !textField(task.stage, 30) ||
        !validDate(task.due) || typeof task.done !== 'boolean' || typeof task.demo !== 'boolean') {
      throw Error('任务资料不完整，或名称、负责人、阶段、日期有误。');
    }
    if (!Array.isArray(task.deps) || task.deps.length > maxTasks ||
        task.deps.some(id => typeof id !== 'string') || new Set(task.deps).size !== task.deps.length) {
      throw Error('前置任务有误或重复。');
    }
    const { id, name, owner, stage, due, done, deps, demo } = task;
    return { id, name: name.trim(), owner: owner.trim(), stage: stage.trim(), due, done, deps, demo };
  });
  const lookup = new Map(tasks.map(task => [task.id, task]));
  const visiting = new Set();
  const checked = new Set();
  function check(id) {
    if (visiting.has(id)) throw Error('前置关系形成了循环。请移除其中一项前置。');
    if (checked.has(id)) return;
    const task = lookup.get(id);
    if (!task) throw Error('有前置任务已缺失。');
    visiting.add(id);
    task.deps.forEach(check);
    visiting.delete(id);
    checked.add(id);
  }
  tasks.forEach(task => check(task.id));
  return { version: 1, tasks };
}

function model(day) {
  const byId = new Map(plan.tasks.map(task => [task.id, task]));
  const completed = new Map();
  const children = new Map(plan.tasks.map(task => [task.id, []]));
  function isComplete(id) {
    if (!completed.has(id)) {
      const task = byId.get(id);
      completed.set(id, task.done && task.deps.every(isComplete));
    }
    return completed.get(id);
  }
  const rows = plan.tasks.map(task => {
    const blockers = task.deps.filter(id => !isComplete(id));
    task.deps.forEach(id => children.get(id).push(task.id));
    const status = isComplete(task.id) ? 'done' : blockers.length ? 'waiting' : 'ready';
    return { ...task, blockers, status, late: status !== 'done' && task.due < day };
  });
  function downstream(id) {
    const seen = new Set();
    const queue = [...children.get(id)];
    for (let index = 0; index < queue.length; index++) {
      const child = queue[index];
      if (seen.has(child)) continue;
      seen.add(child);
      queue.push(...children.get(child));
    }
    return rows.filter(row => seen.has(row.id));
  }
  return { rows, byId: new Map(rows.map(row => [row.id, row])), children, downstream };
}

function load() {
  let readable = false;
  try {
    storedValue = localStorage.getItem(storageKey);
    readable = true;
    loadProblem = '';
    if (storedValue !== null) {
      plan = validate(JSON.parse(storedValue));
      return;
    }
    plan = demoPlan();
    const initial = JSON.stringify(plan);
    localStorage.setItem(storageKey, initial);
    storedValue = initial;
  } catch {
    loadProblem = readable && storedValue !== null
      ? '无法读取现有计划。可从备份恢复。'
      : '浏览器存储不可用，计划可能无法保存。';
    plan = readable && storedValue !== null ? { version: 1, tasks: [] } : demoPlan();
  }
}

function save(next, replacing = false) {
  const clean = validate(next);
  if (loadProblem && storedValue !== null && !replacing) throw Error(loadProblem);
  try {
    if (localStorage.getItem(storageKey) !== storedValue) throw Error('changed');
    const serialized = JSON.stringify(clean);
    localStorage.setItem(storageKey, serialized);
    storedValue = serialized;
  } catch (error) {
    if (error.message === 'changed') throw Error('计划已在另一个窗口更新。请刷新后再操作。');
    throw Error('保存失败。请检查浏览器存储空间和设置。');
  }
  loadProblem = '';
  plan = clean;
}

function setOptions(select, items, placeholder) {
  const value = select.value;
  select.replaceChildren(new Option(placeholder, ''), ...items.map(text => new Option(text, text)));
  select.value = items.includes(value) ? value : '';
}

function filteredBy(row, status) {
  if (!status) return true;
  return status === 'late' ? row.late : row.status === status;
}

function jumpTo(id) {
  for (const filter of ['#status-filter', '#owner-filter', '#stage-filter']) $(filter).value = '';
  openTasks.clear();
  openTasks.add(id);
  render();
  focusTask(id, true);
}

function focusTask(id, reveal) {
  const summary = document.getElementById('task-' + id)?.querySelector('summary');
  if (!summary) return;
  summary.focus({ preventScroll: true });
  const bounds = summary.getBoundingClientRect();
  const viewportBottom = window.visualViewport?.height ?? window.innerHeight;
  if (reveal && (bounds.top < 0 || bounds.bottom > viewportBottom - 140)) {
    summary.scrollIntoView({ block: 'center' });
  }
}

function relatedTask(row) {
  const text = row.name + ' · ' + row.owner + ' · ' + statusNames[row.status] + (row.late ? ' · 已逾期' : '');
  return action(text, 'link-button related', () => jumpTo(row.id));
}

function taskRow(row, data) {
  const details = node('details', 'task');
  details.id = 'task-' + row.id;
  details.open = openTasks.has(row.id);
  const summary = node('summary');
  const info = node('div', 'task-info');
  const title = node('span', 'task-title');
  title.append(node('span', 'task-name', row.name));
  if (row.demo) title.append(node('small', 'demo-label', '演示'));
  const meta = node('span', 'meta');
  const owner = node('span', 'row-owner');
  const avatar = node('span', 'avatar', Array.from(row.owner)[0]);
  avatar.setAttribute('aria-hidden', 'true');
  owner.append(avatar, node('span', '', row.owner));
  const due = node('time', 'row-due' + (row.late ? ' late' : ''), row.due);
  due.dateTime = row.due;
  if (row.late) due.append(node('span', 'late-label', '逾期'));
  meta.append(owner, node('span', 'row-stage', row.stage), due);
  info.append(title, meta);
  const status = node('span', 'badge ' + row.status, statusNames[row.status]);
  summary.append(info, status, node('span', 'chevron'));
  details.append(summary);
  if (details.open) details.append(taskDetails(row, data));
  summary.addEventListener('click', event => {
    event.preventDefault();
    const wasOpen = details.open;
    openTasks.clear();
    if (!wasOpen) openTasks.add(row.id);
    render();
    focusTask(row.id, !wasOpen);
  });
  return details;
}

function taskDetails(row, data) {
  const content = node('div', 'task-content');
  const relations = node('div', 'relations');
  const before = node('section');
  const after = node('section');
  const next = data.downstream(row.id);
  before.append(node('h3', '', row.blockers.length ? '等待 ' + row.blockers.length + ' 项前置' : '前置任务'));
  if (row.deps.length) {
    const prerequisiteIds = [...row.blockers, ...row.deps.filter(id => !row.blockers.includes(id))];
    before.append(...prerequisiteIds.map(id => relatedTask(data.byId.get(id))));
  } else before.append(node('p', 'hint', '无前置任务'));
  after.append(node('h3', '', next.length ? '影响 ' + next.length + ' 项后续' : '后续影响'));
  if (next.length) {
    after.append(...next.map(item => {
      const direct = data.children.get(row.id).includes(item.id);
      const link = relatedTask(item);
      if (!direct) link.append(node('span', 'indirect', ' · 间接'));
      return link;
    }));
  } else after.append(node('p', 'hint', '没有关联的后续任务'));
  relations.append(before, after);
  content.append(relations);
  if (row.done && row.status === 'waiting') content.append(node('p', 'hint', '前置完成后，本任务的完成记录会重新生效。'));
  const actions = node('div', 'task-actions');
  if (row.status === 'ready' || row.done) {
    const toggleLabel = { ready: '标记完成', done: '重新打开', waiting: '撤销完成记录' };
    actions.append(action(toggleLabel[row.status], 'button primary', () => toggleDone(row)));
  }
  actions.append(action('编辑任务', 'button', () => editTask(row.id)));
  content.append(actions);
  return content;
}

function render() {
  renderedDay = dateKey();
  const data = model(renderedDay);
  const { rows } = data;
  const done = rows.filter(row => row.status === 'done').length;
  const percent = rows.length ? Math.round(100 * done / rows.length) : 0;
  const hasDemo = rows.some(row => row.demo);
  $('#progress').value = percent;
  $('#progress-value').textContent = percent + '%';
  $('#progress-caption').textContent = '已完成 ' + done + ' / ' + rows.length + ' 项';
  $('#demo-bar').hidden = !hasDemo;
  const owners = [...new Set(rows.map(row => row.owner))].sort((a, b) => a.localeCompare(b, 'zh-CN'));
  const stages = [...new Set(rows.map(row => row.stage))];
  setOptions($('#owner-filter'), owners, '全部负责人');
  setOptions($('#stage-filter'), stages, '全部阶段');
  const statusFilter = $('#status-filter');
  const owner = $('#owner-filter').value;
  const stage = $('#stage-filter').value;
  const statuses = ['ready', 'waiting', 'late'];
  $('#metrics').replaceChildren(...statuses.map(status => {
    const count = rows.filter(row => filteredBy(row, status)).length;
    const metric = action('', 'metric ' + status, () => {
      statusFilter.value = statusFilter.value === status ? '' : status;
      render();
      $('.metric.' + status).focus({ preventScroll: true });
    });
    metric.setAttribute('aria-pressed', String(statusFilter.value === status));
    metric.setAttribute('aria-label', statusNames[status] + ' ' + count + ' 项');
    const icon = node('span', 'metric-icon', { ready: '↗', waiting: '◷', late: '!' }[status]);
    icon.setAttribute('aria-hidden', 'true');
    metric.append(icon, node('span', 'metric-name', statusNames[status]), node('strong', '', count));
    return metric;
  }));

  const visible = rows.filter(row => filteredBy(row, statusFilter.value) &&
    (!owner || row.owner === owner) && (!stage || row.stage === stage));
  $('#result-count').textContent = '显示 ' + visible.length + ' / ' + rows.length + ' 项任务';
  const list = $('#task-list');
  list.replaceChildren(...visible.map(row => taskRow(row, data)));
  if (!visible.length) {
    const empty = node('div', 'empty', rows.length ? '没有符合筛选条件的任务。' : '还没有任务。新建第一项，开始安排筹备工作。');
    if (rows.length) empty.append(action('清除筛选', 'link-button', resetFilters));
    list.append(empty);
  }

  const priority = rows.filter(row => row.late).map(row => ({
    row, affected: data.downstream(row.id).filter(item => item.status !== 'done').length
  })).sort((a, b) => b.affected - a.affected || a.row.due.localeCompare(b.row.due)).slice(0, 3);
  const attention = $('#attention-list');
  attention.replaceChildren(...priority.map(({ row, affected }) => {
    const button = action('', 'attention-item', () => jumpTo(row.id));
    const copy = node('span', 'attention-copy');
    const reason = affected ? '影响 ' + affected + ' 项未完成任务' : '没有未完成的后续任务';
    copy.append(node('strong', '', row.name), node('small', '', row.owner + ' · ' + reason));
    const marker = node('span', 'attention-marker', '↳');
    const arrow = node('span', 'attention-arrow', '›');
    marker.setAttribute('aria-hidden', 'true');
    arrow.setAttribute('aria-hidden', 'true');
    button.append(marker, copy, arrow);
    return button;
  }));
  if (!priority.length) attention.append(node('p', 'empty', '当前没有逾期任务。'));
}

function resetFilters() {
  for (const filter of ['#status-filter', '#owner-filter', '#stage-filter']) $(filter).value = '';
  render();
  $('#status-filter').focus({ preventScroll: true });
}

function toggleDone(row) {
  try {
    save({ version: 1, tasks: plan.tasks.map(task => task.id === row.id ? { ...task, done: !task.done } : task) });
    render();
    const summary = document.getElementById('task-' + row.id)?.querySelector('summary');
    (summary || $('#status-filter')).focus({ preventScroll: true });
    const feedback = {
      ready: '任务已完成，后续状态已更新。',
      done: '任务已重新打开，后续状态已更新。',
      waiting: '已撤销完成记录。'
    };
    announce(feedback[row.status]);
  } catch (error) { announce(error.message); }
}

function editTask(id = null) {
  editing = id;
  const task = plan.tasks.find(item => item.id === id);
  $('#editor-title').textContent = task ? '编辑任务' : '新建任务';
  $('#task-name').value = task?.name ?? '';
  $('#task-owner').value = task?.owner ?? '';
  $('#task-stage').value = task?.stage ?? ($('#stage-filter').value || '筹划');
  $('#task-due').value = task?.due ?? dateKey();
  $('#stages').replaceChildren(...[...new Set([...standardStages, ...plan.tasks.map(item => item.stage)])].map(stage => new Option(stage)));
  $('#delete-task').hidden = !task;
  $('#editor-error').hidden = true;
  const candidates = $('#candidates');
  candidates.replaceChildren(...plan.tasks.filter(item => item.id !== id).map(item => {
    const label = node('label', 'candidate');
    const checkbox = node('input');
    checkbox.type = 'checkbox';
    checkbox.value = item.id;
    checkbox.checked = task?.deps.includes(item.id) ?? false;
    label.append(checkbox, node('span', '', item.name + ' · ' + item.owner + ' · ' + item.stage + ' · ' + item.due));
    return label;
  }));
  if (!candidates.childElementCount) candidates.append(node('p', 'hint', '暂无可选任务'));
  editor.showModal();
  $('#task-name').focus();
}

function editorError(message) {
  $('#editor-error').textContent = message;
  $('#editor-error').hidden = false;
}

$('#task-form').addEventListener('submit', event => {
  event.preventDefault();
  try {
    const existing = plan.tasks.find(task => task.id === editing);
    if (editing && !existing) throw Error('这项任务已被删除。');
    const id = existing?.id ?? ('task-' + Array.from(crypto.getRandomValues(new Uint32Array(3)), number => number.toString(36)).join('-'));
    const task = {
      id, name: $('#task-name').value, owner: $('#task-owner').value, stage: $('#task-stage').value,
      due: $('#task-due').value, done: existing?.done ?? false, demo: existing?.demo ?? false,
      deps: [...document.querySelectorAll('#candidates input:checked')].map(input => input.value)
    };
    const tasks = existing ? plan.tasks.map(item => item.id === id ? task : item) : [...plan.tasks, task];
    save({ version: 1, tasks });
    editor.close();
    jumpTo(id);
    announce(existing ? '任务已更新。' : '任务已创建。');
  } catch (error) { editorError(error.message); }
});

$('#delete-task').addEventListener('click', () => {
  const referenced = plan.tasks.filter(task => task.deps.includes(editing));
  if (referenced.length) {
    editorError('请先在以下任务中移除此项前置：' + referenced.map(task => task.name).join('、') + '。');
    return;
  }
  if (!confirm('删除这项任务？')) return;
  try {
    save({ version: 1, tasks: plan.tasks.filter(task => task.id !== editing) });
    openTasks.delete(editing);
    editor.close();
    render();
    $('#new-task').focus({ preventScroll: true });
    announce('任务已删除。');
  } catch (error) { editorError(error.message); }
});

$('#clear-demo').addEventListener('click', () => {
  const samples = new Set(plan.tasks.filter(task => task.demo).map(task => task.id));
  const affected = plan.tasks.filter(task => !task.demo && task.deps.some(id => samples.has(id)));
  const impact = affected.length ? '同时会移除 ' + affected.length + ' 项自建任务的演示前置关系。' : '';
  if (!confirm('清除所有演示任务？' + impact)) return;
  try {
    const tasks = plan.tasks.filter(task => !task.demo)
      .map(task => ({ ...task, deps: task.deps.filter(id => !samples.has(id)) }));
    save({ version: 1, tasks });
    openTasks.clear();
    render();
    $('#new-task').focus({ preventScroll: true });
    announce('已清除演示任务。');
  } catch (error) { announce(error.message); }
});

function resetBackup() {
  pendingBackup = null;
  $('#backup-file').value = '';
  $('#restore').disabled = true;
  $('#backup-message').textContent = '';
}

$('#backup-open').addEventListener('click', () => {
  resetBackup();
  backup.showModal();
});
$('#export').addEventListener('click', () => {
  if (loadProblem && storedValue !== null) {
    $('#backup-message').textContent = loadProblem;
    return;
  }
  const blob = new Blob([JSON.stringify(plan, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = node('a');
  link.href = url;
  link.download = '筹备台备份-' + dateKey() + '.json';
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 3000);
});
$('#backup-file').addEventListener('change', async event => {
  const file = event.target.files[0];
  const message = $('#backup-message');
  pendingBackup = null;
  $('#restore').disabled = true;
  message.textContent = '';
  if (!file) return;
  try {
    if (file.size > 10 * 1024 * 1024) throw Error('备份文件超出 10 MB。');
    const raw = await file.text();
    if (event.target.files[0] !== file || !backup.open) return;
    let incoming;
    try { incoming = JSON.parse(raw); } catch { throw Error('文件不是有效的 JSON 备份。'); }
    pendingBackup = validate(incoming);
    message.textContent = '备份有 ' + pendingBackup.tasks.length + ' 项任务。确认后将替换当前 ' + plan.tasks.length + ' 项任务。';
    $('#restore').disabled = false;
  } catch (error) {
    if (event.target.files[0] === file && backup.open) message.textContent = error.message;
  }
});
$('#restore').addEventListener('click', () => {
  if (!pendingBackup) return;
  try {
    save(pendingBackup, true);
    resetBackup();
    backup.close();
    openTasks.clear();
    resetFilters();
    announce('计划已从备份恢复。');
  } catch (error) { $('#backup-message').textContent = error.message; }
});

for (const button of document.querySelectorAll('[data-close]')) {
  button.addEventListener('click', () => button.closest('dialog').close());
}
for (const filter of document.querySelectorAll('.filters select')) filter.addEventListener('change', render);
$('#new-task').addEventListener('click', () => editTask());
window.addEventListener('storage', event => {
  if (event.key !== storageKey && event.key !== null) return;
  if (editor.open || backup.open) { announce('另一个窗口更新了计划。关闭当前窗口后刷新页面。'); return; }
  load();
  render();
  if (loadProblem) announce(loadProblem);
});
window.addEventListener('focus', () => { if (renderedDay !== dateKey()) render(); });
load();
render();
if (loadProblem) announce(loadProblem);
