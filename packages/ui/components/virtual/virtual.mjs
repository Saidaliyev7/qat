import { computed, list, onCleanup, signal, style, untrack } from "qat";
function virtual(items, o) {
  const all = computed(() => (typeof items === "function" ? items() : items) ?? []);
  const x = o.axis === "x";
  const over = o.overscan ?? 4;
  const est = o.size;
  const K = x ? "scrollLeft" : "scrollTop";
  const W = x ? "clientWidth" : "clientHeight";
  const top = signal(0);
  const view = signal(o.view ?? 0);
  const ver = signal(0);
  let tree = new Float64Array(1);
  let seen = new Float64Array(0);
  let el = null;
  const n = () => all().length;
  const sized = computed(() => (o.measure && (tree = new Float64Array(n() + 1), seen = new Float64Array(n())), n()));
  const diff = (i) => {
    let s = 0;
    for (; i > 0; i -= i & -i) s += tree[i];
    return s;
  };
  const offset = (i) => o.measure ? (sized(), ver(), i * est + diff(i)) : i * est;
  const at = (px) => {
    if (!o.measure) return Math.floor(px / est);
    let lo = 0;
    let hi = n();
    while (lo < hi) {
      const m = lo + hi + 1 >> 1;
      offset(m) <= px ? lo = m : hi = m - 1;
    }
    return lo;
  };
  const first = computed(() => Math.max(0, at(top()) - over));
  const last = computed(() => Math.min(n(), view() ? at(top() + view() - 1) + 1 + over : first() + (o.initial ?? 20)));
  const slots = [];
  const sync = computed(() => {
    const f = first();
    const l = last();
    const a = all();
    while (slots.length < l - f) slots.push({ index: signal(-1), item: signal(void 0) });
    const p = slots.length;
    for (let s = 0; s < p; s++) {
      let i = f + ((s - f) % p + p) % p;
      if (i >= l) i = -1;
      i < 0 || slots[s].item.set(a[i]);
      slots[s].index.set(i);
    }
    return slots.length;
  });
  let drawn = [];
  const pool = computed(() => (sync() !== drawn.length && (drawn = slots.slice()), drawn));
  const ro = o.measure && typeof ResizeObserver == "function" ? new ResizeObserver((entries) => {
    for (const e of entries) {
      const slot = slots.find((s) => s.node === e.target);
      const i = slot ? untrack(slot.index) : -1;
      if (i < 0) continue;
      const box = e.borderBoxSize[0];
      const d = box[x ? "inlineSize" : "blockSize"] - est - seen[i];
      if (!d) continue;
      seen[i] += d;
      for (let j = i + 1; j < tree.length; j += j & -j) tree[j] += d;
      if (el && untrack(() => offset(i)) < untrack(top)) top.set(el[K] += d);
      ver.set(untrack(ver) + 1);
    }
  }) : null;
  onCleanup(() => ro?.disconnect());
  const place = (s, node) => {
    s.node = node;
    style(node, "position", "absolute");
    style(node, "inset", x ? "0 auto 0 0" : "0 0 auto");
    ro?.observe(node);
    style(node, "display", () => s.index() < 0 && "none");
    style(node, "transform", () => `translate${x ? "X" : "Y"}(${s.index() < 0 ? 0 : offset(s.index())}px)`);
    return node;
  };
  const v = {
    get total() {
      return offset(n());
    },
    get first() {
      return first();
    },
    get last() {
      return last();
    },
    offset,
    attach(e) {
      el = e;
      e.style.overflowAnchor = "none";
      const scroll = () => top.set(e[K]);
      e.addEventListener("scroll", scroll, { passive: true });
      const fit = new ResizeObserver(() => {
        view.set(e[W] || untrack(view));
        if (e[K] !== untrack(top)) e[K] = untrack(top);
      });
      fit.observe(e);
      const detach = () => (e.removeEventListener("scroll", scroll), fit.disconnect());
      onCleanup(detach);
      return detach;
    },
    scrollTo(i) {
      const a = offset(i);
      const t = untrack(top);
      const b = offset(i + 1) - untrack(view);
      top.set(a < t ? a : b > t ? b : t);
      el && (el[K] = untrack(top));
    },
    list: (map) => list(
      pool,
      (a) => place(a(), map(a().item, a().index)),
      (s) => s
    )
  };
  return v;
}
export {
  virtual
};
