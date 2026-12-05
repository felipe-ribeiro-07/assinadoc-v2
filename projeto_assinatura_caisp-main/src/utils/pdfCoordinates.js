const { degrees } = require('pdf-lib');

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

/**
 * Returns the visible PDF page rectangle (intersection of MediaBox and CropBox).
 * Matches PDF.js viewport viewBox semantics.
 */
function getVisiblePageBox(page) {
  const mediaBox = page.getMediaBox();
  const cropBox = page.getCropBox();

  const x1 = Math.max(mediaBox.x, cropBox.x);
  const y1 = Math.max(mediaBox.y, cropBox.y);
  const x2 = Math.min(mediaBox.x + mediaBox.width, cropBox.x + cropBox.width);
  const y2 = Math.min(mediaBox.y + mediaBox.height, cropBox.y + cropBox.height);

  if (x2 > x1 && y2 > y1) {
    return { x: x1, y: y1, width: x2 - x1, height: y2 - y1 };
  }
  return mediaBox;
}

/**
 * Normalizes page rotation to 0, 90, 180, or 270 degrees clockwise.
 */
function getNormalizedRotation(page) {
  const raw = page.getRotation()?.angle || 0;
  return ((raw % 360) + 360) % 360;
}

/**
 * Returns the visual (rendered) page dimensions after accounting for CropBox and Rotation.
 */
function getVisualPageInfo(page) {
  const box = getVisiblePageBox(page);
  const rotation = getNormalizedRotation(page);
  const isQuarterTurn = rotation === 90 || rotation === 270;

  return {
    box,
    rotation,
    visualWidth: isQuarterTurn ? box.height : box.width,
    visualHeight: isQuarterTurn ? box.width : box.height,
  };
}

/**
 * Maps a point (visX, visY) in visual page coordinates (top-left origin, +X right, +Y down)
 * to PDF user-space coordinates (bottom-left origin, +X right, +Y up).
 */
function visualPointToPdfPoint(box, rotation, visX, visY) {
  switch (rotation) {
    case 90:
      return {
        x: box.x + visY,
        y: box.y + visX,
      };
    case 180:
      return {
        x: box.x + box.width - visX,
        y: box.y + visY,
      };
    case 270:
      return {
        x: box.x + box.width - visY,
        y: box.y + box.height - visX,
      };
    case 0:
    default:
      return {
        x: box.x + visX,
        y: box.y + box.height - visY,
      };
  }
}

/**
 * Converts a normalized visual box ({ nx, ny, nw, nh } in 0..1, top-left origin)
 * into visual points relative to the rendered page.
 */
function normalizedBoxToVisualRect(page, boxInput) {
  const { box, rotation, visualWidth, visualHeight } = getVisualPageInfo(page);

  let nx, ny, nw, nh;
  if (boxInput.nx != null && boxInput.ny != null) {
    nw = clamp(Number(boxInput.nw) || 0.28, 0.01, 1);
    nh = clamp(Number(boxInput.nh) || 0.06, 0.01, 1);
    nx = clamp(Number(boxInput.nx) || 0, 0, 1 - nw);
    ny = clamp(Number(boxInput.ny) || 0, 0, 1 - nh);
  } else {
    // Legacy pixel fallback
    const refW = Number(boxInput.canvasWidth) || visualWidth;
    const refH = Number(boxInput.canvasHeight) || visualHeight;
    nw = clamp((Number(boxInput.w) || 160) / refW, 0.01, 1);
    nh = clamp((Number(boxInput.h) || 56) / refH, 0.01, 1);
    nx = clamp((Number(boxInput.x) || 0) / refW, 0, 1 - nw);
    ny = clamp((Number(boxInput.y) || 0) / refH, 0, 1 - nh);
  }

  return {
    nx,
    ny,
    nw,
    nh,
    visX: nx * visualWidth,
    visY: ny * visualHeight,
    visW: nw * visualWidth,
    visH: nh * visualHeight,
    visualWidth,
    visualHeight,
    box,
    rotation,
  };
}

/**
 * Shared placement helper for boxes (signatures and rectangular elements) drawn via pdf-lib drawImage/drawRectangle.
 * Computes the PDF anchor (visual bottom-left) and rotation so the drawn element aligns exactly with the visual box.
 */
function normalizedBoxToPdfPlacement(page, boxInput) {
  const rect = normalizedBoxToVisualRect(page, boxInput);
  const anchor = visualPointToPdfPoint(
    rect.box,
    rect.rotation,
    rect.visX,
    rect.visY + rect.visH
  );

  return {
    ...rect,
    x: anchor.x,
    y: anchor.y,
    width: rect.visW,
    height: rect.visH,
    rotate: degrees(rect.rotation),
  };
}

/**
 * Shared placement helper for a point inside a normalized visual box (e.g., text baseline start).
 */
function normalizedBoxOffsetToPdfPoint(page, boxInput, offsetXPt, offsetYPt) {
  const rect = normalizedBoxToVisualRect(page, boxInput);
  const point = visualPointToPdfPoint(
    rect.box,
    rect.rotation,
    rect.visX + offsetXPt,
    rect.visY + offsetYPt
  );

  return {
    ...rect,
    x: point.x,
    y: point.y,
    rotate: degrees(rect.rotation),
  };
}

module.exports = {
  clamp,
  getVisiblePageBox,
  getNormalizedRotation,
  getVisualPageInfo,
  visualPointToPdfPoint,
  normalizedBoxToVisualRect,
  normalizedBoxToPdfPlacement,
  normalizedBoxOffsetToPdfPoint,
};
