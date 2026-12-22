/* BagFit — baggage fit judgment engine (no dependencies, browser + Node) */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.BagFitCore = api;
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  var CM_PER_IN = 2.54;        // exact
  var KG_PER_LB = 0.45359237;  // exact
  var EPS = 1e-9;

  function toCm(v, unit) { return unit === "in" ? v * CM_PER_IN : v; }
  function fromCm(cm, unit) { return unit === "in" ? cm / CM_PER_IN : cm; }
  function toKg(v, unit) { return unit === "lb" ? v * KG_PER_LB : v; }
  function fromKg(kg, unit) { return unit === "lb" ? kg / KG_PER_LB : kg; }
  function sortDims(cm) { return cm.slice().sort(function (a, b) { return a - b; }); }
  function sumCm(cm) { return cm.reduce(function (a, b) { return a + b; }, 0); }
  function round(v, d) { var f = Math.pow(10, d == null ? 1 : d); return Math.round(v * f) / f; }

  /* Compare three sides after sorting both (small→large). */
  function dimCompare(bagCm, limitCm) {
    var b = sortDims(bagCm.map(Number));
    var l = sortDims(limitCm.map(Number));
    var excess = [];
    for (var i = 0; i < 3; i++) {
      if (b[i] > l[i] + EPS) excess.push({ index: i, bagCm: round(b[i], 1), limitCm: round(l[i], 1), overCm: round(b[i] - l[i], 1) });
    }
    return { ok: excess.length === 0, excess: excess, bagSorted: b, limitSorted: l };
  }

  function weightCompare(kg, limitKg) {
    if (limitKg == null) return { ok: true, limitKg: null, overKg: 0 };
    if (kg == null) return { ok: true, limitKg: limitKg, overKg: 0, weightUnknown: true };
    var over = kg - limitKg;
    return { ok: over <= EPS, limitKg: limitKg, overKg: over > 0 ? round(over, 2) : 0 };
  }

  /* Does the bag fit one allowance item?
   * item: { maxCm:[a,b,c], maxKg:number|null }
   * combinedMaxKg: total weight limit for all cabin pieces (overrides item.maxKg when set)
   */
  function fitsItem(bag, item, combinedMaxKg) {
    if (!item || !item.maxCm || item.maxCm.length !== 3 || !(item.maxCm[0] > 0 && item.maxCm[1] > 0 && item.maxCm[2] > 0)) {
      return { ok: false, invalid: true, dimsOk: false, weightOk: false, excess: [], overKg: 0, limitKg: null };
    }
    var dims = dimCompare(bag.cm, item.maxCm);
    var limitKg = (combinedMaxKg != null) ? combinedMaxKg : (item.maxKg != null ? item.maxKg : null);
    var w = weightCompare(bag.kg == null ? null : bag.kg, limitKg);
    return {
      ok: dims.ok && w.ok, dimsOk: dims.ok, weightOk: w.ok,
      excess: dims.excess, overKg: w.overKg, limitKg: limitKg,
      bagSorted: dims.bagSorted, limitSorted: dims.limitSorted
    };
  }

  /* Judge a bag against one fare tier.
   * Returns { status: 'ok'|'conditional'|'fail', matchedItem, addOn, primary, check, addOnCheck }
   */
  function judge(bag, tier) {
    var items = tier.items || [];
    var combined = tier.combinedMaxKg != null ? tier.combinedMaxKg : null;
    var i, r;
    // 1) free included items (cabin bag first, then personal item, in listed order)
    for (i = 0; i < items.length; i++) {
      r = fitsItem(bag, items[i], combined);
      if (r.ok) return { status: "ok", matchedItem: items[i], check: r, tier: tier };
    }
    // 2) paid add-ons that increase the cabin allowance (e.g. Priority, large cabin bag)
    var addOns = tier.addOns || [];
    for (i = 0; i < addOns.length; i++) {
      var a = addOns[i];
      r = fitsItem(bag, { maxCm: a.maxCm, maxKg: a.maxKg }, null);
      if (r.ok) return { status: "conditional", addOn: a, addOnCheck: r, tier: tier };
    }
    // 3) fail — report against the largest free allowance item
    var primary = items.slice().sort(function (x, y) {
      var sx = x.maxCm && x.maxCm.length === 3 ? sumCm(x.maxCm) : -1;
      var sy = y.maxCm && y.maxCm.length === 3 ? sumCm(y.maxCm) : -1;
      return sy - sx;
    })[0] || null;
    return { status: "fail", primary: primary, check: primary ? fitsItem(bag, primary, combined) : null, tier: tier };
  }

  /* Could the same bag travel as a checked bag under this tier? */
  function checkedAlternative(bag, tier) {
    var list = (tier && tier.checkedBags) || [];
    var bagSum = sumCm(bag.cm);
    var best = null;
    for (var i = 0; i < list.length; i++) {
      var c = list[i];
      if (!c || !(c.maxKg > 0)) continue;
      if (c.maxSumCm != null && bagSum > c.maxSumCm + EPS) continue;
      if (bag.kg != null && bag.kg > c.maxKg + EPS) continue;
      // prefer included allowances, then the smallest sufficient weight
      var score = (c.included ? 0 : 10000) + c.maxKg;
      if (!best || score < best._score) { best = Object.assign({ _score: score }, c); }
    }
    if (best) delete best._score;
    return best;
  }

  /* Full verdict for a bag + airline + tier */
  function buildVerdict(bag, airline, tier) {
    var t = tier || (airline && airline.tiers && airline.tiers[0]);
    var j = judge(bag, t);
    var alt = checkedAlternative(bag, t);
    var reasons = [];
    if (j.status === "fail" && j.check) {
      j.check.excess.forEach(function (e) {
        reasons.push({ type: "dim", side: e.index === 2 ? "largest" : (e.index === 1 ? "middle" : "smallest"), bagCm: e.bagCm, limitCm: e.limitCm, overCm: e.overCm });
      });
      if (!j.check.weightOk) reasons.push({ type: "weight", bagKg: round(bag.kg, 2), limitKg: j.check.limitKg, overKg: j.check.overKg });
      if (bag.kg == null && j.check.limitKg != null && j.check.dimsOk) reasons.push({ type: "weightUnknown", limitKg: j.check.limitKg });
    }
    return { status: j.status, matchedItem: j.matchedItem || null, addOn: j.addOn || null, primary: j.primary || null, check: j.check || null, addOnCheck: j.addOnCheck || null, reasons: reasons, checkedAlternative: alt, tier: t };
  }

  /* Convenience: parse form values (strings) into a normalised bag in cm / kg */
  function makeBag(height, width, depth, weight, dimUnit, weightUnit) {
    var cm = [height, width, depth].map(function (v) { return toCm(parseFloat(v), dimUnit || "cm"); });
    var kg = (weight === "" || weight == null || isNaN(parseFloat(weight))) ? null : toKg(parseFloat(weight), weightUnit || "kg");
    if (cm.some(function (v) { return !isFinite(v) || v <= 0; })) return null;
    return { cm: cm, kg: kg };
  }

  /* Unit round-trip helper: bag given in inches → cm (exact) */
  function bagFromInches(h, w, d, lb, dimUnit, weightUnit) {
    var cm = [h, w, d].map(function (v) { return toCm(v, dimUnit || "in"); });
    return { cm: cm, kg: (lb == null || lb === "") ? null : toKg(lb, weightUnit || "lb") };
  }

  return {
    CM_PER_IN: CM_PER_IN, KG_PER_LB: KG_PER_LB,
    toCm: toCm, fromCm: fromCm, toKg: toKg, fromKg: fromKg,
    sortDims: sortDims, sumCm: sumCm, dimCompare: dimCompare, weightCompare: weightCompare,
    fitsItem: fitsItem, judge: judge, checkedAlternative: checkedAlternative, buildVerdict: buildVerdict,
    makeBag: makeBag
  };
});
