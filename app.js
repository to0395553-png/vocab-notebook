(() => {
  "use strict";

  const STORAGE_KEY = "vocab-notebook.entries.v2";
  const LEGACY_STORAGE_KEY = "vocab-notebook.entries.v1";
  const THEME_KEY = "vocab-notebook.theme";
  const DICTIONARY = window.COLLINS_DICTIONARY || {};
  const DICTIONARY_KEYS = Object.keys(DICTIONARY);
  const CASEFOLD_INDEX = buildCasefoldIndex(DICTIONARY_KEYS);
  const $ = (selector) => document.querySelector(selector);

  const elements = {
    form: $("#wordForm"),
    editingId: $("#editingId"),
    word: $("#wordInput"),
    meaning: $("#meaningInput"),
    note: $("#noteInput"),
    lookupButton: $("#lookupButton"),
    dictionaryBox: $("#dictionaryBox"),
    dictionaryStatus: $("#dictionaryStatus"),
    dictionarySenses: $("#dictionarySenses"),
    saveButton: $("#saveButton"),
    cancelEdit: $("#cancelEdit"),
    focusAdd: $("#focusAdd"),
    search: $("#searchInput"),
    sort: $("#sortSelect"),
    body: $("#wordTableBody"),
    empty: $("#emptyState"),
    selectAll: $("#selectAll"),
    batchBar: $("#batchBar"),
    selectedCount: $("#selectedCount"),
    batchDelete: $("#batchDelete"),
    clearSelection: $("#clearSelection"),
    totalCount: $("#totalCount"),
    noteCount: $("#noteCount"),
    monthCount: $("#monthCount"),
    exportExcel: $("#exportExcel"),
    exportCsv: $("#exportCsv"),
    exportAnki: $("#exportAnki"),
    exportJson: $("#exportJson"),
    importFile: $("#importFile"),
    clearAll: $("#clearAll"),
    toastRegion: $("#toastRegion"),
    themeToggle: $("#themeToggle"),
    dialog: $("#confirmDialog"),
    dialogTitle: $("#dialogTitle"),
    dialogMessage: $("#dialogMessage")
  };

  let entries = loadEntries();
  let selectedIds = new Set();
  let currentLookup = null;
  let lookupTimer = null;
  let confirmResolver = null;

  init();

  function init() {
    applyTheme(localStorage.getItem(THEME_KEY) || "light");
    bindEvents();
    render();
    registerServiceWorker();
  }

  function bindEvents() {
    elements.form.addEventListener("submit", handleSubmit);
    elements.cancelEdit.addEventListener("click", resetForm);
    elements.focusAdd.addEventListener("click", () => {
      resetForm();
      elements.word.focus();
      window.scrollTo({ top: 0, behavior: "smooth" });
    });

    elements.lookupButton.addEventListener("click", () => lookupWord(false));
    elements.word.addEventListener("input", handleWordInput);
    elements.word.addEventListener("keydown", (event) => {
      if (event.key === "Enter" && !event.metaKey && !event.ctrlKey) {
        event.preventDefault();
        lookupWord(false);
      }
    });

    elements.search.addEventListener("input", renderTable);
    elements.sort.addEventListener("change", renderTable);
    elements.selectAll.addEventListener("change", handleSelectAll);
    elements.batchDelete.addEventListener("click", deleteSelected);
    elements.clearSelection.addEventListener("click", clearSelection);

    elements.body.addEventListener("click", handleTableClick);
    elements.body.addEventListener("change", handleRowSelection);

    elements.exportExcel.addEventListener("click", exportExcel);
    elements.exportCsv.addEventListener("click", exportCsv);
    elements.exportAnki.addEventListener("click", exportAnki);
    elements.exportJson.addEventListener("click", exportJson);
    elements.importFile.addEventListener("change", importFile);
    elements.clearAll.addEventListener("click", clearAllData);
    elements.themeToggle.addEventListener("click", toggleTheme);

    document.addEventListener("keydown", (event) => {
      if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
        event.preventDefault();
        if (document.activeElement && ["INPUT", "TEXTAREA"].includes(document.activeElement.tagName)) {
          elements.form.requestSubmit();
        }
      }
    });

    elements.dialog.addEventListener("close", () => {
      if (confirmResolver) {
        confirmResolver(elements.dialog.returnValue === "confirm");
        confirmResolver = null;
      }
    });
  }

  function buildCasefoldIndex(keys) {
    const index = new Map();
    for (const key of keys) {
      const folded = normalizeWord(key).toLocaleLowerCase();
      if (!index.has(folded)) index.set(folded, []);
      index.get(folded).push(key);
    }
    return index;
  }

  function normalizeWord(value) {
    return String(value || "")
      .trim()
      .replace(/[’‘]/g, "'")
      .replace(/[‐‑–—]/g, "-")
      .replace(/\s+/g, " ");
  }

  function findDictionaryEntry(input) {
    const word = normalizeWord(input);
    if (!word) return null;

    if (Object.prototype.hasOwnProperty.call(DICTIONARY, word)) {
      return { headword: word, senses: DICTIONARY[word] };
    }

    const candidates = CASEFOLD_INDEX.get(word.toLocaleLowerCase()) || [];
    if (!candidates.length) return null;

    const preferred = candidates.find((candidate) => candidate === word.toLocaleLowerCase()) || candidates[0];
    return { headword: preferred, senses: DICTIONARY[preferred] };
  }

  function handleWordInput() {
    clearTimeout(lookupTimer);
    currentLookup = null;
    elements.meaning.value = "";

    const word = normalizeWord(elements.word.value);
    if (!word) {
      renderDictionaryState("waiting", "输入单词后，将自动从柯林斯词典中检索。");
      return;
    }

    renderDictionaryState("waiting", "正在等待检索……");
    lookupTimer = setTimeout(() => lookupWord(true), 320);
  }

  function lookupWord(silent = false) {
    clearTimeout(lookupTimer);
    const query = normalizeWord(elements.word.value);

    if (!query) {
      renderDictionaryState("error", "请先输入需要查询的单词。");
      if (!silent) toast("请先输入单词。", "error");
      return null;
    }

    const result = findDictionaryEntry(query);
    if (!result || !Array.isArray(result.senses) || !result.senses.length) {
      currentLookup = null;
      elements.meaning.value = "";
      renderDictionaryState("error", `词典中没有找到“${query}”的“词性 + 中文翻译”词条。`);
      if (!silent) toast("未找到可用词典释义。", "error");
      return null;
    }

    currentLookup = {
      query,
      headword: result.headword,
      senses: result.senses.map((sense) => [String(sense[0]), String(sense[1])])
    };
    elements.word.value = result.headword;
    elements.meaning.value = formatMeaning(currentLookup.senses);
    renderDictionaryResult(currentLookup.headword, currentLookup.senses);
    return currentLookup;
  }

  function renderDictionaryState(state, message) {
    elements.dictionaryBox.className = `dictionary-box is-${state}`;
    elements.dictionaryStatus.textContent = message;
    elements.dictionaryStatus.classList.remove("hidden");
    elements.dictionarySenses.classList.add("hidden");
    elements.dictionarySenses.innerHTML = "";
  }

  function renderDictionaryResult(headword, senses) {
    elements.dictionaryBox.className = "dictionary-box is-found";
    elements.dictionaryStatus.textContent = `${headword} · ${senses.length} 个义项`;
    elements.dictionaryStatus.classList.remove("hidden");
    elements.dictionarySenses.innerHTML = senses.map(([pos, translation]) => `
      <div class="dictionary-sense">
        <span class="dictionary-pos">${escapeHtml(pos)}</span>
        <span class="dictionary-translation">${escapeHtml(translation)}</span>
      </div>
    `).join("");
    elements.dictionarySenses.classList.remove("hidden");
  }

  function formatMeaning(senses) {
    return senses.map(([pos, translation]) => `${pos}｜${translation}`).join("\n");
  }

  function loadEntries() {
    try {
      const current = localStorage.getItem(STORAGE_KEY);
      const legacy = localStorage.getItem(LEGACY_STORAGE_KEY);
      const raw = JSON.parse(current || legacy || "[]");
      if (!Array.isArray(raw)) return [];
      const normalized = raw.map(normalizeEntry).filter(Boolean);
      if (!current && legacy) localStorage.setItem(STORAGE_KEY, JSON.stringify(normalized));
      return normalized;
    } catch (error) {
      console.error(error);
      return [];
    }
  }

  function normalizeEntry(item) {
    if (!item || typeof item !== "object") return null;
    const word = normalizeWord(item.word);
    const meaning = String(item.meaning || "").trim();
    if (!word || !meaning) return null;

    const now = new Date().toISOString();
    const senses = Array.isArray(item.senses)
      ? item.senses
          .filter((sense) => Array.isArray(sense) && sense.length >= 2)
          .map((sense) => [String(sense[0]).trim(), String(sense[1]).trim()])
          .filter((sense) => sense[0] && sense[1])
      : [];

    return {
      id: String(item.id || generateId()),
      word,
      meaning,
      senses,
      note: String(item.note || "").trim(),
      createdAt: isValidDate(item.createdAt) ? item.createdAt : now,
      updatedAt: isValidDate(item.updatedAt) ? item.updatedAt : now
    };
  }

  function generateId() {
    if (globalThis.crypto && typeof globalThis.crypto.randomUUID === "function") {
      return globalThis.crypto.randomUUID();
    }
    return `word-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  }

  function isValidDate(value) {
    return typeof value === "string" && !Number.isNaN(Date.parse(value));
  }

  function persist() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(entries));
  }

  function handleSubmit(event) {
    event.preventDefault();

    const word = normalizeWord(elements.word.value);
    const note = elements.note.value.trim();
    const editingId = elements.editingId.value;

    if (!word) {
      toast("请填写单词。", "error");
      return;
    }

    if (!currentLookup || normalizeWord(currentLookup.headword) !== word) {
      const result = lookupWord(false);
      if (!result) return;
    }

    const meaning = formatMeaning(currentLookup.senses);
    const duplicate = entries.find(
      (entry) => entry.word.toLocaleLowerCase() === word.toLocaleLowerCase() && entry.id !== editingId
    );

    if (duplicate) {
      toast(`“${word}”已经存在，可直接编辑原记录。`, "error");
      return;
    }

    const now = new Date().toISOString();
    if (editingId) {
      entries = entries.map((entry) =>
        entry.id === editingId
          ? { ...entry, word, meaning, senses: currentLookup.senses, note, updatedAt: now }
          : entry
      );
      toast("已更新单词。 ");
    } else {
      entries.unshift({
        id: generateId(),
        word,
        meaning,
        senses: currentLookup.senses,
        note,
        createdAt: now,
        updatedAt: now
      });
      toast("已保存单词。 ");
    }

    persist();
    resetForm();
    render();
  }

  function resetForm() {
    elements.form.reset();
    elements.editingId.value = "";
    elements.meaning.value = "";
    currentLookup = null;
    elements.saveButton.textContent = "保存单词";
    elements.cancelEdit.classList.add("hidden");
    renderDictionaryState("waiting", "输入单词后，将自动从柯林斯词典中检索。");
  }

  function startEdit(id) {
    const entry = entries.find((item) => item.id === id);
    if (!entry) return;

    elements.editingId.value = entry.id;
    elements.word.value = entry.word;
    elements.note.value = entry.note;
    elements.saveButton.textContent = "保存修改";
    elements.cancelEdit.classList.remove("hidden");

    const dictionaryResult = findDictionaryEntry(entry.word);
    if (dictionaryResult) {
      currentLookup = {
        query: entry.word,
        headword: dictionaryResult.headword,
        senses: dictionaryResult.senses.map((sense) => [String(sense[0]), String(sense[1])])
      };
      elements.word.value = dictionaryResult.headword;
      elements.meaning.value = formatMeaning(currentLookup.senses);
      renderDictionaryResult(currentLookup.headword, currentLookup.senses);
    } else if (entry.senses.length) {
      currentLookup = { query: entry.word, headword: entry.word, senses: entry.senses };
      elements.meaning.value = formatMeaning(entry.senses);
      renderDictionaryResult(entry.word, entry.senses);
    } else {
      currentLookup = null;
      elements.meaning.value = "";
      renderDictionaryState("error", "当前记录未匹配到词典释义，请重新查词后再保存。 ");
    }

    window.scrollTo({ top: 0, behavior: "smooth" });
    setTimeout(() => elements.word.focus(), 250);
  }

  async function deleteOne(id) {
    const entry = entries.find((item) => item.id === id);
    if (!entry) return;

    const confirmed = await confirmAction("删除单词", `确定删除“${entry.word}”吗？此操作无法撤销。`);
    if (!confirmed) return;

    entries = entries.filter((item) => item.id !== id);
    selectedIds.delete(id);
    persist();
    render();
    toast("已删除单词。 ");
  }

  function handleTableClick(event) {
    const button = event.target.closest("button[data-action]");
    if (!button) return;
    const { action, id } = button.dataset;
    if (action === "edit") startEdit(id);
    if (action === "delete") deleteOne(id);
  }

  function handleRowSelection(event) {
    const checkbox = event.target.closest('input[data-role="select-row"]');
    if (!checkbox) return;
    if (checkbox.checked) selectedIds.add(checkbox.value);
    else selectedIds.delete(checkbox.value);
    updateSelectionUI();
  }

  function handleSelectAll() {
    const visible = getFilteredEntries();
    if (elements.selectAll.checked) visible.forEach((entry) => selectedIds.add(entry.id));
    else visible.forEach((entry) => selectedIds.delete(entry.id));
    renderTable();
  }

  function clearSelection() {
    selectedIds.clear();
    renderTable();
  }

  async function deleteSelected() {
    if (!selectedIds.size) return;
    const confirmed = await confirmAction(
      "删除所选单词",
      `确定删除已选择的 ${selectedIds.size} 个单词吗？此操作无法撤销。`
    );
    if (!confirmed) return;

    entries = entries.filter((entry) => !selectedIds.has(entry.id));
    selectedIds.clear();
    persist();
    render();
    toast("已删除所选单词。 ");
  }

  function render() {
    renderTable();
    renderStats();
  }

  function renderStats() {
    const now = new Date();
    const currentYear = now.getFullYear();
    const currentMonth = now.getMonth();

    elements.totalCount.textContent = entries.length;
    elements.noteCount.textContent = entries.filter((entry) => entry.note.trim()).length;
    elements.monthCount.textContent = entries.filter((entry) => {
      const date = new Date(entry.createdAt);
      return date.getFullYear() === currentYear && date.getMonth() === currentMonth;
    }).length;
  }

  function renderTable() {
    const visible = getFilteredEntries();
    elements.body.innerHTML = "";

    for (const entry of visible) {
      const row = document.createElement("tr");
      row.innerHTML = `
        <td class="check-cell">
          <input type="checkbox" data-role="select-row" value="${escapeAttribute(entry.id)}"
            aria-label="选择 ${escapeAttribute(entry.word)}" ${selectedIds.has(entry.id) ? "checked" : ""}>
        </td>
        <td class="word-cell"><strong>${escapeHtml(entry.word)}</strong></td>
        <td>${renderMeaningCell(entry)}</td>
        <td class="note-cell"><div class="cell-text">${entry.note ? escapeHtml(entry.note) : "—"}</div></td>
        <td>${formatDate(entry.updatedAt)}</td>
        <td>
          <div class="row-actions">
            <button class="icon-button" type="button" data-action="edit" data-id="${escapeAttribute(entry.id)}">编辑</button>
            <button class="icon-button delete" type="button" data-action="delete" data-id="${escapeAttribute(entry.id)}">删除</button>
          </div>
        </td>
      `;
      elements.body.appendChild(row);
    }

    elements.empty.classList.toggle("hidden", visible.length > 0);
    document.querySelector("table").classList.toggle("hidden", visible.length === 0);

    const visibleIds = new Set(visible.map((entry) => entry.id));
    const selectedVisibleCount = [...selectedIds].filter((id) => visibleIds.has(id)).length;
    elements.selectAll.checked = visible.length > 0 && selectedVisibleCount === visible.length;
    elements.selectAll.indeterminate = selectedVisibleCount > 0 && selectedVisibleCount < visible.length;
    updateSelectionUI();
  }

  function renderMeaningCell(entry) {
    if (entry.senses && entry.senses.length) {
      return `<div class="meaning-list">${entry.senses.map(([pos, translation]) => `
        <div class="meaning-item">
          <span class="dictionary-pos">${escapeHtml(pos)}</span>
          <span>${escapeHtml(translation)}</span>
        </div>
      `).join("")}</div>`;
    }
    return `<div class="cell-text">${escapeHtml(entry.meaning)}</div>`;
  }

  function getFilteredEntries() {
    const query = elements.search.value.trim().toLocaleLowerCase();
    let result = entries.filter((entry) => {
      if (!query) return true;
      return [entry.word, entry.meaning, entry.note].some((value) =>
        value.toLocaleLowerCase().includes(query)
      );
    });

    switch (elements.sort.value) {
      case "oldest":
        result.sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
        break;
      case "az":
        result.sort((a, b) => a.word.localeCompare(b.word, "en", { sensitivity: "base" }));
        break;
      case "za":
        result.sort((a, b) => b.word.localeCompare(a.word, "en", { sensitivity: "base" }));
        break;
      case "updated":
        result.sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt));
        break;
      default:
        result.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    }
    return result;
  }

  function updateSelectionUI() {
    elements.selectedCount.textContent = selectedIds.size;
    elements.batchBar.classList.toggle("hidden", selectedIds.size === 0);
  }

  function exportCsv() {
    const rows = exportRows();
    if (!rows) return;
    const csv = [
      ["单词", "释义", "衍生联想笔记", "添加时间", "更新时间"],
      ...rows.map((entry) => [
        entry.word,
        entry.meaning,
        entry.note,
        formatDateTime(entry.createdAt),
        formatDateTime(entry.updatedAt)
      ])
    ].map((row) => row.map(csvCell).join(",")).join("\r\n");

    downloadBlob("\ufeff" + csv, "text/csv;charset=utf-8", datedFilename("词枝单词库", "csv"));
    toast("CSV 已导出。 ");
  }

  function exportExcel() {
    const rows = exportRows();
    if (!rows) return;
    const tableRows = rows.map((entry) => `
      <tr>
        <td>${escapeHtml(entry.word)}</td>
        <td style="white-space:pre-wrap">${escapeHtml(entry.meaning)}</td>
        <td style="white-space:pre-wrap">${escapeHtml(entry.note)}</td>
        <td>${escapeHtml(formatDateTime(entry.createdAt))}</td>
        <td>${escapeHtml(formatDateTime(entry.updatedAt))}</td>
      </tr>
    `).join("");

    const excelHtml = `<!doctype html><html xmlns:o="urn:schemas-microsoft-com:office:office"
      xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns="http://www.w3.org/TR/REC-html40">
      <head><meta charset="utf-8"></head><body><table border="1">
      <thead><tr><th>单词</th><th>释义</th><th>衍生联想笔记</th><th>添加时间</th><th>更新时间</th></tr></thead>
      <tbody>${tableRows}</tbody></table></body></html>`;

    downloadBlob("\ufeff" + excelHtml, "application/vnd.ms-excel;charset=utf-8", datedFilename("词枝单词库", "xls"));
    toast("Excel 兼容文件已导出。 ");
  }

  function exportAnki() {
    const rows = exportRows();
    if (!rows) return;
    const content = rows.map((entry) => [entry.word, entry.meaning, entry.note].map(tsvCell).join("\t")).join("\n");
    downloadBlob("\ufeff" + content, "text/plain;charset=utf-8", datedFilename("词枝-Anki", "txt"));
    toast("Anki 文件已导出。导入时请选择制表符分隔。 ");
  }

  function exportJson() {
    if (!entries.length) {
      toast("当前没有可导出的单词。", "error");
      return;
    }
    const backup = { app: "词枝", version: 2, exportedAt: new Date().toISOString(), entries };
    downloadBlob(JSON.stringify(backup, null, 2), "application/json;charset=utf-8", datedFilename("词枝完整备份", "json"));
    toast("完整备份已导出。 ");
  }

  function exportRows() {
    const rows = getFilteredEntries();
    if (!rows.length) {
      toast("当前没有可导出的单词。", "error");
      return null;
    }
    return rows;
  }

  async function importFile(event) {
    const file = event.target.files && event.target.files[0];
    event.target.value = "";
    if (!file) return;

    try {
      const text = await file.text();
      const imported = file.name.toLowerCase().endsWith(".json") ? parseJsonImport(text) : parseCsvImport(text);
      if (!imported.length) throw new Error("文件中没有有效单词记录。 ");

      const confirmed = await confirmAction(
        "导入数据",
        `检测到 ${imported.length} 条记录。将与现有单词合并，同名单词会保留现有版本。`
      );
      if (!confirmed) return;

      const existingWords = new Set(entries.map((entry) => entry.word.toLocaleLowerCase()));
      let added = 0;
      for (const item of imported) {
        if (existingWords.has(item.word.toLocaleLowerCase())) continue;
        entries.push(item);
        existingWords.add(item.word.toLocaleLowerCase());
        added += 1;
      }

      persist();
      render();
      toast(`导入完成，新增 ${added} 条记录。`);
    } catch (error) {
      console.error(error);
      toast(error.message || "导入失败，请检查文件格式。", "error");
    }
  }

  function parseJsonImport(text) {
    const parsed = JSON.parse(text);
    const source = Array.isArray(parsed) ? parsed : parsed.entries;
    if (!Array.isArray(source)) throw new Error("JSON 备份格式不正确。 ");
    return source.map(normalizeEntry).filter(Boolean);
  }

  function parseCsvImport(text) {
    const rows = parseCsv(text.replace(/^\uFEFF/, ""));
    if (rows.length < 2) return [];
    const headers = rows[0].map((cell) => cell.trim());
    const findIndex = (...names) => headers.findIndex((header) => names.includes(header));
    const wordIndex = findIndex("单词", "word", "Word");
    const meaningIndex = findIndex("释义", "meaning", "Meaning", "中文释义");
    const noteIndex = findIndex("衍生联想笔记", "联想笔记", "笔记", "note", "Note");
    if (wordIndex < 0 || meaningIndex < 0) throw new Error("CSV 必须包含“单词”和“释义”两列。 ");

    const now = new Date().toISOString();
    return rows.slice(1).map((row) => normalizeEntry({
      id: generateId(),
      word: row[wordIndex] || "",
      meaning: row[meaningIndex] || "",
      note: noteIndex >= 0 ? row[noteIndex] || "" : "",
      createdAt: now,
      updatedAt: now
    })).filter(Boolean);
  }

  function parseCsv(text) {
    const rows = [];
    let row = [];
    let cell = "";
    let quoted = false;
    for (let i = 0; i < text.length; i += 1) {
      const char = text[i];
      const next = text[i + 1];
      if (char === '"' && quoted && next === '"') {
        cell += '"'; i += 1;
      } else if (char === '"') {
        quoted = !quoted;
      } else if (char === "," && !quoted) {
        row.push(cell); cell = "";
      } else if ((char === "\n" || char === "\r") && !quoted) {
        if (char === "\r" && next === "\n") i += 1;
        row.push(cell); rows.push(row); row = []; cell = "";
      } else {
        cell += char;
      }
    }
    if (cell.length || row.length) { row.push(cell); rows.push(row); }
    return rows.filter((current) => current.some((value) => value.trim()));
  }

  async function clearAllData() {
    if (!entries.length) { toast("当前没有数据。 "); return; }
    const confirmed = await confirmAction("清空全部数据", `确定清空全部 ${entries.length} 个单词吗？建议先导出 JSON 备份。`);
    if (!confirmed) return;
    entries = [];
    selectedIds.clear();
    persist();
    resetForm();
    render();
    toast("全部数据已清空。 ");
  }

  function confirmAction(title, message) {
    elements.dialogTitle.textContent = title;
    elements.dialogMessage.textContent = message;
    elements.dialog.returnValue = "";
    elements.dialog.showModal();
    return new Promise((resolve) => { confirmResolver = resolve; });
  }

  function downloadBlob(content, type, filename) {
    const blob = new Blob([content], { type });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function csvCell(value) {
    const text = String(value ?? "");
    return `"${text.replace(/"/g, '""')}"`;
  }

  function tsvCell(value) {
    return String(value ?? "").replace(/\t/g, " ").replace(/\r?\n/g, "<br>");
  }

  function datedFilename(prefix, extension) {
    const date = new Date();
    const stamp = [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");
    return `${prefix}-${stamp}.${extension}`;
  }

  function formatDate(value) {
    return new Intl.DateTimeFormat("zh-CN", { year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(value));
  }

  function formatDateTime(value) {
    return new Intl.DateTimeFormat("zh-CN", {
      year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false
    }).format(new Date(value));
  }

  function toast(message, type = "success") {
    const item = document.createElement("div");
    item.className = `toast ${type}`;
    item.textContent = message;
    elements.toastRegion.appendChild(item);
    setTimeout(() => {
      item.style.opacity = "0";
      item.style.transform = "translateY(8px)";
      setTimeout(() => item.remove(), 180);
    }, 2600);
  }

  function escapeHtml(value) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }

  function escapeAttribute(value) { return escapeHtml(value); }

  function toggleTheme() {
    const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    applyTheme(next);
    localStorage.setItem(THEME_KEY, next);
  }

  function applyTheme(theme) {
    document.documentElement.dataset.theme = theme;
    elements.themeToggle.textContent = theme === "dark" ? "浅色模式" : "深色模式";
  }

  function registerServiceWorker() {
    if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
      navigator.serviceWorker.register("./service-worker.js").catch((error) => {
        console.warn("Service worker registration failed:", error);
      });
    }
  }
})();
