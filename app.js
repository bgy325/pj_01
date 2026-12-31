(() => {
  "use strict";

  const STORAGE_KEY = "learning-todo.v1";
  const STORAGE_VERSION = 1;
  const MAX_TASK_LENGTH = 200;
  const DUPLICATE_SUBMIT_WINDOW_MS = 500;

  const form = document.getElementById("task-form");
  const taskInput = document.getElementById("task-input");
  const taskError = document.getElementById("task-error");
  const taskList = document.getElementById("task-list");
  const taskSummary = document.getElementById("task-summary");
  const emptyState = document.getElementById("empty-state");
  const storageWarning = document.getElementById("storage-warning");
  const announcement = document.getElementById("announcement");

  let tasks = [];
  let lastSuccessfulSubmitAt = 0;
  let announcementTimer = 0;
  let isComposing = false;

  function setStorageWarning(message) {
    storageWarning.textContent = message;
    storageWarning.hidden = message === "";
  }

  function announce(message) {
    window.clearTimeout(announcementTimer);
    announcement.textContent = "";
    announcementTimer = window.setTimeout(() => {
      announcement.textContent = message;
    }, 0);
  }

  function createTaskId() {
    let id = "";

    do {
      if (window.crypto && typeof window.crypto.randomUUID === "function") {
        id = window.crypto.randomUUID();
      } else {
        id = Date.now().toString(36) + "-" + Math.random().toString(36).slice(2);
      }
    } while (tasks.some((task) => task.id === id));

    return id;
  }

  function normalizeStoredData(value) {
    if (
      !value ||
      typeof value !== "object" ||
      value.version !== STORAGE_VERSION ||
      !Array.isArray(value.tasks)
    ) {
      return { tasks: [], ignoredCount: null };
    }

    const normalizedTasks = [];
    const seenIds = new Set();
    let ignoredCount = 0;

    for (const item of value.tasks) {
      if (
        !item ||
        typeof item !== "object" ||
        typeof item.id !== "string" ||
        item.id.length === 0 ||
        item.id.length > 200 ||
        typeof item.text !== "string" ||
        typeof item.completed !== "boolean" ||
        typeof item.createdAt !== "number" ||
        !Number.isFinite(item.createdAt)
      ) {
        ignoredCount += 1;
        continue;
      }

      const text = item.text.trim();
      if (text.length === 0 || text.length > MAX_TASK_LENGTH || seenIds.has(item.id)) {
        ignoredCount += 1;
        continue;
      }

      seenIds.add(item.id);
      normalizedTasks.push({
        id: item.id,
        text,
        completed: item.completed,
        createdAt: item.createdAt
      });
    }

    return { tasks: normalizedTasks, ignoredCount };
  }

  function loadTasks() {
    let rawValue;

    try {
      rawValue = window.localStorage.getItem(STORAGE_KEY);
    } catch (error) {
      tasks = [];
      setStorageWarning(
        "当前浏览器无法读取本地存储。任务仍可在本页操作，但刷新后可能丢失。"
      );
      return;
    }

    if (rawValue === null) {
      tasks = [];
      return;
    }

    let parsedValue;
    try {
      parsedValue = JSON.parse(rawValue);
    } catch (error) {
      tasks = [];
      setStorageWarning(
        "浏览器中的待办数据无法识别，当前先显示为空列表。新增或修改任务后会重新保存。"
      );
      return;
    }

    const result = normalizeStoredData(parsedValue);
    tasks = result.tasks;

    if (result.ignoredCount === null) {
      setStorageWarning(
        "浏览器中的待办数据格式不受支持，当前先显示为空列表。新增或修改任务后会重新保存。"
      );
    } else if (result.ignoredCount > 0) {
      setStorageWarning(
        "部分已保存的任务无法识别，已忽略这些记录。下次修改时会重新保存有效任务。"
      );
    }
  }

  function saveTasks() {
    try {
      window.localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ version: STORAGE_VERSION, tasks })
      );
      setStorageWarning("");
      return true;
    } catch (error) {
      setStorageWarning(
        "暂时无法保存到浏览器。本次操作已显示，但刷新后可能丢失。"
      );
      return false;
    }
  }

  function clearInputError() {
    taskInput.removeAttribute("aria-invalid");
    taskError.textContent = "";
    taskError.hidden = true;
  }

  function showInputError(message) {
    taskInput.setAttribute("aria-invalid", "true");
    taskError.textContent = message;
    taskError.hidden = false;
    taskInput.focus();
  }

  function createTaskElement(task) {
    const item = document.createElement("li");
    item.className = "task-item" + (task.completed ? " is-completed" : "");

    const main = document.createElement("div");
    main.className = "task-main";

    const checkControl = document.createElement("label");
    checkControl.className = "check-control";

    const checkbox = document.createElement("input");
    checkbox.className = "task-checkbox";
    checkbox.type = "checkbox";
    checkbox.checked = task.completed;
    checkbox.dataset.action = "toggle";
    checkbox.dataset.taskId = task.id;
    checkbox.setAttribute(
      "aria-label",
      task.completed
        ? "将任务“" + task.text + "”恢复为未完成"
        : "将任务“" + task.text + "”标记为已完成"
    );

    const text = document.createElement("span");
    text.className = "task-text";
    text.textContent = task.text;

    const status = document.createElement("span");
    status.className = "status-badge";
    status.textContent = task.completed ? "已完成" : "未完成";

    const deleteButton = document.createElement("button");
    deleteButton.className = "button button--delete";
    deleteButton.type = "button";
    deleteButton.textContent = "删除";
    deleteButton.dataset.action = "delete";
    deleteButton.dataset.taskId = task.id;
    deleteButton.setAttribute("aria-label", "删除任务“" + task.text + "”");

    checkControl.append(checkbox, text);
    main.append(checkControl, status);
    item.append(main, deleteButton);

    return item;
  }

  function focusAfterRender(focusRequest) {
    if (!focusRequest) {
      return;
    }

    if (focusRequest.type === "input" || tasks.length === 0) {
      taskInput.focus();
      return;
    }

    if (focusRequest.type === "toggle") {
      const checkboxes = taskList.querySelectorAll('[data-action="toggle"]');
      const target = Array.from(checkboxes).find(
        (checkbox) => checkbox.dataset.taskId === focusRequest.id
      );
      if (target) {
        target.focus();
      }
      return;
    }

    if (focusRequest.type === "delete") {
      const targetIndex = Math.min(
        Math.max(focusRequest.index, 0),
        tasks.length - 1
      );
      const item = taskList.children[targetIndex];
      const target = item && item.querySelector('[data-action="delete"]');
      if (target) {
        target.focus();
      }
    }
  }

  function render(focusRequest) {
    const completedCount = tasks.filter((task) => task.completed).length;
    const remainingCount = tasks.length - completedCount;

    taskSummary.textContent =
      tasks.length === 0
        ? "暂无任务"
        : "共 " + tasks.length + " 项，" + remainingCount + " 项未完成";

    const fragment = document.createDocumentFragment();
    for (const task of tasks) {
      fragment.append(createTaskElement(task));
    }

    taskList.replaceChildren(fragment);
    taskList.hidden = tasks.length === 0;
    emptyState.hidden = tasks.length !== 0;

    focusAfterRender(focusRequest);
  }

  function addTask(text) {
    const task = {
      id: createTaskId(),
      text,
      completed: false,
      createdAt: Date.now()
    };

    tasks.push(task);
    taskInput.value = "";
    clearInputError();
    render({ type: "input" });

    const saved = saveTasks();
    announce(saved ? "已添加任务。" : "已添加任务，但当前无法保存到浏览器。");
  }

  function toggleTask(taskId) {
    const task = tasks.find((item) => item.id === taskId);
    if (!task) {
      announce("任务已不存在，未进行更改。");
      return;
    }

    task.completed = !task.completed;
    render({ type: "toggle", id: taskId });

    const saved = saveTasks();
    const message = task.completed ? "任务已标记为完成。" : "任务已恢复为未完成。";
    announce(saved ? message : message + "当前无法保存到浏览器。");
  }

  function deleteTask(taskId) {
    const taskIndex = tasks.findIndex((item) => item.id === taskId);
    if (taskIndex === -1) {
      announce("任务已不存在，未进行更改。");
      return;
    }

    tasks.splice(taskIndex, 1);
    render({ type: "delete", index: taskIndex });

    const saved = saveTasks();
    announce(saved ? "任务已删除。" : "任务已删除，但当前无法保存到浏览器。");
  }

  form.addEventListener("submit", (event) => {
    event.preventDefault();

    const text = taskInput.value.trim();
    if (text.length === 0) {
      const isRepeatedSubmit =
        Date.now() - lastSuccessfulSubmitAt < DUPLICATE_SUBMIT_WINDOW_MS;
      if (!isRepeatedSubmit) {
        showInputError("请输入任务内容，不能只包含空格。");
      }
      return;
    }

    if (text.length > MAX_TASK_LENGTH) {
      showInputError("任务内容不能超过 200 个字符。");
      return;
    }

    lastSuccessfulSubmitAt = Date.now();
    addTask(text);
  });

  taskInput.addEventListener("input", () => {
    if (taskInput.getAttribute("aria-invalid") === "true") {
      clearInputError();
    }
  });

  taskInput.addEventListener("compositionstart", () => {
    isComposing = true;
  });

  taskInput.addEventListener("compositionend", () => {
    isComposing = false;
  });

  form.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && (event.isComposing || isComposing)) {
      event.preventDefault();
    }
  });

  taskList.addEventListener("change", (event) => {
    const checkbox = event.target.closest('[data-action="toggle"]');
    if (!checkbox) {
      return;
    }
    toggleTask(checkbox.dataset.taskId);
  });

  taskList.addEventListener("click", (event) => {
    const deleteButton = event.target.closest('[data-action="delete"]');
    if (!deleteButton || event.detail > 1) {
      return;
    }
    deleteTask(deleteButton.dataset.taskId);
  });

  loadTasks();
  render();
})();
