/**
 * Shared positioning utilities for signatures and fillable text fields.
 * All coordinates are normalized (0..1) relative to the rendered PDF page stage
 * with origin at the top-left corner.
 */

export function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

export function clampNormalizedBox(box, minW = 0.05, minH = 0.03) {
  const nw = clamp(Number(box.nw) || minW, minW, 1);
  const nh = clamp(Number(box.nh) || minH, minH, 1);
  const nx = clamp(Number(box.nx) || 0, 0, 1 - nw);
  const ny = clamp(Number(box.ny) || 0, 0, 1 - nh);
  return { nx, ny, nw, nh };
}

/**
 * Converts pointer client coordinates (viewport-relative, automatically handling
 * window scroll, container scroll, CSS scaling, and browser zoom) to normalized 0..1 coordinates.
 */
export function clientPointToNormalized(clientX, clientY, stageEl) {
  const rect = stageEl.getBoundingClientRect();
  if (!rect.width || !rect.height) return { rx: 0.5, ry: 0.5, rect };
  const rx = clamp((clientX - rect.left) / rect.width, 0, 1);
  const ry = clamp((clientY - rect.top) / rect.height, 0, 1);
  return { rx, ry, rect };
}

/**
 * Places a box of normalized size (nw, nh) centered on normalized point (rx, ry),
 * returning its clamped top-left corner and size.
 */
export function centerBoxAtNormalizedPoint(rx, ry, nw, nh, minW = 0.05, minH = 0.03) {
  return clampNormalizedBox(
    {
      nx: rx - nw / 2,
      ny: ry - nh / 2,
      nw,
      nh,
    },
    minW,
    minH
  );
}

/**
 * Computes alignment guides and subtle snapping against page center and peer boxes.
 */
export function computeAlignmentSnap(candidate, peerBoxes = [], threshold = 0.008) {
  let { nx, ny, nw, nh } = candidate;
  let guideX = null;
  let guideY = null;

  const xTargets = [0.5];
  const yTargets = [0.5];

  for (const peer of peerBoxes) {
    if (!peer) continue;
    xTargets.push(peer.nx, peer.nx + peer.nw / 2, peer.nx + peer.nw);
    yTargets.push(peer.ny, peer.ny + peer.nh / 2, peer.ny + peer.nh);
  }

  let bestDx = threshold;
  for (const t of xTargets) {
    const anchors = [
      { edge: nx, nextNx: t },
      { edge: nx + nw / 2, nextNx: t - nw / 2 },
      { edge: nx + nw, nextNx: t - nw },
    ];
    for (const a of anchors) {
      const diff = Math.abs(a.edge - t);
      if (diff < bestDx) {
        bestDx = diff;
        nx = clamp(a.nextNx, 0, 1 - nw);
        guideX = t;
      }
    }
  }

  let bestDy = threshold;
  for (const t of yTargets) {
    const anchors = [
      { edge: ny, nextNy: t },
      { edge: ny + nh / 2, nextNy: t - nh / 2 },
      { edge: ny + nh, nextNy: t - nh },
    ];
    for (const a of anchors) {
      const diff = Math.abs(a.edge - t);
      if (diff < bestDy) {
        bestDy = diff;
        ny = clamp(a.nextNy, 0, 1 - nh);
        guideY = t;
      }
    }
  }

  return {
    box: { nx, ny, nw, nh },
    guideX,
    guideY,
  };
}

/**
 * Applies a normalized box (0..1) to a DOM overlay element using percentage coordinates.
 * Never uses CSS transform offsets so visual position matches PDF coordinates 1:1.
 */
export function applyBoxStyle(el, box) {
  if (!el || !box) return;
  el.style.left = `${box.nx * 100}%`;
  el.style.top = `${box.ny * 100}%`;
  el.style.width = `${box.nw * 100}%`;
  el.style.height = `${box.nh * 100}%`;
}

/**
 * Attaches unified Pointer Events drag-to-move and corner-handle resize behavior to an overlay box.
 * Supports mouse, finger touch, and stylus seamlessly without triggering page scroll during drag/resize.
 */
