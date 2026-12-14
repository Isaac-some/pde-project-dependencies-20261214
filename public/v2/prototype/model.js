"use strict";

const fields = { id: 100, title: 120, owner: 48, phase: 48 };
const taskLimit = 2000;

function validDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000")) return false;
  const date = new Date(value + "T00:00:00Z");
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function analyze(tasks) {
  const byId = new Map(tasks.map(task => [task.id, task]));
  const downstream = new Map(tasks.map(task => [task.id, []]));
  const remaining = new Map();
  const queue = [];
  for (const task of tasks) {
    remaining.set(task.id, task.deps.length);
    if (!task.deps.length) queue.push(task.id);
    for (const dependency of task.deps) {
      if (dependency === task.id) throw Error("任务不能把自己设为前置。");
      if (!byId.has(dependency)) throw Error("有前置任务引用不存在的任务。");
      downstream.get(dependency).push(task.id);
    }
  }
  const effective = new Set();
  for (let i = 0; i < queue.length; i++) {
    const id = queue[i];
    const task = byId.get(id);
    if (task.done && task.deps.every(dependency => effective.has(dependency))) effective.add(id);
    for (const next of downstream.get(id)) {
      const count = remaining.get(next) - 1;
      remaining.set(next, count);
      if (count === 0) queue.push(next);
    }
  }
  if (queue.length !== tasks.length) throw Error("这组前置关系会形成循环，请调整后再保存。");
  return { byId, downstream, effective };
}

function readArchive(data) {
  if (!data || data.version !== 1 || !Array.isArray(data.tasks) || data.tasks.length > taskLimit) {
    throw Error("请选择筹备台 JSON 备份，最多支持 " + taskLimit + " 项任务。");
  }
  const seen = new Set();
  const tasks = data.tasks.map(entry => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) throw Error("备份中有任务格式不正确。");
    for (const [name, limit] of Object.entries(fields)) {
      const value = entry[name];
      if (typeof value !== "string" || !value.trim() || value !== value.trim() || value.length > limit || /[\u0000-\u001f\u007f]/.test(value)) {
        throw Error("任务名称、负责人、阶段或标识格式不正确。");
      }
    }
    if (!/^[a-zA-Z0-9_-]+$/.test(entry.id) || seen.has(entry.id)) throw Error("任务标识无效或重复。");
    seen.add(entry.id);
    if (!validDate(entry.date) || typeof entry.done !== "boolean" || typeof entry.demo !== "boolean" ||
        !Array.isArray(entry.deps) || entry.deps.length > taskLimit ||
        !entry.deps.every(id => typeof id === "string") || new Set(entry.deps).size !== entry.deps.length) {
      throw Error("任务日期、完成状态或前置任务格式不正确。");
    }
    const { id, title, owner, phase, date, done, demo, deps } = entry;
    return { id, title, owner, phase, date, done, demo, deps };
  });
  analyze(tasks);
  return tasks;
}

function missing(task, graph) {
  return task.deps.filter(id => !graph.effective.has(id));
}

function impact(id, graph) {
  const direct = graph.downstream.get(id);
  const visited = new Set(direct);
  const queue = direct.slice();
  for (let i = 0; i < queue.length; i++) {
    for (const next of graph.downstream.get(queue[i])) {
      if (!visited.has(next)) {
        visited.add(next);
        queue.push(next);
      }
    }
  }
  return { direct, indirect: queue.slice(direct.length) };
}

function localDate(offset = 0) {
  const date = new Date();
  date.setDate(date.getDate() + offset);
  return [String(date.getFullYear()).padStart(4, "0"), String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0")].join("-");
}

function demoTasks() {
  return [
    ["brief", "确认活动主题与流程", "周宁", "前期筹备", -6, true, []],
    ["venue", "确认场地与平面布局", "许晓", "前期筹备", -4, true, ["brief"]],
    ["budget", "确认物料预算", "林青", "前期筹备", -3, true, ["brief"]],
    ["design", "定稿导视与活动物料", "林青", "物料准备", -1, false, ["venue", "budget"]],
    ["rehearse", "确认现场分工与彩排", "许晓", "现场执行", 1, false, ["venue"]],
    ["print", "下单制作并核对样品", "陈牧", "物料准备", 2, false, ["design"]],
    ["setup", "完成现场搭建", "陈牧", "现场执行", 3, false, ["print", "rehearse"]],
    ["wrap", "整理活动复盘与归档", "周宁", "活动收尾", 6, false, ["setup"]]
  ].map(([id, title, owner, phase, offset, done, deps]) => ({
    id, title, owner, phase, date: localDate(offset), done, demo: true, deps
  }));
}
