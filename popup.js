const BOARD_KEY = "board";
const LEGACY_KEYS = ["board", "todos"];
const ITEM_MAX = 200;
const SECTION_MAX = 40;

const menuButton = document.getElementById("menu-button");
const menu = document.getElementById("menu");
const addSectionOption = document.getElementById("add-section-option");
const removeSectionOption = document.getElementById("remove-section-option");
const exportOption = document.getElementById("export-option");
const importOption = document.getElementById("import-option");
const importFile = document.getElementById("import-file");
const sectionForm = document.getElementById("section-form");
const sectionInput = document.getElementById("section-name");
const sectionError = document.getElementById("section-error");
const cancelSection = document.getElementById("cancel-section");
const sectionsEl = document.getElementById("sections");
const form = document.getElementById("add-form");
const input = document.getElementById("new-item");
const list = document.getElementById("list");
const empty = document.getElementById("empty");
const count = document.getElementById("count");

let board = emptyBoard();

function emptyBoard() {
  return { sections: [], activeSectionId: null, items: [] };
}

function createId() {
  return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function normalizeText(value, maxLength) {
  return value.trim().slice(0, maxLength);
}

function activeSection(current) {
  return current.sections.find((section) => section.id === current.activeSectionId) || null;
}

function itemsForActive(current) {
  return current.items.filter((item) => item.sectionId === current.activeSectionId);
}

async function saveBoard(next) {
  try {
    await chrome.storage.local.set({ [BOARD_KEY]: next });
  } catch (error) {
    console.error(error);
    count.textContent = "Could not save";
    return false;
  }
  board = next;
  return true;
}

function normalizeBoard(value) {
  const sections = Array.isArray(value.sections)
    ? value.sections.filter((section) => section && section.id && section.name)
    : [];
  const sectionIds = new Set(sections.map((section) => section.id));
  const items = Array.isArray(value.items)
    ? value.items.filter((item) => item && item.id && item.text && sectionIds.has(item.sectionId))
    : [];
  const activeSectionId = sectionIds.has(value.activeSectionId)
    ? value.activeSectionId
    : sections[0]?.id || null;
  return { sections, activeSectionId, items };
}

function boardFromLegacy(todos) {
  const sectionId = createId();
  return {
    sections: [{ id: sectionId, name: "General" }],
    activeSectionId: sectionId,
    items: todos
      .filter((todo) => todo && todo.text)
      .map((todo) => ({
        id: todo.id || createId(),
        sectionId,
        text: normalizeText(String(todo.text), ITEM_MAX)
      }))
  };
}

async function loadBoard() {
  const local = await chrome.storage.local.get(LEGACY_KEYS);
  if (local[BOARD_KEY]) {
    return normalizeBoard(local[BOARD_KEY]);
  }

  const synced = await chrome.storage.sync.get(BOARD_KEY).catch(() => ({}));
  if (synced[BOARD_KEY]) {
    const migrated = normalizeBoard(synced[BOARD_KEY]);
    await chrome.storage.local.set({ [BOARD_KEY]: migrated });
    return migrated;
  }

  const legacy = Array.isArray(local.todos) ? local.todos : [];
  if (legacy.length === 0) {
    return emptyBoard();
  }

  const migrated = boardFromLegacy(legacy);
  await chrome.storage.local.set({ [BOARD_KEY]: migrated });
  return migrated;
}

function setMenu(mode) {
  const open = mode !== "closed";
  const section = activeSection(board);
  const showOptions = mode === "options";
  menu.hidden = !open;
  menuButton.setAttribute("aria-expanded", String(open));
  addSectionOption.hidden = !showOptions;
  removeSectionOption.hidden = !showOptions || !section;
  removeSectionOption.textContent = section ? `Remove ${section.name}` : "Remove section";
  exportOption.hidden = !showOptions;
  importOption.hidden = !showOptions;
  sectionForm.hidden = mode !== "create";
  sectionError.hidden = true;
  if (mode === "create") {
    sectionInput.value = "";
    sectionInput.focus();
  }
}

function exportFileName() {
  const stamp = new Date().toISOString().slice(0, 10);
  return `todo-backup-${stamp}.json`;
}

function exportBoard() {
  const payload = {
    version: 1,
    exportedAt: new Date().toISOString(),
    board: {
      sections: board.sections,
      activeSectionId: board.activeSectionId,
      items: board.items
    }
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = exportFileName();
  link.click();
  URL.revokeObjectURL(url);
  setMenu("closed");
  count.textContent = "Exported to Downloads";
}

function parseImportPayload(raw) {
  const data = JSON.parse(raw);
  if (data && data.board) {
    return normalizeBoard(data.board);
  }
  if (data && Array.isArray(data.sections) && Array.isArray(data.items)) {
    return normalizeBoard(data);
  }
  throw new Error("Invalid backup file");
}

async function importBoardFromFile(file) {
  const text = await file.text();
  const next = parseImportPayload(text);
  if (!(await saveBoard(next))) {
    return;
  }
  setMenu("closed");
  render(next);
  count.textContent = next.sections.length
    ? `Imported ${next.sections.length} sections`
    : "Imported empty list";
}

function showSectionError(message) {
  sectionError.textContent = message;
  sectionError.hidden = false;
}

function render(current) {
  const section = activeSection(current);
  const items = itemsForActive(current);
  sectionsEl.replaceChildren();
  sectionsEl.hidden = current.sections.length === 0;

  for (const entry of current.sections) {
    const tab = document.createElement("button");
    tab.type = "button";
    tab.className = "section-tab";
    tab.textContent = entry.name;
    tab.setAttribute("aria-selected", String(entry.id === current.activeSectionId));
    tab.addEventListener("click", () => selectSection(entry.id));
    sectionsEl.append(tab);
  }

  form.hidden = !section;
  list.replaceChildren();

  if (!section) {
    count.textContent = "No sections";
    empty.hidden = false;
    empty.textContent = "Add a section from the menu, such as Work or Personal.";
    return;
  }

  const label = items.length === 1 ? "1 item" : `${items.length} items`;
  count.textContent = `${section.name} · ${label}`;
  empty.hidden = items.length > 0;
  empty.textContent = `Nothing in ${section.name} yet.`;

  for (const item of items) {
    list.append(renderItem(item));
  }
}

function renderItem(item) {
  const row = document.createElement("li");
  row.className = "item";

  const text = document.createElement("span");
  text.textContent = item.text;

  const remove = document.createElement("button");
  remove.type = "button";
  remove.className = "remove";
  remove.textContent = "×";
  remove.setAttribute("aria-label", `Remove ${item.text}`);
  remove.addEventListener("click", () => removeItem(item.id));

  row.append(text, remove);
  return row;
}

async function selectSection(id) {
  if (id === board.activeSectionId) {
    return;
  }
  const next = { ...board, activeSectionId: id };
  if (!(await saveBoard(next))) {
    return;
  }
  render(next);
}

async function addSection(name) {
  const cleaned = normalizeText(name, SECTION_MAX);
  if (!cleaned) {
    showSectionError("Enter a section name.");
    return;
  }
  const duplicate = board.sections.some(
    (section) => section.name.toLowerCase() === cleaned.toLowerCase()
  );
  if (duplicate) {
    showSectionError("That section already exists.");
    return;
  }

  const section = { id: createId(), name: cleaned };
  const next = {
    ...board,
    sections: [...board.sections, section],
    activeSectionId: section.id
  };
  if (!(await saveBoard(next))) {
    return;
  }
  setMenu("closed");
  render(next);
  input.focus();
}

async function addItem(text) {
  const cleaned = normalizeText(text, ITEM_MAX);
  if (!cleaned || !board.activeSectionId) {
    return false;
  }
  const item = { id: createId(), sectionId: board.activeSectionId, text: cleaned };
  const next = { ...board, items: [item, ...board.items] };
  if (!(await saveBoard(next))) {
    return false;
  }
  render(next);
  return true;
}

async function removeActiveSection() {
  const currentId = board.activeSectionId;
  if (!currentId) {
    return;
  }
  const index = board.sections.findIndex((section) => section.id === currentId);
  const sections = board.sections.filter((section) => section.id !== currentId);
  const nextActive = sections[index] || sections[index - 1] || null;
  const next = {
    ...board,
    sections,
    activeSectionId: nextActive ? nextActive.id : null,
    items: board.items.filter((item) => item.sectionId !== currentId)
  };
  if (!(await saveBoard(next))) {
    return;
  }
  setMenu("closed");
  render(next);
}

async function removeItem(id) {
  const next = { ...board, items: board.items.filter((item) => item.id !== id) };
  if (!(await saveBoard(next))) {
    return;
  }
  render(next);
}

function resizeItemField() {
  input.style.height = "auto";
  input.style.height = `${Math.min(input.scrollHeight, 120)}px`;
}

function insertNewline(field) {
  const start = field.selectionStart;
  const end = field.selectionEnd;
  field.value = `${field.value.slice(0, start)}\n${field.value.slice(end)}`;
  field.selectionStart = start + 1;
  field.selectionEnd = start + 1;
  resizeItemField();
}

menuButton.addEventListener("click", () => {
  setMenu(menu.hidden ? "options" : "closed");
});

addSectionOption.addEventListener("click", () => {
  setMenu("create");
});

removeSectionOption.addEventListener("click", () => {
  removeActiveSection().catch((error) => {
    console.error(error);
  });
});

exportOption.addEventListener("click", () => {
  exportBoard();
});

importOption.addEventListener("click", () => {
  setMenu("closed");
  importFile.value = "";
  importFile.click();
});

importFile.addEventListener("change", () => {
  const file = importFile.files && importFile.files[0];
  if (!file) {
    return;
  }
  importBoardFromFile(file).catch((error) => {
    console.error(error);
    count.textContent = "Could not import that file";
  });
});

cancelSection.addEventListener("click", () => {
  setMenu("closed");
});

sectionForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  await addSection(sectionInput.value);
});

input.addEventListener("keydown", (event) => {
  if (event.key !== "Enter") {
    return;
  }
  if (event.metaKey) {
    event.preventDefault();
    insertNewline(input);
    return;
  }
  if (event.shiftKey || event.ctrlKey || event.altKey) {
    return;
  }
  event.preventDefault();
  form.requestSubmit();
});

input.addEventListener("input", resizeItemField);

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const saved = await addItem(input.value);
  if (!saved) {
    return;
  }
  input.value = "";
  resizeItemField();
  input.focus();
});

document.addEventListener("click", (event) => {
  if (!menu.hidden && !menuButton.contains(event.target) && !menu.contains(event.target)) {
    setMenu("closed");
  }
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !menu.hidden) {
    setMenu("closed");
  }
});

loadBoard()
  .then((loaded) => {
    board = loaded;
    render(board);
  })
  .catch((error) => {
    count.textContent = "Could not load items";
    console.error(error);
  });
