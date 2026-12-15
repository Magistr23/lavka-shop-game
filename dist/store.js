import { createGame, validateGame } from "./core.js";

export class ConflictError extends Error {
  constructor() {
    super("Игра изменилась в другой вкладке. Загрузите актуальное сохранение.");
    this.name = "ConflictError";
  }
}
export class CorruptSaveError extends Error {
  constructor(raw) {
    super(
      "Сохранение не прошло проверку. Оно не перезаписано. Можно скачать его для восстановления или начать новую игру.",
    );
    this.name = "CorruptSaveError";
    this.raw = raw;
  }
}
const txDone = (tx) =>
  new Promise((resolve, reject) => {
    tx.oncomplete = resolve;
    tx.onabort = () => reject(tx.error || new Error("Транзакция отменена."));
    tx.onerror = () => {};
  });
const request = (req) =>
  new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

/** IndexedDB serializes read-write transactions across tabs. Revision prevents stale UI overwrites. */
export class GameStore {
  constructor() {
    this.db = null;
    this.memory = null;
    this.persistent = false;
    this.notice = "";
  }
  async open() {
    try {
      this.db = await new Promise((resolve, reject) => {
        const req = indexedDB.open("lavka-game-v1", 1);
        req.onupgradeneeded = () => req.result.createObjectStore("slots");
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
        req.onblocked = () =>
          reject(new Error("Хранилище занято другой версией игры."));
      });
      this.db.onversionchange = () => this.db.close();
      this.persistent = true;
    } catch {
      this.persistent = false;
      this.notice =
        "Браузер не разрешил постоянное сохранение. Игра работает в памяти: перед закрытием скачайте JSON.";
      this.memory = { revision: 0, game: createGame() };
      return structuredClone(this.memory);
    }
    const tx = this.db.transaction("slots", "readwrite"),
      done = txDone(tx),
      slot = tx.objectStore("slots");
    let value = await request(slot.get("main"));
    if (value === undefined) {
      value = { revision: 0, game: createGame() };
      slot.put(value, "main");
    }
    await done;
    try {
      this.validate(value);
    } catch {
      throw new CorruptSaveError(value);
    }
    return value;
  }
  validate(value) {
    if (!value || !Number.isSafeInteger(value.revision) || value.revision < 0)
      throw new Error("Неверная ревизия.");
    validateGame(value.game);
    return value;
  }
  async load() {
    if (!this.persistent) return structuredClone(this.memory);
    const tx = this.db.transaction("slots", "readonly"),
      done = txDone(tx);
    const value = await request(tx.objectStore("slots").get("main"));
    await done;
    try {
      return this.validate(value);
    } catch {
      throw new CorruptSaveError(value);
    }
  }
  async commit(revision, transform) {
    if (!this.persistent) {
      if (this.memory.revision !== revision) throw new ConflictError();
      const next = {
        revision: revision + 1,
        game: validateGame(transform(structuredClone(this.memory.game))),
      };
      this.memory = structuredClone(next);
      return next;
    }
    const tx = this.db.transaction("slots", "readwrite"),
      done = txDone(tx),
      slot = tx.objectStore("slots");
    let next;
    try {
      const current = this.validate(await request(slot.get("main")));
      if (current.revision !== revision) throw new ConflictError();
      next = {
        revision: revision + 1,
        game: validateGame(transform(structuredClone(current.game))),
      };
      slot.put(next, "main");
    } catch (error) {
      // A storage failure can already have aborted the transaction. Preserve the original
      // failure and consume completion rejection; a second abort must not mask it.
      try {
        tx.abort();
      } catch {
        /* transaction already finished */
      }
      await done.catch(() => {});
      throw error;
    }
    await done;
    return next;
  }
  /** Called only by an explicit confirmation after the corrupt data has been offered for export. */
  async recoverNew() {
    const next = { revision: Date.now(), game: createGame() };
    if (!this.persistent) this.memory = structuredClone(next);
    else {
      const tx = this.db.transaction("slots", "readwrite"),
        done = txDone(tx);
      tx.objectStore("slots").put(next, "main");
      await done;
    }
    return next;
  }
}