export function attachBoxInteractions({
  boxEl,
  stageEl,
  getBox,
  getPeerBoxes = null,
  onStart = null,
  onUpdate,
  onCommit,
  onSelect,
  onGuides = null,
  minW = 0.06,
  minH = 0.03,
  resizeHandleSelector = '.box-resize-handle',
  dragHandleSelector = null,
  ignoreSelector = 'textarea, input, button, select',
}) {
  let mode = null; // 'drag' | 'resize'
  let activePointerId = null;
  let startClientX = 0;
  let startClientY = 0;
  let startBox = null;
  let startRect = null;
  let snapshotCaptured = false;

  const onPointerMove = (e) => {
    if (!mode || activePointerId !== e.pointerId || !startBox || !startRect) return;
    if (e.cancelable) e.preventDefault();

    const dxNorm = (e.clientX - startClientX) / startRect.width;
    const dyNorm = (e.clientY - startClientY) / startRect.height;

    if (!snapshotCaptured && (Math.abs(dxNorm) > 0.001 || Math.abs(dyNorm) > 0.001)) {
      snapshotCaptured = true;
      if (onStart) onStart();
    }

    let next;
    if (mode === 'drag') {
      const candidate = clampNormalizedBox(
        {
          nx: startBox.nx + dxNorm,
          ny: startBox.ny + dyNorm,
          nw: startBox.nw,
          nh: startBox.nh,
        },
        minW,
        minH
      );
      const peers = getPeerBoxes ? getPeerBoxes() : [];
      const snapped = computeAlignmentSnap(candidate, peers);
      next = snapped.box;
      if (onGuides) onGuides(snapped.guideX, snapped.guideY);
    } else {
      const maxW = 1 - startBox.nx;
      const maxH = 1 - startBox.ny;
      next = {
        nx: startBox.nx,
        ny: startBox.ny,
        nw: clamp(startBox.nw + dxNorm, minW, maxW),
        nh: clamp(startBox.nh + dyNorm, minH, maxH),
      };
      if (onGuides) onGuides(null, null);
    }

    onUpdate(next);
  };

  const onPointerUp = (e) => {
    if (!mode || (e.pointerId != null && activePointerId !== e.pointerId)) return;
    const moved = snapshotCaptured;
    mode = null;
    activePointerId = null;
    startBox = null;
    startRect = null;
    snapshotCaptured = false;

    window.removeEventListener('pointermove', onPointerMove);
    window.removeEventListener('pointerup', onPointerUp);
    window.removeEventListener('pointercancel', onPointerUp);
    if (onGuides) onGuides(null, null);
    if (moved && onCommit) onCommit(getBox());
  };

  const startInteraction = (e, interactionMode) => {
    if (e.button !== undefined && e.button !== 0 && e.pointerType === 'mouse') return;
    e.stopPropagation();
    if (e.cancelable) e.preventDefault();
    if (onSelect) onSelect();

    const rect = stageEl.getBoundingClientRect();
    if (!rect.width || !rect.height) return;

    mode = interactionMode;
    activePointerId = e.pointerId;
    startClientX = e.clientX;
    startClientY = e.clientY;
    startBox = { ...getBox() };
    startRect = rect;
    snapshotCaptured = false;

    window.addEventListener('pointermove', onPointerMove, { passive: false });
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
  };

  boxEl.addEventListener('pointerdown', (e) => {
    const resizeHandle = e.target.closest(resizeHandleSelector);
    if (resizeHandle && boxEl.contains(resizeHandle)) {
      startInteraction(e, 'resize');
      return;
    }

    if (dragHandleSelector) {
      const dragHandle = e.target.closest(dragHandleSelector);
      if (dragHandle && boxEl.contains(dragHandle) && !e.target.closest('button, input, select')) {
        startInteraction(e, 'drag');
        return;
      }
    }

    if (e.target.closest(ignoreSelector)) {
      e.stopPropagation();
      if (onSelect) onSelect();
      return;
    }

    startInteraction(e, 'drag');
  });

  boxEl.addEventListener('click', (e) => e.stopPropagation());
}
