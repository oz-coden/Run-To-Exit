import { saveScope } from "./save-scope";
import { decodeBook, newBook, type Book } from "./progress";

const storeName = "progress";
const recordKey = "chapter";
const volatile = "端末に保存できません。このタブを閉じると変更は失われます。";

function openDatabase() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(saveScope, 1);
    let blocked = false;
    request.onupgradeneeded = () => request.result.createObjectStore(storeName);
    request.onerror = () => reject(request.error);
    request.onblocked = () => {
      blocked = true;
      reject(Error("blocked"));
    };
    request.onsuccess = () => {
      const db = request.result;
      if (blocked) {
        db.close();
        return;
      }
      db.onversionchange = () => db.close();
      resolve(db);
    };
  });
}

// Compare and publish in one transaction. Stale tabs cannot resurrect a deleted
// slot or silently replace another tab's progress.
function transact(db: IDBDatabase, next?: Book) {
  return new Promise<unknown>((resolve, reject) => {
    const tx = db.transaction(storeName, next ? "readwrite" : "readonly");
    const store = tx.objectStore(storeName);
    const read = store.get(recordKey);
    let stale = false;
    tx.oncomplete = () => resolve(read.result);
    tx.onabort = () => reject(stale ? new Error("stale") : tx.error);
    read.onsuccess = () => {
      if (!next) return;
      if ((read.result?.sequence ?? 0) !== next.sequence - 1) {
        stale = true;
        tx.abort();
        return;
      }
      store.put(next, recordKey);
    };
  });
}

export class ProgressStore {
  private pending = Promise.resolve();
  private constructor(
    readonly book: Book,
    public warning: string,
    private db?: IDBDatabase,
  ) {}
  get slot() {
    return this.book.slots[this.book.active];
  }
  static async open() {
    let db: IDBDatabase | undefined;
    try {
      db = await openDatabase();
      const saved = await transact(db);
      return new ProgressStore(
        saved === undefined ? newBook() : decodeBook(saved),
        "",
        db,
      );
    } catch {
      db?.close();
      return new ProgressStore(
        newBook(),
        db
          ? "既存のセーブを読み込めません。上書きせず、このタブ内だけで遊べます。"
          : volatile,
      );
    }
  }
  // Each caller enqueues a detached snapshot before yielding control back to the UI.
  save() {
    if (!this.db) return this.pending;
    const next = decodeBook({ ...this.book, sequence: this.book.sequence + 1 });
    this.book.sequence = next.sequence;
    this.pending = this.pending.then(async () => {
      if (!this.db) return;
      try {
        await transact(this.db, next);
      } catch (err) {
        this.warning =
          err instanceof Error && err.message === "stale"
            ? "別のタブで進行が変わりました。このタブの変更は保存されません。再読込で最新のセーブに戻ります。"
            : volatile;
        this.db.close();
        this.db = undefined;
      }
    });
    return this.pending;
  }
  flush() {
    return this.pending;
  }
}
