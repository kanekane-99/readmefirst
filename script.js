"use strict";

const STORAGE_KEY = "read-me-first.books";
const FIELDS = ["title", "author", "year", "editor", "notes"];
const SEARCHED_FIELDS = ["title", "author", "editor"];

const $ = (id) => document.getElementById(id);
const search = $("search");
const clearSearch = $("clear-search");
const statusBar = $("status");
const bookList = $("book-list");
const addDialog = $("add-dialog");
const addForm = addDialog.querySelector("form");
const duplicateWarning = $("duplicate-warning");
const addSave = $("add-save");
const aboutDialog = $("about-dialog");
const aboutForm = aboutDialog.querySelector("form");
const importFile = $("import-file");

let books = loadBooks();
let openBookId = null;

/* Storage */
function loadBooks() {
  let saved = null;
  try {
    saved = localStorage.getItem(STORAGE_KEY);
    const list = JSON.parse(saved ?? "[]");
    if (!Array.isArray(list)) throw new Error("Not a list");
    return list;
  } catch {
    // Unreadable data: keep a copy, so that the next save does not destroy it
    try {
      if (saved) localStorage.setItem(`${STORAGE_KEY}.unreadable`, saved);
    } catch {}
    return [];
  }
}

// Returns false, leaving everything as it was, if the browser refuses to save
function saveBooks(next) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    return false;
  }
  books = next;
  render();
  return true;
}

function createBook(values) {
  const now = new Date().toISOString();
  const id =
    crypto.randomUUID?.() ??
    `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  return { id, ...values, createdAt: now, updatedAt: now };
}

/* Text comparison */
const tidy = (text) =>
  text.normalize("NFC").replace(/[‘’]/g, "'").replace(/\s+/g, " ").trim().toLowerCase();

const withoutAccents = (text) => tidy(text).normalize("NFD").replace(/\p{M}/gu, "");

const duplicateKey = (book) => JSON.stringify([tidy(book.title), tidy(book.author)]);

const alphabetical = new Intl.Collator("it", { numeric: true });

/* List */
function render() {
  const sorted = [...books].sort(
    (a, b) =>
      alphabetical.compare(a.title, b.title) || alphabetical.compare(a.author, b.author)
  );

  bookList.replaceChildren(
    ...sorted.map((book) => {
      const row = document.createElement("tr");
      row.dataset.id = book.id;

      const open = document.createElement("button");
      open.type = "button";
      open.className = "open-book";
      open.textContent = book.title;
      row.insertCell().append(open);

      for (const field of ["author", "year", "editor"]) {
        row.insertCell().textContent = book[field];
      }
      return row;
    })
  );

  $("empty").hidden = books.length > 0;
  highlight();
}

function showStatus(message) {
  statusBar.textContent = message;
  statusBar.hidden = !message;
}

/* Search */
function highlight() {
  const query = withoutAccents(search.value);
  const byId = new Map(books.map((book) => [book.id, book]));
  let first = null;

  for (const row of bookList.rows) {
    const book = byId.get(row.dataset.id);
    const found =
      query !== "" &&
      SEARCHED_FIELDS.some((field) => withoutAccents(book[field]).includes(query));
    row.classList.toggle("found", found);
    if (found) first ??= row;
  }

  clearSearch.hidden = search.value === "";
  showStatus(query && !first ? "Not at home!" : "");
  return first;
}

search.addEventListener("input", () => {
  highlight()?.scrollIntoView({ block: "nearest" });
});

clearSearch.addEventListener("click", () => {
  search.value = "";
  highlight();
  search.focus();
});

/* Windows */
for (const dialog of [addDialog, aboutDialog]) {
  dialog.querySelector(".close").addEventListener("click", () => dialog.close());
}

// Returns null, pointing at the title, if the title is missing
function readForm(form) {
  const values = Object.fromEntries(
    FIELDS.map((field) => [field, form.elements[field].value.trim()])
  );
  if (values.title) return values;
  form.elements.title.value = "";
  form.reportValidity();
  return null;
}

const SAVE_ERROR = "The browser could not save your books.";

function resetDuplicateWarning() {
  duplicateWarning.hidden = true;
  addSave.textContent = "Save";
}

$("add-new").addEventListener("click", () => {
  addForm.reset();
  resetDuplicateWarning();
  addDialog.showModal();
});

addForm.addEventListener("input", resetDuplicateWarning);

addForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const values = readForm(addForm);
  if (!values) return;

  const key = duplicateKey(values);
  if (duplicateWarning.hidden && books.some((book) => duplicateKey(book) === key)) {
    duplicateWarning.hidden = false;
    addSave.textContent = "Add anyway";
    return;
  }

  if (saveBooks([...books, createBook(values)])) addDialog.close();
  else alert(SAVE_ERROR);
});

bookList.addEventListener("click", (event) => {
  const row = event.target.closest("tr");
  const book = books.find(({ id }) => id === row?.dataset.id);
  if (!book) return;
  openBookId = book.id;
  for (const field of FIELDS) aboutForm.elements[field].value = book[field];
  aboutDialog.showModal();
});

aboutForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const values = readForm(aboutForm);
  if (!values) return;

  const next = books.map((book) =>
    book.id === openBookId
      ? { ...book, ...values, updatedAt: new Date().toISOString() }
      : book
  );
  if (saveBooks(next)) aboutDialog.close();
  else alert(SAVE_ERROR);
});

$("delete-book").addEventListener("click", () => {
  if (saveBooks(books.filter(({ id }) => id !== openBookId))) aboutDialog.close();
  else alert(SAVE_ERROR);
});

/* Export List */
function toCsv(list) {
  const cell = (text) => (/[",;\r\n]|^\s|\s$/.test(text) ? `"${text.replaceAll('"', '""')}"` : text);
  const header = FIELDS.map((field) => field[0].toUpperCase() + field.slice(1));
  return [header, ...list.map((book) => FIELDS.map((field) => book[field]))]
    .map((row) => row.map(cell).join(",") + "\r\n")
    .join("");
}

