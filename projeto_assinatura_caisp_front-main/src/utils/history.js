/**
 * Editor History (Undo / Redo stack)
 */

function cloneSnapshot(snapshot) {
  return JSON.parse(JSON.stringify(snapshot));
}

export class EditorHistory {
  constructor(maxEntries = 40) {
    this._max = maxEntries;
    this._past = [];
    this._future = [];
  }

  push(snapshot) {
    this._past.push(cloneSnapshot(snapshot));
    if (this._past.length > this._max) {
      this._past.shift();
    }
    this._future = [];
  }

  undo(currentSnapshot) {
    if (this._past.length === 0) return null;
    this._future.push(cloneSnapshot(currentSnapshot));
    return this._past.pop();
  }

  redo(currentSnapshot) {
    if (this._future.length === 0) return null;
    this._past.push(cloneSnapshot(currentSnapshot));
    return this._future.pop();
  }

  canUndo() {
    return this._past.length > 0;
  }

  canRedo() {
    return this._future.length > 0;
  }

  clear() {
    this._past = [];
    this._future = [];
  }
}
