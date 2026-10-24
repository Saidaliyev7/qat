import { onCleanup } from "/Users/saidaliyev/Desktop/qat/packages/qat/src/index.ts";
let n = 0;
const uid = (prefix) => `${prefix}-${++n}`;
function float(el, anchor, o = {}) {
  const gap = o.gap ?? 8;
  const s = el.style;
  el.setAttribute("popover", "manual");
  el.showPopover?.();
  const place = () => {
    const a = o.at ? new DOMRect(o.at.x, o.at.y) : anchor.getBoundingClientRect();
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const below = a.bottom + gap;
    const above = a.top - gap - h;
    const [top, left] = o.side === "right" ? [a.top - 6, a.right + gap + w <= innerWidth ? a.right + gap : a.left - gap - w] : o.side === "above" ? [above >= 0 ? above : below, a.left + (a.width - w) / 2] : [below + h <= innerHeight || above < 0 ? below : above, a.left];
    if (!o.at && o.side !== "above") s.minWidth = `${a.width}px`;
    s.position = "fixed";
    s.margin = "0";
    s.top = `${Math.max(8, Math.min(top, innerHeight - h - 8))}px`;
    s.left = `${Math.max(8, Math.min(left, innerWidth - w - 8))}px`;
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
function trapTab(e, root) {
  if (e.key !== "Tab") return;
  const all = [...root.querySelectorAll("a[href], button, input, select, textarea, [tabindex]")].filter((el) => !el.matches(':disabled, [tabindex="-1"]') && el.getClientRects().length);
  const edge = e.shiftKey ? all[0] : all[all.length - 1];
  if (!edge || document.activeElement === edge) e.preventDefault(), all[e.shiftKey ? all.length - 1 : 0]?.focus();
}
function keepFocus() {
  const was = document.activeElement;
  return () => was?.isConnected && was.focus();
}
export {
  float,
  keepFocus,
  step,
  trapTab,
  typeahead,
  uid
};