$("export-list").addEventListener("click", () => {
  if (books.length === 0) {
    showStatus("No books to export.");
    return;
  }
  const today = new Date();
  const date = [today.getFullYear(), today.getMonth() + 1, today.getDate()]
    .map((part) => String(part).padStart(2, "0"))
    .join("-");
  // The initial mark tells Excel that the file is UTF-8, so accents stay intact
  const url = URL.createObjectURL(
    new Blob(["﻿", toCsv(books)], { type: "text/csv;charset=utf-8" })
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = `read-me-first-${date}.csv`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
});

/* Import List */
function parseCsv(text, separator) {
  const rows = [];
  let row = [];
  let cell = "";
  let quoted = false;

  const endCell = () => {
    row.push(cell);
    cell = "";
  };
  const endRow = () => {
    endCell();
    rows.push(row);
    row = [];
  };

  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char !== '"') cell += char;
      else if (text[i + 1] === '"') cell += text[++i];
      else quoted = false;
    } else if (char === '"' && cell === "") quoted = true;
    else if (char === separator) endCell();
    else if (char === "\n") endRow();
    else if (char !== "\r" || text[i + 1] !== "\n") cell += char;
  }
  if (cell !== "" || row.length > 0) endRow();
  return rows;
}

// Returns null if the file has no "Title" column
function booksFromCsv(text) {
  let best = null;
  for (const separator of [",", ";"]) {
    const [header = [], ...rows] = parseCsv(text, separator);
    const names = header.map(tidy);
    const columns = FIELDS.map((field) => names.indexOf(field));
    const known = columns.filter((column) => column >= 0).length;
    if (columns[0] >= 0 && known > (best?.known ?? 0)) best = { columns, known, rows };
  }
  if (!best) return null;

  return best.rows
    .map((row) =>
      Object.fromEntries(
        FIELDS.map((field, i) => [field, (row[best.columns[i]] ?? "").trim()])
      )
    )
    .filter((values) => values.title);
}

async function readText(file) {
  const bytes = await file.arrayBuffer();
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    // Older Excel files
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

const count = (number) => `${number} ${number === 1 ? "book" : "books"}`;

$("import-list").addEventListener("click", () => importFile.click());

importFile.addEventListener("change", async () => {
  const [file] = importFile.files;
  if (!file) return;

  let imported = null;
  try {
    imported = booksFromCsv(await readText(file));
  } catch {}
  importFile.value = "";

  if (!imported) {
    showStatus("This file is not a book list.");
    return;
  }

  // Compared only with the books already here: copies added on purpose survive a backup
  const owned = new Set(books.map(duplicateKey));
  const added = imported.filter((values) => !owned.has(duplicateKey(values)));
  const skipped = imported.length - added.length;

  if (added.length > 0 && !saveBooks([...books, ...added.map(createBook)])) {
    showStatus(SAVE_ERROR);
    return;
  }
  showStatus(
    `${count(added.length)} added` + (skipped ? `, ${skipped} already at home.` : ".")
  );
});

/* Keeps several open tabs aligned */
window.addEventListener("storage", (event) => {
  if (event.key !== STORAGE_KEY && event.key !== null) return;
  books = loadBooks();
  render();
});

render();
