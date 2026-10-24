import { onCleanup } from "/Users/saidaliyev/Desktop/qat/packages/qat/src/index.ts";
let n = 0;
const uid = (prefix) => `${prefix}-${++n}`;
function float(el, anchor, o = {}) {
  const gap = o.gap ?? 8;
  el.setAttribute("popover", "manual");
  el.showPopover?.();
  const place = () => {
    const a = o.at ? { left: o.at.x, right: o.at.x, top: o.at.y, bottom: o.at.y, width: 0 } : anchor.getBoundingClientRect();
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    let top;
    let left;
    if (o.side === "right") {
      left = a.right + w + gap <= innerWidth ? a.right + gap : a.left - gap - w;
      top = Math.min(a.top - 6, innerHeight - h - 8);
    } else if (o.side === "above") {
      top = a.top - gap - h >= 0 ? a.top - gap - h : a.bottom + gap;
      left = a.left + a.width / 2 - w / 2;
    } else {
      top = a.bottom + gap + h <= innerHeight || a.top - gap - h < 0 ? a.bottom + gap : a.top - gap - h;
      left = a.left;
      el.style.minWidth = o.at ? "" : `${a.width}px`;
    }
    el.style.position = "fixed";
    el.style.margin = "0";
    el.style.top = `${Math.max(8, top)}px`;
    el.style.left = `${Math.max(8, Math.min(left, innerWidth - w - 8))}px`;
  };
  place();
  addEventListener("scroll", place, true);
  addEventListener("resize", place);
  const hide = () => {
    removeEventListener("scroll", place, true);
    removeEventListener("resize", place);
    el.isConnected && el.hidePopover?.();
  };
  onCleanup(hide);
  return hide;
}
function step(key, i, count, skip, axis = "y") {
  const back = axis === "y" ? "ArrowUp" : "ArrowLeft";
  const fwd = axis === "y" ? "ArrowDown" : "ArrowRight";
  const by = key === fwd ? 1 : key === back ? -1 : key === "Home" ? "first" : key === "End" ? "last" : null;
  if (by === null || !count) return null;
  let at = by === "first" ? -1 : by === "last" ? count : i;
  const d = by === "first" ? 1 : by === "last" ? -1 : by;
  for (let k = 0; k < count; k++) {
    at = (at + d + count) % count;
    if (!skip(at)) return at;
  }
  return i;
}
function typeahead() {
  let typed = "";
  let at = 0;
  return (key, labels, from) => {
    if (key.length !== 1 || key === " ") return null;
    const now = Date.now();
    typed = (now - at > 500 ? "" : typed) + key.toLowerCase();
    at = now;
    for (let k = typed.length > 1 ? 0 : 1; k <= labels.length; k++) {
      const i = (from + k) % labels.length;
      if (labels[i]?.toLowerCase().startsWith(typed)) return i;
    }
    return null;
  };
}
function keepFocus() {
  const was = document.activeElement;
  return () => was?.isConnected && was.focus();
}
export {
  float,
  keepFocus,
  step,
  typeahead,
  uid
};
