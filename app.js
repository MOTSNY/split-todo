(function () {
  'use strict';

  const STORAGE_KEY = 'split-do-state-v1';
  const MAX_HISTORY = 40;
  const MIN_MS = 60000;

  /* ---------- icons ---------- */

  const ICON = {
    grip: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="9" cy="6" r="1.8"/><circle cx="15" cy="6" r="1.8"/><circle cx="9" cy="12" r="1.8"/><circle cx="15" cy="12" r="1.8"/><circle cx="9" cy="18" r="1.8"/><circle cx="15" cy="18" r="1.8"/></svg>',
    edit: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4z"/><path d="M13.5 6.5l4 4"/></svg>',
    trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16"/><path d="M9 7V4h6v3"/><path d="M6 7l1 13h10l1-13"/><path d="M10 11v6"/><path d="M14 11v6"/></svg>',
    plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
    undo: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 14L4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 6 6v2"/></svg>',
    clock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2.5"/><path d="M9 2h6"/><path d="M12 2v3"/></svg>',
  };

  /* ---------- formatting ---------- */

  const pad2 = (n) => String(n).padStart(2, '0');
  const byId = (id) => document.getElementById(id);
  const ESC_MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ESC_MAP[c]);
  const floorSec = (ms) => Math.floor(Math.max(0, ms) / 1000) * 1000;

  function fmtSpan(ms) {
    const total = Math.floor(Math.max(0, ms) / 1000);
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    return h > 0 ? h + ':' + pad2(m) + ':' + pad2(s) : m + ':' + pad2(s);
  }

  function fmtWords(ms) {
    const totalMin = Math.round(ms / MIN_MS);
    const h = Math.floor(totalMin / 60);
    const m = totalMin % 60;
    if (h && m) return h + ' ч ' + m + ' мин';
    if (h) return h + ' ч';
    return m + ' мин';
  }

  function fmtDelta(diff) {
    if (diff === 0) return '0:00';
    return (diff > 0 ? '+' : '\u2212') + fmtSpan(Math.abs(diff));
  }

  function deltaClass(diff) {
    return diff > 0 ? 'behind' : diff < 0 ? 'ahead' : 'even';
  }

  function deltaCaption(diff, forFinish) {
    if (diff < 0) return forFinish ? 'быстрее плана' : 'впереди плана';
    if (diff > 0) return forFinish ? 'медленнее плана' : 'отстаём от плана';
    return 'точно по плану';
  }

  function startOfDay(d) {
    return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  }

  function dayDiffFromToday(ts) {
    return Math.round((startOfDay(new Date(ts)) - startOfDay(new Date())) / 86400000);
  }

  function fmtTime(ts) {
    const d = new Date(ts);
    return pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }

  function fmtWhen(ts, shortToday) {
    const d = new Date(ts);
    const time = pad2(d.getHours()) + ':' + pad2(d.getMinutes());
    const diff = dayDiffFromToday(ts);
    if (diff === 0) return shortToday ? time : 'сегодня ' + time;
    if (diff === 1) return 'завтра ' + time;
    if (diff === -1) return 'вчера ' + time;
    return pad2(d.getDate()) + '.' + pad2(d.getMonth() + 1) + ' ' + time;
  }

  function fmtAt(ts) {
    return dayDiffFromToday(ts) === 0 ? fmtTime(ts) : fmtWhen(ts, false);
  }

  function toLocalInputValue(ts) {
    const d = new Date(ts);
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + 'T' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }

  /* ---------- state ---------- */

  let idCounter = 0;
  function genId() {
    idCounter += 1;
    return 't' + Date.now().toString(36) + idCounter.toString(36) + Math.random().toString(36).slice(2, 5);
  }

  function defaultState() {
    return { version: 1, tasks: [], deadline: null, run: null };
  }

  function cleanTasks(arr) {
    if (!Array.isArray(arr)) return [];
    return arr
      .filter((t) => t && typeof t.name === 'string' && Number.isFinite(t.minutes) && t.minutes >= 1)
      .map((t) => ({
        id: (typeof t.id === 'string' && t.id) ? t.id : genId(),
        name: t.name.slice(0, 80),
        minutes: Math.round(t.minutes),
        added: !!t.added,
        status: (t.status === 'done' || t.status === 'skipped') ? t.status : 'pending',
        startedAt: Number.isFinite(t.startedAt) ? t.startedAt : null,
        completedAt: Number.isFinite(t.completedAt) ? t.completedAt : null,
        actualMs: Number.isFinite(t.actualMs) ? t.actualMs : null,
      }));
  }

  function cleanSnapshot(h) {
    if (!h || !Number.isFinite(h.startedAt)) return null;
    const tasks = cleanTasks(h.tasks);
    if (!tasks.length) return null;
    return {
      startedAt: h.startedAt,
      deadline: Number.isFinite(h.deadline) ? h.deadline : null,
      tasks,
      currentIndex: Math.min(Math.max(Number.isInteger(h.currentIndex) ? h.currentIndex : 0, 0), tasks.length),
      finishedAt: Number.isFinite(h.finishedAt) ? h.finishedAt : null,
    };
  }

  function cleanRun(r) {
    if (!r || typeof r !== 'object' || !Number.isFinite(r.startedAt)) return null;
    const tasks = cleanTasks(r.tasks);
    if (!tasks.length) return null;
    let currentIndex = Math.min(Math.max(Number.isInteger(r.currentIndex) ? r.currentIndex : 0, 0), tasks.length);
    let finishedAt = Number.isFinite(r.finishedAt) ? r.finishedAt : null;
    if (finishedAt == null) {
      while (currentIndex < tasks.length && tasks[currentIndex].status !== 'pending') currentIndex += 1;
      if (currentIndex >= tasks.length) finishedAt = Date.now();
    }
    const history = Array.isArray(r.history) ? r.history.map(cleanSnapshot).filter(Boolean).slice(-MAX_HISTORY) : [];
    return {
      startedAt: r.startedAt,
      deadline: Number.isFinite(r.deadline) ? r.deadline : null,
      tasks,
      currentIndex,
      finishedAt,
      history,
    };
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return defaultState();
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return defaultState();
      const s = defaultState();
      s.tasks = cleanTasks(parsed.tasks).map((t) => ({ id: t.id, name: t.name, minutes: t.minutes }));
      s.deadline = Number.isFinite(parsed.deadline) ? parsed.deadline : null;
      s.run = cleanRun(parsed.run);
      return s;
    } catch (e) {
      return defaultState();
    }
  }

  function save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (e) { /* storage unavailable — keep working in memory */ }
  }

  let state = loadState();
  let ui = { editingId: null, addH: '0', addM: '30', focusTarget: null };
  let refs = null;
  const notified = { overdue: new Set(), deadline: false };
  let userInteracted = false;

  const app = byId('app');
  const addDialog = byId('addDialog');
  const addTaskForm = byId('addTaskForm');
  const addError = byId('addError');
  const confirmDialog = byId('confirmDialog');

  /* ---------- audio & wake lock ---------- */

  let audioCtx = null;

  function initAudio() {
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      if (!audioCtx) audioCtx = new AC();
      if (audioCtx.state === 'suspended') audioCtx.resume().catch(function () {});
    } catch (e) { /* audio unavailable */ }
  }

  function beep(freq, delay, duration, gain, type) {
    if (!audioCtx || audioCtx.state !== 'running') return;
    try {
      const t0 = audioCtx.currentTime + delay;
      const osc = audioCtx.createOscillator();
      const g = audioCtx.createGain();
      osc.type = type || 'triangle';
      osc.frequency.setValueAtTime(freq, t0);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(gain, t0 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
      osc.connect(g);
      g.connect(audioCtx.destination);
      osc.start(t0);
      osc.stop(t0 + duration + 0.04);
    } catch (e) { /* ignore */ }
  }

  function vibrate(pattern) {
    if (!userInteracted) return;
    try {
      if (navigator.vibrate) navigator.vibrate(pattern);
    } catch (e) { /* ignore */ }
  }

  function playOverdue() {
    initAudio();
    beep(988, 0, 0.12, 0.22, 'triangle');
    beep(988, 0.18, 0.12, 0.22, 'triangle');
    vibrate([90, 70, 90]);
  }

  function playDeadline() {
    initAudio();
    beep(440, 0, 0.22, 0.24, 'triangle');
    beep(349, 0.25, 0.32, 0.24, 'triangle');
    vibrate([220, 100, 220]);
  }

  function playFinish() {
    initAudio();
    [523.25, 659.25, 783.99, 1046.5].forEach(function (f, i) {
      beep(f, i * 0.11, 0.22, 0.22, 'triangle');
    });
    vibrate([70, 50, 70, 50, 140]);
  }

  let wakeLock = null;
  let wakePending = false;

  function requestWakeLock() {
    try {
      if (!('wakeLock' in navigator) || wakeLock || wakePending) return;
      if (document.visibilityState !== 'visible') return;
      wakePending = true;
      navigator.wakeLock.request('screen').then(function (lock) {
        wakePending = false;
        if (state.run && state.run.finishedAt == null && document.visibilityState === 'visible') {
          wakeLock = lock;
          lock.addEventListener('release', function () {
            if (wakeLock === lock) wakeLock = null;
          });
        } else {
          try { lock.release(); } catch (e) { /* ignore */ }
        }
      }).catch(function () {
        wakePending = false;
        wakeLock = null;
      });
    } catch (e) {
      wakePending = false;
    }
  }

  function releaseWakeLock() {
    const lock = wakeLock;
    wakeLock = null;
    if (lock) {
      try { lock.release(); } catch (e) { /* ignore */ }
    }
  }

  /* ---------- run logic ---------- */

  function currentTask(run) {
    if (!run || run.finishedAt != null) return null;
    const t = run.tasks[run.currentIndex];
    return t && t.status === 'pending' ? t : null;
  }

  function snapshotRun(run) {
    return {
      startedAt: run.startedAt,
      deadline: run.deadline,
      currentIndex: run.currentIndex,
      finishedAt: run.finishedAt,
      tasks: run.tasks.map(function (t) { return Object.assign({}, t); }),
    };
  }

  function pushHistory(run) {
    if (!Array.isArray(run.history)) run.history = [];
    run.history.push(snapshotRun(run));
    if (run.history.length > MAX_HISTORY) run.history.shift();
  }

  function startRun() {
    if (!state.tasks.length || state.run) return;
    initAudio();
    const now = Date.now();
    state.run = {
      startedAt: now,
      deadline: state.deadline != null ? state.deadline : null,
      tasks: state.tasks.map(function (t, i) {
        return {
          id: t.id,
          name: t.name,
          minutes: t.minutes,
          added: false,
          status: 'pending',
          startedAt: i === 0 ? now : null,
          completedAt: null,
          actualMs: null,
        };
      }),
      currentIndex: 0,
      finishedAt: null,
      history: [],
    };
    notified.overdue.clear();
    notified.deadline = false;
    ui.editingId = null;
    save();
    requestWakeLock();
    render();
  }

  let lastCompleteAt = 0;

  function completeCurrent(status) {
    const run = state.run;
    if (!run || run.finishedAt != null) return;
    const task = currentTask(run);
    if (!task) return;
    const now = Date.now();
    if (now - lastCompleteAt < 300) return; // защита от случайного двойного нажатия
    lastCompleteAt = now;
    pushHistory(run);
    const start = task.startedAt != null ? task.startedAt : run.startedAt;
    task.completedAt = now;
    task.actualMs = Math.max(0, now - start);
    task.status = status;
    let idx = run.currentIndex + 1;
    while (idx < run.tasks.length && run.tasks[idx].status !== 'pending') idx += 1;
    run.currentIndex = idx;
    if (idx >= run.tasks.length) {
      run.finishedAt = now;
      releaseWakeLock();
      save();
      render();
      playFinish();
    } else {
      const next = run.tasks[idx];
      if (next.startedAt == null) next.startedAt = now;
      save();
      render();
    }
  }

  function addRunTask(name, minutes, place) {
    const run = state.run;
    if (!run || run.finishedAt != null) return;
    pushHistory(run);
    const task = {
      id: genId(),
      name: name,
      minutes: minutes,
      added: true,
      status: 'pending',
      startedAt: null,
      completedAt: null,
      actualMs: null,
    };
    if (place === 'next') {
      let pos = run.currentIndex + 1;
      while (pos < run.tasks.length && run.tasks[pos].added && run.tasks[pos].status === 'pending') pos += 1;
      run.tasks.splice(pos, 0, task);
    } else {
      run.tasks.push(task);
    }
    save();
    render();
  }

  function undoLast() {
    const run = state.run;
    if (!run || !Array.isArray(run.history) || !run.history.length) return;
    const snap = run.history.pop();
    run.startedAt = snap.startedAt;
    run.deadline = snap.deadline != null ? snap.deadline : null;
    run.currentIndex = snap.currentIndex;
    run.finishedAt = snap.finishedAt;
    run.tasks = snap.tasks.map(function (t) { return Object.assign({}, t); });
    if (run.finishedAt == null) requestWakeLock();
    else releaseWakeLock();
    save();
    render();
  }

  function repeatList() {
    const run = state.run;
    if (!run) return;
    state.tasks = run.tasks.map(function (t) { return { id: t.id, name: t.name, minutes: t.minutes }; });
    if (run.deadline != null) state.deadline = run.deadline;
    state.run = null;
    ui.editingId = null;
    releaseWakeLock();
    save();
    render();
  }

  function newList() {
    state.tasks = [];
    state.deadline = null;
    state.run = null;
    ui.editingId = null;
    releaseWakeLock();
    save();
    render();
  }

  /* ---------- validation / forms ---------- */

  function readDuration(hStr, mStr) {
    const hs = String(hStr).trim();
    const ms = String(mStr).trim();
    const h = hs === '' ? 0 : Number(hs);
    const m = ms === '' ? 0 : Number(ms);
    if (!Number.isInteger(h) || !Number.isInteger(m) || h < 0 || h > 99 || m < 0 || m > 59) {
      return { error: 'Укажи целое число: часы 0–99, минуты 0–59.' };
    }
    const total = h * 60 + m;
    if (total < 1) return { error: 'Оценка должна быть больше нуля.' };
    return { minutes: total, h: h, m: m };
  }

  function showFormError(el, text) {
    if (!el) return;
    el.textContent = text;
    el.hidden = false;
  }

  function hideFormError(el) {
    if (!el) return;
    el.hidden = true;
    el.textContent = '';
  }

  function submitPrepAdd(form) {
    const nameEl = form.querySelector('[name="name"]');
    const hEl = form.querySelector('[name="hours"]');
    const mEl = form.querySelector('[name="mins"]');
    const errEl = form.querySelector('.form-error');
    const name = nameEl.value.trim();
    if (!name) {
      showFormError(errEl, 'Напиши, что нужно сделать.');
      nameEl.focus();
      return;
    }
    const dur = readDuration(hEl.value, mEl.value);
    if (dur.error) {
      showFormError(errEl, dur.error);
      return;
    }
    hideFormError(errEl);
    state.tasks.push({ id: genId(), name: name.slice(0, 80), minutes: dur.minutes });
    ui.addH = String(dur.h);
    ui.addM = String(dur.m);
    ui.focusTarget = 'add';
    save();
    render();
  }

  function submitEdit(form) {
    const id = form.dataset.id;
    const task = state.tasks.find(function (t) { return t.id === id; });
    const errEl = form.querySelector('.form-error');
    if (!task) {
      ui.editingId = null;
      render();
      return;
    }
    const nameEl = form.querySelector('[name="name"]');
    const name = nameEl.value.trim();
    if (!name) {
      showFormError(errEl, 'Напиши, что нужно сделать.');
      nameEl.focus();
      return;
    }
    const dur = readDuration(form.querySelector('[name="hours"]').value, form.querySelector('[name="mins"]').value);
    if (dur.error) {
      showFormError(errEl, dur.error);
      return;
    }
    task.name = name.slice(0, 80);
    task.minutes = dur.minutes;
    ui.editingId = null;
    save();
    render();
  }

  function moveTask(id, dir, keepFocus) {
    const idx = state.tasks.findIndex(function (t) { return t.id === id; });
    const j = idx + dir;
    if (idx < 0 || j < 0 || j >= state.tasks.length) return;
    const tmp = state.tasks[idx];
    state.tasks[idx] = state.tasks[j];
    state.tasks[j] = tmp;
    ui.editingId = null;
    save();
    render();
    if (keepFocus) {
      const rows = app.querySelectorAll('.task-item[data-task-id]');
      for (let k = 0; k < rows.length; k += 1) {
        if (rows[k].dataset.taskId === id) {
          const handle = rows[k].querySelector('.drag-handle');
          if (handle) handle.focus();
          break;
        }
      }
    }
  }

  /* ---------- drag & drop reorder ---------- */

  let drag = null;

  function dragUpdatePlaceholder(clientY) {
    if (!drag || !drag.started) return;
    const list = drag.row.parentNode;
    if (!list) return;
    const items = Array.prototype.slice.call(list.children).filter(function (el) {
      return el !== drag.row && el.classList.contains('task-item');
    });
    let target = null;
    for (let i = 0; i < items.length; i += 1) {
      const r = items[i].getBoundingClientRect();
      if (clientY < r.top + r.height / 2) {
        target = items[i];
        break;
      }
    }
    if (target) {
      if (drag.row.nextElementSibling !== target) list.insertBefore(drag.row, target);
    } else if (items.length) {
      const last = items[items.length - 1];
      if (drag.row.previousElementSibling !== last) list.appendChild(drag.row);
    }
  }

  function dragAutoScroll() {
    const d = drag;
    if (!d || !d.started) return;
    const y = d.lastY;
    const topZone = 72;
    const bottomZone = window.innerHeight - 120;
    let speed = 0;
    if (y < topZone) speed = -Math.ceil((topZone - y) * 0.25);
    else if (y > bottomZone) speed = Math.ceil((y - bottomZone) * 0.25);
    if (speed !== 0) {
      speed = Math.max(-14, Math.min(14, speed));
      const before = window.scrollY;
      window.scrollBy(0, speed);
      if (window.scrollY !== before) dragUpdatePlaceholder(y);
    }
    d.raf = requestAnimationFrame(dragAutoScroll);
  }

  function dragStartVisual() {
    const d = drag;
    const row = d.row;
    const rect = row.getBoundingClientRect();
    const cs = window.getComputedStyle(row);
    d.started = true;
    d.height = rect.height;
    d.width = rect.width;
    const ghost = row.cloneNode(true);
    ghost.classList.add('drag-ghost');
    ghost.classList.remove('drag-placeholder');
    ghost.removeAttribute('data-task-id');
    ghost.setAttribute('aria-hidden', 'true');
    ghost.style.width = rect.width + 'px';
    ghost.style.height = rect.height + 'px';
    ghost.style.left = rect.left + 'px';
    ghost.style.top = '0px';
    ghost.style.paddingTop = cs.paddingTop;
    ghost.style.paddingBottom = cs.paddingBottom;
    ghost.style.transform = 'translate3d(0,' + (d.lastY - d.offsetY) + 'px,0)';
    document.body.appendChild(ghost);
    d.ghost = ghost;
    row.classList.add('drag-placeholder');
    document.body.classList.add('is-reordering');
    d.raf = requestAnimationFrame(dragAutoScroll);
  }

  function endDrag(commit) {
    const d = drag;
    if (!d) return;
    drag = null;
    if (d.raf) cancelAnimationFrame(d.raf);
    if (d.ghost && d.ghost.parentNode) d.ghost.parentNode.removeChild(d.ghost);
    if (d.row) d.row.classList.remove('drag-placeholder');
    document.body.classList.remove('is-reordering');
    try {
      if (d.handle.hasPointerCapture(d.pointerId)) d.handle.releasePointerCapture(d.pointerId);
    } catch (err) { /* ignore */ }
    if (!d.started) return;
    if (!commit) {
      render();
      return;
    }
    const list = d.row.parentNode;
    if (!list) {
      render();
      return;
    }
    const byId = {};
    state.tasks.forEach(function (t) { byId[t.id] = t; });
    const next = [];
    const items = list.querySelectorAll('.task-item[data-task-id]');
    for (let i = 0; i < items.length; i += 1) {
      const id = items[i].dataset.taskId;
      if (byId[id]) {
        next.push(byId[id]);
        delete byId[id];
      }
    }
    state.tasks.forEach(function (t) {
      if (byId[t.id]) next.push(t);
    });
    state.tasks = next;
    save();
    render();
  }

  function onDeadlineChange(el) {
    let ts = null;
    if (el.value) {
      const d = new Date(el.value);
      if (!isNaN(d.getTime())) ts = d.getTime();
    }
    state.deadline = ts;
    save();
    render();
  }

  function openAddDialog() {
    if (!state.run || state.run.finishedAt != null) return;
    addTaskForm.reset();
    hideFormError(addError);
    addDialog.returnValue = '';
    addDialog.showModal();
    try { byId('addName').focus(); } catch (e) { /* ignore */ }
  }

  function askConfirm(opts) {
    return new Promise(function (resolve) {
      const titleEl = byId('confirmTitle');
      const textEl = byId('confirmText');
      const okBtn = byId('confirmOk');
      titleEl.textContent = opts.title;
      textEl.textContent = opts.text || '';
      okBtn.textContent = opts.okLabel || 'ОК';
      okBtn.className = 'btn ' + (opts.danger ? 'btn-danger' : 'btn-primary');
      confirmDialog.returnValue = 'cancel';
      const onClose = function () {
        confirmDialog.removeEventListener('close', onClose);
        resolve(confirmDialog.returnValue === 'ok');
      };
      confirmDialog.addEventListener('close', onClose);
      confirmDialog.showModal();
    });
  }

  function confirmReset() {
    askConfirm({
      title: 'Сбросить забег?',
      text: 'Текущий прогресс и задачи, добавленные на ходу, будут потеряны. Список из подготовки сохранится.',
      okLabel: 'Сбросить',
      danger: true,
    }).then(function (ok) {
      if (!ok) return;
      state.run = null;
      ui.editingId = null;
      releaseWakeLock();
      save();
      render();
    });
  }

  /* ---------- rendering: shared pieces ---------- */

  function addedBadge(t) {
    return t.added ? ' <span class="badge added">добавлено</span>' : '';
  }

  function viewRowHtml(t, i, dragDisabled) {
    return '<li class="task-item" data-task-id="' + esc(t.id) + '">' +
      '<div class="task-view">' +
        '<button type="button" class="drag-handle" data-drag-handle aria-label="Перетащить дело «' + esc(t.name) + '». Стрелки вверх и вниз на клавиатуре тоже меняют порядок." title="Перетащить"' + (dragDisabled ? ' disabled' : '') + '>' + ICON.grip + '</button>' +
        '<div class="task-main">' +
          '<span class="task-num">' + (i + 1) + '</span>' +
          '<span class="task-name">' + esc(t.name) + '</span>' +
          '<span class="task-plan mono">' + fmtWords(t.minutes * MIN_MS) + '</span>' +
        '</div>' +
        '<div class="task-tools">' +
          '<button type="button" class="icon-btn" data-action="edit-task" data-id="' + esc(t.id) + '" aria-label="Изменить" title="Изменить">' + ICON.edit + '</button>' +
          '<button type="button" class="icon-btn icon-danger" data-action="delete-task" data-id="' + esc(t.id) + '" aria-label="Удалить" title="Удалить">' + ICON.trash + '</button>' +
        '</div>' +
      '</div>' +
    '</li>';
  }

  function editRowHtml(t) {
    return '<li class="task-item editing">' +
      '<form class="task-edit" data-form="edit-task" data-id="' + esc(t.id) + '" novalidate>' +
        '<label class="field">' +
          '<span>Название</span>' +
          '<input class="input" type="text" name="name" value="' + esc(t.name) + '" maxlength="80" autocomplete="off">' +
        '</label>' +
        '<div class="edit-row">' +
          '<div class="dur-inputs">' +
            '<label class="dur-box"><input class="input" type="number" name="hours" inputmode="numeric" min="0" max="99" step="1" value="' + Math.floor(t.minutes / 60) + '" aria-label="Часы"><span>ч</span></label>' +
            '<label class="dur-box"><input class="input" type="number" name="mins" inputmode="numeric" min="0" max="59" step="1" value="' + (t.minutes % 60) + '" aria-label="Минуты"><span>мин</span></label>' +
          '</div>' +
          '<div class="edit-actions">' +
            '<button type="button" class="btn btn-ghost btn-sm" data-action="cancel-edit">Отмена</button>' +
            '<button type="submit" class="btn btn-primary btn-sm">Сохранить</button>' +
          '</div>' +
        '</div>' +
        '<p class="form-error" hidden></p>' +
      '</form>' +
    '</li>';
  }

  function buildRows(run, isFinished, now) {
    let planCum = 0;
    let done = 0, skipped = 0, added = 0;
    const rows = [];
    for (let i = 0; i < run.tasks.length; i += 1) {
      const t = run.tasks[i];
      const planMs = t.minutes * MIN_MS;
      if (t.added) added += 1;
      if (t.status === 'done') {
        done += 1;
        planCum += planMs;
        const factMs = floorSec(t.actualMs || 0);
        const completedAt = t.completedAt != null ? t.completedAt : (run.finishedAt != null ? run.finishedAt : now);
        const actualCum = floorSec(completedAt - run.startedAt);
        rows.push({ kind: 'done', task: t, planMs: planMs, factMs: factMs, segDelta: factMs - planMs, cumDelta: actualCum - planCum });
      } else if (t.status === 'skipped') {
        skipped += 1;
        rows.push({ kind: 'skipped', task: t, planMs: planMs, spentMs: floorSec(t.actualMs || 0) });
      } else if (!isFinished && i === run.currentIndex) {
        rows.push({ kind: 'current', task: t, planMs: planMs });
      } else {
        rows.push({ kind: 'pending', task: t, planMs: planMs });
      }
    }
    return { rows: rows, done: done, skipped: skipped, added: added, totalPlanMs: planCum };
  }

  function rowHtml(r) {
    const t = r.task;
    if (r.kind === 'done') {
      return '<div class="split-row done">' +
        '<div class="split-main">' +
          '<div class="split-name">' + esc(t.name) + addedBadge(t) + '</div>' +
          '<div class="split-sub">факт ' + fmtSpan(r.factMs) + ' · <span class="' + deltaClass(r.segDelta) + '">' + fmtDelta(r.segDelta) + '</span> к плану</div>' +
        '</div>' +
        '<span class="num mono split-plan">' + fmtSpan(r.planMs) + '</span>' +
        '<span class="num mono split-delta ' + deltaClass(r.cumDelta) + '">' + fmtDelta(r.cumDelta) + '</span>' +
      '</div>';
    }
    if (r.kind === 'skipped') {
      const spent = r.spentMs >= 1000 ? 'потрачено ' + fmtSpan(r.spentMs) + ' · ' : '';
      return '<div class="split-row skipped">' +
        '<div class="split-main">' +
          '<div class="split-name">' + esc(t.name) + addedBadge(t) + ' <span class="badge">пропущено</span></div>' +
          '<div class="split-sub">' + spent + 'оценка не входит в план</div>' +
        '</div>' +
        '<span class="num mono split-plan even">—</span>' +
        '<span class="num mono split-delta even">—</span>' +
      '</div>';
    }
    if (r.kind === 'current') {
      return '<div class="split-row current">' +
        '<div class="split-main">' +
          '<div class="split-name">' + esc(t.name) + addedBadge(t) + '</div>' +
          '<div class="split-sub"><span class="now-label">идёт сейчас</span></div>' +
        '</div>' +
        '<span class="num mono split-plan">' + fmtSpan(r.planMs) + '</span>' +
        '<span class="num mono split-delta even" id="rowDeltaCur">—</span>' +
      '</div>';
    }
    return '<div class="split-row pending">' +
      '<div class="split-main"><div class="split-name">' + esc(t.name) + addedBadge(t) + '</div></div>' +
      '<span class="num mono split-plan">' + fmtSpan(r.planMs) + '</span>' +
      '<span class="num mono split-delta even">—</span>' +
    '</div>';
  }

  function splitsHeadHtml(totalPlanMs) {
    return '<div class="splits-head"><h2>Сплиты</h2><span class="muted small">План всего: <span class="mono">' + fmtSpan(totalPlanMs) + '</span></span></div>';
  }

  /* ---------- rendering: prep ---------- */

  function prepHintState(dl, now) {
    if (dl == null) return { warn: false, text: 'Без дедлайна таймер покажет только отклонение от плана.' };
    if (dl <= now) return { warn: true, text: 'Это время уже прошло — проверь дату или выбери другое.' };
    return { warn: false, text: fmtWhen(dl) + ' · до дедлайна ' + fmtSpan(dl - now) };
  }

  function prepForecastState(now) {
    const tasks = state.tasks;
    if (!tasks.length) return null;
    const totalMs = tasks.reduce(function (s, t) { return s + t.minutes * MIN_MS; }, 0);
    const dl = state.deadline;
    const out = {
      pillText: '',
      pillClass: '',
      subText: 'Старт сейчас → финиш ≈ ' + fmtAt(now + totalMs) + (dl != null ? ' · дедлайн ' + fmtWhen(dl, true) : ''),
    };
    if (dl != null) {
      const margin = dl - (now + totalMs);
      if (margin >= 0) {
        out.pillText = 'запас ' + fmtSpan(margin);
        out.pillClass = 'ahead';
      } else {
        out.pillText = 'опоздание ' + fmtSpan(-margin);
        out.pillClass = 'behind';
      }
    }
    return out;
  }

  function refreshPrepClock() {
    if (state.run || !state.tasks.length) return;
    const hintEl = byId('prepDeadlineHint');
    if (!hintEl) return;
    const now = Date.now();
    const hint = prepHintState(state.deadline, now);
    if (hintEl.textContent !== hint.text) hintEl.textContent = hint.text;
    const hintClass = 'hint' + (hint.warn ? ' warn' : '');
    if (hintEl.className !== hintClass) hintEl.className = hintClass;
    const f = prepForecastState(now);
    const pillEl = byId('prepFooterPill');
    const subEl = byId('prepFooterSub');
    if (f && pillEl) {
      if (f.pillText) {
        if (pillEl.hidden) pillEl.hidden = false;
        if (pillEl.textContent !== f.pillText) pillEl.textContent = f.pillText;
        const cls = 'pill ' + f.pillClass;
        if (pillEl.className !== cls) pillEl.className = cls;
      } else if (!pillEl.hidden) {
        pillEl.hidden = true;
        pillEl.textContent = '';
      }
    }
    if (f && subEl && subEl.textContent !== f.subText) subEl.textContent = f.subText;
  }

  function renderPrep() {
    refs = null;
    const tasks = state.tasks;
    const now = Date.now();
    const totalMs = tasks.reduce(function (s, t) { return s + t.minutes * MIN_MS; }, 0);
    const dl = state.deadline;
    const hint = prepHintState(dl, now);
    const forecast = prepForecastState(now);
    const itemsHtml = tasks.map(function (t, i) {
      return ui.editingId === t.id ? editRowHtml(t) : viewRowHtml(t, i, ui.editingId != null);
    }).join('');

    let footerHtml = '';
    if (forecast) {
      footerHtml = '<footer class="prep-footer"><div class="prep-footer-inner">' +
        '<div class="footer-info">' +
          '<div class="footer-top"><span class="footer-plan">План: <b class="mono">' + fmtSpan(totalMs) + '</b></span>' +
          '<span class="pill' + (forecast.pillClass ? ' ' + forecast.pillClass : '') + '" id="prepFooterPill"' + (forecast.pillText ? '' : ' hidden') + '>' + esc(forecast.pillText) + '</span></div>' +
          '<div class="footer-sub" id="prepFooterSub">' + esc(forecast.subText) + '</div>' +
        '</div>' +
        '<button type="button" class="btn btn-primary btn-start" data-action="start">Старт</button>' +
      '</div></footer>';
    }

    app.innerHTML = '<main class="app screen-prep' + (tasks.length ? ' has-footer' : '') + '">' +
      '<header class="prep-header">' +
        '<div class="logo-badge">' + ICON.clock + '</div>' +
        '<div class="prep-title">' +
          '<h1>Сплит дел</h1>' +
          '<p class="muted small">Оцени время на каждое дело. Таймер покажет, экономишь ты время или уже опаздываешь.</p>' +
        '</div>' +
      '</header>' +

      '<section class="card deadline-card">' +
        '<div class="card-head"><h2>Дедлайн</h2><span class="muted small">необязательно</span></div>' +
        '<input class="input" type="datetime-local" id="deadlineInput" data-change="deadline" value="' + (dl != null ? toLocalInputValue(dl) : '') + '" aria-label="Дата и время дедлайна">' +
        '<div class="quick-row">' +
          '<button type="button" class="quick-chip" data-action="deadline-quick" data-minutes="60">+1 ч</button>' +
          '<button type="button" class="quick-chip" data-action="deadline-quick" data-minutes="120">+2 ч</button>' +
          '<button type="button" class="quick-chip" data-action="deadline-at" data-at="18:00">18:00</button>' +
          '<button type="button" class="quick-chip" data-action="deadline-clear"' + (dl == null ? ' disabled' : '') + '>Убрать</button>' +
        '</div>' +
        '<p class="hint' + (hint.warn ? ' warn' : '') + '" id="prepDeadlineHint">' + esc(hint.text) + '</p>' +
      '</section>' +

      '<section class="card tasks-card">' +
        '<div class="card-head"><h2>Дела</h2><span class="muted small">' + (tasks.length ? tasks.length + ' шт · ' + esc(fmtWords(totalMs)) : '') + '</span></div>' +
        (tasks.length
          ? '<ul class="task-list">' + itemsHtml + '</ul>' +
            (tasks.length > 1 ? '<p class="drag-hint">Перетаскивай дела за ручку слева, чтобы изменить порядок.</p>' : '')
          : '<div class="empty-state">' + ICON.clock + '<p>Пока пусто. Добавь первое дело и оцени, сколько времени оно займёт.</p></div>') +
      '</section>' +

      '<section class="card add-card">' +
        '<div class="card-head"><h2>Добавить дело</h2></div>' +
        '<form class="add-form" data-form="add-task" novalidate>' +
          '<label class="field">' +
            '<span>Название</span>' +
            '<input class="input" name="name" id="prepAddName" type="text" maxlength="80" autocomplete="off" placeholder="Например, ответить на письма">' +
          '</label>' +
          '<div class="field">' +
            '<span>Оценка времени</span>' +
            '<div class="dur-inputs">' +
              '<label class="dur-box"><input class="input" name="hours" type="number" inputmode="numeric" min="0" max="99" step="1" value="' + esc(ui.addH) + '" aria-label="Часы"><span>ч</span></label>' +
              '<label class="dur-box"><input class="input" name="mins" type="number" inputmode="numeric" min="0" max="59" step="1" value="' + esc(ui.addM) + '" aria-label="Минуты"><span>мин</span></label>' +
            '</div>' +
          '</div>' +
          '<p class="form-error" hidden></p>' +
          '<button type="submit" class="btn btn-secondary btn-full add-submit">' + ICON.plus + ' Добавить в список</button>' +
        '</form>' +
      '</section>' +
      footerHtml +
    '</main>';

    if (ui.focusTarget === 'add') {
      const el = byId('prepAddName');
      if (el) el.focus();
    } else if (ui.focusTarget === 'edit') {
      const el = app.querySelector('.task-edit [name="name"]');
      if (el) {
        el.focus();
        try { el.setSelectionRange(el.value.length, el.value.length); } catch (e) { /* ignore */ }
      }
    }
    ui.focusTarget = null;
  }

  /* ---------- rendering: run ---------- */

  function renderRun() {
    const run = state.run;
    if (!run) return;
    const task = currentTask(run);
    if (!task) {
      run.finishedAt = Date.now();
      save();
      renderFinish();
      return;
    }
    const totalPlanMs = run.tasks.reduce(function (s, t) {
      return s + (t.status === 'skipped' ? 0 : t.minutes * MIN_MS);
    }, 0);
    const built = buildRows(run, false, Date.now());
    const hasHistory = Array.isArray(run.history) && run.history.length > 0;

    app.innerHTML = '<main class="app screen-run">' +
      '<header class="run-top">' +
        '<div class="brand-mini">СПЛИТ ДЕЛ</div>' +
        '<div class="deadline-chip" id="deadlineChip"></div>' +
      '</header>' +

      '<section class="timer-card">' +
        '<div class="timer-elapsed mono" id="elapsed">0:00</div>' +
        '<div class="timer-delta">' +
          '<span class="delta-value mono" id="delta">0:00</span>' +
          '<span class="delta-caption" id="deltaCaption"></span>' +
        '</div>' +
        '<div class="timer-forecast" id="forecast"></div>' +
      '</section>' +

      '<section class="current-card" id="currentCard">' +
        '<div class="current-head">' +
          '<span class="eyebrow">Сейчас</span>' +
          '<span class="current-plan">план ' + fmtWords(task.minutes * MIN_MS) + '</span>' +
        '</div>' +
        '<div class="current-name">' + esc(task.name) + addedBadge(task) + '</div>' +
        '<div class="bar"><div class="bar-fill" id="curBar"></div></div>' +
        '<div class="current-remaining mono" id="curRemaining"></div>' +
      '</section>' +

      '<section class="actions">' +
        '<button type="button" class="btn btn-done" data-action="done">Выполнено</button>' +
        '<div class="actions-row">' +
          '<button type="button" class="btn btn-secondary" data-action="skip">Пропустить</button>' +
          '<button type="button" class="btn btn-secondary" data-action="add">' + ICON.plus + ' Задача</button>' +
          '<button type="button" class="btn btn-secondary" data-action="undo"' + (hasHistory ? '' : ' disabled') + '>' + ICON.undo + ' Отменить</button>' +
        '</div>' +
      '</section>' +

      '<section class="card splits-card">' +
        splitsHeadHtml(totalPlanMs) +
        '<div class="splits">' +
          '<div class="split-row split-headrow"><span>Задача</span><span class="num">План</span><span class="num">Δ</span></div>' +
          built.rows.map(rowHtml).join('') +
        '</div>' +
      '</section>' +

      '<div class="run-footer"><button type="button" class="link-btn danger" data-action="reset">Сбросить забег</button></div>' +
    '</main>';

    refs = {
      elapsed: byId('elapsed'),
      delta: byId('delta'),
      deltaCaption: byId('deltaCaption'),
      forecast: byId('forecast'),
      deadlineChip: byId('deadlineChip'),
      currentCard: byId('currentCard'),
      curBar: byId('curBar'),
      curRemaining: byId('curRemaining'),
      rowDeltaCur: byId('rowDeltaCur'),
    };
    tick();
  }

  /* ---------- rendering: finish ---------- */

  function renderFinish() {
    refs = null;
    const run = state.run;
    if (!run) return;
    const now = Date.now();
    const finishedAt = run.finishedAt != null ? run.finishedAt : now;
    const totalActual = floorSec(finishedAt - run.startedAt);
    const built = buildRows(run, true, now);
    const totalPlan = built.totalPlanMs;
    const totalDelta = totalActual - totalPlan;
    const hasHistory = Array.isArray(run.history) && run.history.length > 0;

    let deadlineHtml = '';
    if (run.deadline != null) {
      const diff = finishedAt - run.deadline;
      const when = esc(fmtWhen(run.deadline, false));
      if (diff <= 0) {
        const gap = floorSec(-diff);
        deadlineHtml = '<div class="result-line success">' + (gap > 0
          ? 'Успел к дедлайну ' + when + ' — запас ' + fmtSpan(gap)
          : 'Успел ровно к дедлайну ' + when) + '</div>';
      } else {
        deadlineHtml = '<div class="result-line fail">Опоздал к дедлайну ' + when + ' на ' + fmtSpan(diff) + '</div>';
      }
    }

    app.innerHTML = '<main class="app screen-finish">' +
      '<header class="finish-head">' +
        '<div class="eyebrow">Забег завершён · ' + esc(fmtWhen(finishedAt, false)) + '</div>' +
        '<h1 class="finish-title">Финиш</h1>' +
      '</header>' +

      '<section class="timer-card finish-card">' +
        '<div class="timer-elapsed mono">' + fmtSpan(totalActual) + '</div>' +
        '<div class="timer-delta">' +
          '<span class="delta-value mono ' + deltaClass(totalDelta) + '">' + fmtDelta(totalDelta) + '</span>' +
          '<span class="delta-caption">' + deltaCaption(totalDelta, true) + '</span>' +
        '</div>' +
        '<div class="finish-meta">' +
          '<div>План: <b class="mono">' + fmtSpan(totalPlan) + '</b> · Факт: <b class="mono">' + fmtSpan(totalActual) + '</b></div>' +
          deadlineHtml +
        '</div>' +
      '</section>' +

      '<div class="finish-stats">' +
        '<div class="stat"><div class="stat-num">' + built.done + '</div><div class="stat-label">выполнено</div></div>' +
        '<div class="stat"><div class="stat-num">' + built.skipped + '</div><div class="stat-label">пропущено</div></div>' +
        (built.added ? '<div class="stat"><div class="stat-num">' + built.added + '</div><div class="stat-label">добавлено на ходу</div></div>' : '') +
      '</div>' +

      '<section class="card splits-card">' +
        splitsHeadHtml(totalPlan) +
        '<div class="splits">' +
          '<div class="split-row split-headrow"><span>Задача</span><span class="num">План</span><span class="num">Δ</span></div>' +
          built.rows.map(rowHtml).join('') +
        '</div>' +
      '</section>' +

      '<section class="finish-actions">' +
        '<button type="button" class="btn btn-done" data-action="repeat">Повторить список</button>' +
        '<div class="actions-row">' +
          '<button type="button" class="btn btn-secondary" data-action="new-list">Новый список</button>' +
          '<button type="button" class="btn btn-secondary" data-action="undo"' + (hasHistory ? '' : ' disabled') + '>' + ICON.undo + ' Отменить шаг</button>' +
        '</div>' +
      '</section>' +
    '</main>';
  }

  /* ---------- main render dispatcher ---------- */

  function render() {
    if (!state.run) renderPrep();
    else if (state.run.finishedAt != null) renderFinish();
    else renderRun();
  }

  /* ---------- ticking ---------- */

  function tick() {
    const run = state.run;
    if (!run) {
      refreshPrepClock();
      return;
    }
    if (run.finishedAt != null) return;
    const task = currentTask(run);
    if (!task || !refs) return;
    const now = Date.now();
    const elapsed = floorSec(now - run.startedAt);

    let planCum = 0;
    let planAfter = 0;
    for (let i = 0; i < run.tasks.length; i += 1) {
      const t = run.tasks[i];
      if (t.status === 'skipped') continue;
      if (i <= run.currentIndex) planCum += t.minutes * MIN_MS;
      else planAfter += t.minutes * MIN_MS;
    }

    const delta = elapsed - planCum;
    const remaining = planCum - elapsed;
    const cls = deltaClass(delta);

    refs.elapsed.textContent = fmtSpan(elapsed);
    refs.delta.textContent = fmtDelta(delta);
    refs.delta.className = 'delta-value mono ' + cls;
    refs.deltaCaption.textContent = deltaCaption(delta, false);

    const progress = planCum > 0 ? (elapsed / planCum) * 100 : 0;
    refs.curBar.style.width = Math.min(100, Math.max(0, progress)).toFixed(2) + '%';
    refs.curBar.classList.toggle('over', remaining <= 0);
    refs.currentCard.classList.toggle('overdue', remaining <= 0);

    if (remaining > 0) {
      refs.curRemaining.textContent = 'осталось ' + fmtSpan(remaining);
      refs.curRemaining.className = 'current-remaining mono rest';
    } else {
      refs.curRemaining.textContent = 'просрочено на ' + fmtSpan(-remaining);
      refs.curRemaining.className = 'current-remaining mono over';
    }

    if (refs.rowDeltaCur) {
      refs.rowDeltaCur.textContent = fmtDelta(delta);
      refs.rowDeltaCur.className = 'num mono split-delta ' + cls;
    }

    const planRemainingAll = task.minutes * MIN_MS + planAfter;
    const forecastAt = now + planRemainingAll;
    let forecastHtml;
    if (run.deadline == null) {
      forecastHtml = 'Осталось по плану: ' + fmtSpan(planRemainingAll);
    } else {
      const margin = run.deadline - forecastAt;
      forecastHtml = 'Финиш по плану ≈ ' + esc(fmtAt(forecastAt)) + ' · ' + (margin >= 0
        ? '<span class="ahead">запас ' + fmtSpan(margin) + '</span>'
        : '<span class="behind">опоздание ' + fmtSpan(-margin) + '</span>');
    }
    refs.forecast.innerHTML = forecastHtml;

    if (run.deadline == null) {
      refs.deadlineChip.className = 'deadline-chip none';
      refs.deadlineChip.textContent = 'Без дедлайна';
    } else {
      const dlLeft = run.deadline - now;
      if (dlLeft > 0) {
        refs.deadlineChip.className = 'deadline-chip ok';
        refs.deadlineChip.textContent = 'Дедлайн ' + fmtWhen(run.deadline, true) + ' · осталось ' + fmtSpan(dlLeft);
      } else {
        refs.deadlineChip.className = 'deadline-chip over';
        refs.deadlineChip.textContent = 'Дедлайн ' + fmtWhen(run.deadline, true) + ' · прошёл ' + fmtSpan(-dlLeft) + ' назад';
      }
    }

    if (remaining <= 0 && !notified.overdue.has(task.id)) {
      notified.overdue.add(task.id);
      playOverdue();
    }
    if (run.deadline != null && now >= run.deadline && !notified.deadline) {
      notified.deadline = true;
      playDeadline();
    }
  }

  /* ---------- events ---------- */

  app.addEventListener('click', function (e) {
    const btn = e.target.closest('[data-action]');
    if (!btn || btn.disabled) return;
    const action = btn.dataset.action;
    const id = btn.dataset.id;
    switch (action) {
      case 'start':
        startRun();
        break;
      case 'deadline-quick': {
        const base = Math.ceil(Date.now() / MIN_MS) * MIN_MS;
        state.deadline = base + Number(btn.dataset.minutes) * MIN_MS;
        save();
        render();
        break;
      }
      case 'deadline-at': {
        const parts = (btn.dataset.at || '18:00').split(':').map(Number);
        const now = new Date();
        let d = new Date(now.getFullYear(), now.getMonth(), now.getDate(), parts[0], parts[1], 0, 0);
        if (d.getTime() <= Date.now()) {
          d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, parts[0], parts[1], 0, 0);
        }
        state.deadline = d.getTime();
        save();
        render();
        break;
      }
      case 'deadline-clear':
        state.deadline = null;
        save();
        render();
        break;
      case 'delete-task':
        state.tasks = state.tasks.filter(function (t) { return t.id !== id; });
        if (ui.editingId === id) ui.editingId = null;
        save();
        render();
        break;
      case 'edit-task':
        ui.editingId = id;
        ui.focusTarget = 'edit';
        render();
        break;
      case 'cancel-edit':
        ui.editingId = null;
        render();
        break;
      case 'done':
        completeCurrent('done');
        break;
      case 'skip':
        completeCurrent('skipped');
        break;
      case 'add':
        openAddDialog();
        break;
      case 'undo':
        undoLast();
        break;
      case 'reset':
        confirmReset();
        break;
      case 'repeat':
        repeatList();
        break;
      case 'new-list':
        newList();
        break;
      default:
        break;
    }
  });

  app.addEventListener('submit', function (e) {
    const form = e.target.closest('form[data-form]');
    if (!form) return;
    e.preventDefault();
    if (form.dataset.form === 'add-task') submitPrepAdd(form);
    else if (form.dataset.form === 'edit-task') submitEdit(form);
  });

  app.addEventListener('change', function (e) {
    const el = e.target.closest('[data-change="deadline"]');
    if (el) onDeadlineChange(el);
  });

  app.addEventListener('pointerdown', function (e) {
    if (drag) return;
    if (e.button != null && e.button !== 0) return;
    const handle = e.target.closest('[data-drag-handle]');
    if (!handle || handle.disabled) return;
    if (ui.editingId || state.run) return;
    const row = handle.closest('.task-item');
    if (!row || !row.dataset.taskId) return;
    const rect = row.getBoundingClientRect();
    drag = {
      pointerId: e.pointerId,
      handle: handle,
      row: row,
      startX: e.clientX,
      startY: e.clientY,
      offsetY: e.clientY - rect.top,
      lastY: e.clientY,
      started: false,
      ghost: null,
      raf: 0,
    };
    try { handle.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
  });

  window.addEventListener('pointermove', function (e) {
    if (!drag || e.pointerId !== drag.pointerId) return;
    drag.lastY = e.clientY;
    if (!drag.started) {
      if (Math.abs(e.clientX - drag.startX) < 6 && Math.abs(e.clientY - drag.startY) < 6) return;
      dragStartVisual();
    }
    e.preventDefault();
    if (drag.ghost) {
      drag.ghost.style.transform = 'translate3d(0,' + (e.clientY - drag.offsetY) + 'px,0)';
    }
    dragUpdatePlaceholder(e.clientY);
  });

  window.addEventListener('pointerup', function (e) {
    if (!drag || e.pointerId !== drag.pointerId) return;
    endDrag(drag.started);
  });

  window.addEventListener('pointercancel', function (e) {
    if (!drag || e.pointerId !== drag.pointerId) return;
    endDrag(false);
  });

  window.addEventListener('lostpointercapture', function (e) {
    if (!drag || e.pointerId !== drag.pointerId || !drag.started) return;
    // Перенос строки в DOM сбрасывает захват указателя — забираем его обратно,
    // чтобы перетаскивание не прерывалось (актуально для мыши и touch).
    try { drag.handle.setPointerCapture(e.pointerId); } catch (err) { /* window-слушатели продолжат вести drag */ }
  });

  app.addEventListener('keydown', function (e) {
    if (drag) {
      if (e.key === 'Escape') {
        e.preventDefault();
        endDrag(false);
      }
      return;
    }
    const handle = e.target.closest ? e.target.closest('[data-drag-handle]') : null;
    if (!handle || handle.disabled) return;
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    const row = handle.closest('.task-item');
    if (!row || !row.dataset.taskId) return;
    e.preventDefault();
    moveTask(row.dataset.taskId, e.key === 'ArrowUp' ? -1 : 1, true);
  });

  window.addEventListener('blur', function () {
    if (drag && drag.started) endDrag(false);
  });

  addTaskForm.addEventListener('submit', function (e) {
    e.preventDefault();
    const nameEl = byId('addName');
    const name = nameEl.value.trim();
    if (!name) {
      showFormError(addError, 'Напиши, что нужно сделать.');
      nameEl.focus();
      return;
    }
    const dur = readDuration(byId('addHours').value, byId('addMins').value);
    if (dur.error) {
      showFormError(addError, dur.error);
      return;
    }
    hideFormError(addError);
    const checked = addTaskForm.querySelector('input[name="addPlace"]:checked');
    const place = checked ? checked.value : 'end';
    addDialog.close('ok');
    addRunTask(name.slice(0, 80), dur.minutes, place);
  });

  document.addEventListener('click', function (e) {
    const btn = e.target.closest('[data-close-dialog]');
    if (btn) {
      const dlg = btn.closest('dialog');
      if (dlg) dlg.close('cancel');
    }
  });

  [addDialog, confirmDialog].forEach(function (dlg) {
    dlg.addEventListener('click', function (e) {
      if (e.target === dlg) dlg.close('cancel');
    });
  });

  document.addEventListener('pointerdown', function () {
    userInteracted = true;
    initAudio();
    if (state.run && state.run.finishedAt == null) requestWakeLock();
  }, { passive: true });

  document.addEventListener('keydown', function () {
    userInteracted = true;
  });

  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible' && state.run && state.run.finishedAt == null) {
      requestWakeLock();
    }
  });

  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('./sw.js').catch(function () { /* offline cache unavailable */ });
    });
  }

  render();
  setInterval(tick, 250);
})();
