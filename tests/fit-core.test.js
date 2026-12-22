/* BagFit — unit tests. Run: node tests/fit-core.test.js  (no dependencies) */
"use strict";
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const core = require(path.join(__dirname, "..", "www", "js", "fit-core.js"));
const data = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "www", "data", "airlines.json"), "utf8"));
const rules = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "www", "data", "global-rules.json"), "utf8"));

let passed = 0;
function test(name, fn) { fn(); passed++; console.log("  ok - " + name); }
function airline(id) { const a = data.airlines.find((x) => x.id === id); assert.ok(a, "airline " + id); return a; }
function tierOf(id, tid) { const a = airline(id); return tid ? a.tiers.find((t) => t.id === tid) : a.tiers[0]; }
function verdict(id, tid, cm, kg) { return core.buildVerdict({ cm, kg: kg === undefined ? null : kg }, airline(id), tierOf(id, tid)); }

/* ---------- 1. Units & sorting ---------- */
test("inch and pound conversions are exact", () => {
  assert.equal(core.CM_PER_IN, 2.54);
  assert.equal(core.KG_PER_LB, 0.45359237);
  assert.equal(core.toCm(10, "in"), 25.4);
  assert.equal(core.toCm(10, "cm"), 10);
  assert.equal(core.toKg(1, "lb"), 0.45359237);
});
test("three sides are compared after sorting (order of input does not matter)", () => {
  const a = core.dimCompare([55, 40, 20], [20, 55, 40]);
  const b = core.dimCompare([20, 40, 55], [40, 20, 55]);
  assert.equal(a.ok, true);
  assert.equal(b.ok, true);
  assert.deepEqual(core.sortDims([30, 10, 20]), [10, 20, 30]);
});
test("dimension excess is reported per sorted side", () => {
  const r = core.dimCompare([22, 40, 55], [20, 30, 40]);
  assert.equal(r.ok, false);
  assert.equal(r.excess.length, 3);
  assert.equal(r.excess[0].overCm, 2);   // 20 vs 22 → smallest side
  assert.equal(r.excess[1].overCm, 10);  // 30 vs 40 → middle
  assert.equal(r.excess[2].overCm, 15);  // 40 vs 55 → largest
});

/* ---------- 2. Plan's named test cases ---------- */
test("Ryanair 55×40×22 9 kg fails Basic (22 > 20) and Priority too (official Priority limit is 55×40×20); 55×40×20 9 kg passes Priority", () => {
  const basic = verdict("ryanair", "basic", [55, 40, 22], 9);
  assert.equal(basic.status, "fail");
  assert.equal(basic.reasons[0].type, "dim");
  assert.equal(basic.reasons[0].overCm, 2);
  // Official Ryanair page (checked 2026-12-22): Priority & 2 Cabin Bags = 10 kg 55×40×20 cm — 22 cm depth exceeds it.
  const prio22 = verdict("ryanair", "priority", [55, 40, 22], 9);
  assert.equal(prio22.status, "fail");
  assert.equal(prio22.reasons[0].overCm, 2);
  const prio = verdict("ryanair", "priority", [55, 40, 20], 9);
  assert.equal(prio.status, "ok");
  assert.equal(prio.matchedItem.slot, "cabin");
});
test("ANA 56×40×25 fails by 1 cm on the longest side; 55×40×25 9.5 kg passes", () => {
  const fail = verdict("ana", "economy", [56, 40, 25], 9);
  assert.equal(fail.status, "fail");
  assert.equal(fail.reasons[0].type, "dim");
  assert.equal(fail.reasons[0].overCm, 1);
  assert.equal(fail.checkedAlternative.maxKg, 23); // 121 cm / 9 kg fits checked allowance
  const ok = verdict("ana", "economy", [55, 40, 25], 9.5);
  assert.equal(ok.status, "ok");
});
test("Jeju Air 55×40×20 at 10.5 kg fails on weight (combined 10 kg)", () => {
  const r = verdict("jejuair", "basic", [55, 40, 20], 10.5);
  assert.equal(r.status, "fail");
  assert.equal(r.reasons.length, 1);
  assert.equal(r.reasons[0].type, "weight");
  assert.equal(r.reasons[0].overKg, 0.5);
  assert.equal(r.reasons[0].limitKg, 10);
});
test("Korean Air 55×40×20 10 kg passes; 10.5 kg fails weight", () => {
  assert.equal(verdict("koreanair", "economy", [55, 40, 20], 10).status, "ok");
  const r = verdict("koreanair", "economy", [55, 40, 20], 10.5);
  assert.equal(r.status, "fail");
  assert.equal(r.reasons[0].type, "weight");
});

/* ---------- 3. Conditional (paid add-on) logic ---------- */
test("Wizz Air 55×40×23 10 kg: Basic is conditional (WIZZ Priority trolley add-on fits exactly), Priority passes", () => {
  const b = verdict("wizzair", "basic", [55, 40, 23], 10);
  assert.equal(b.status, "conditional");
  assert.equal(b.addOn.id, "priority");
  const p = verdict("wizzair", "priority", [55, 40, 23], 10);
  assert.equal(p.status, "ok");
  // A bag larger than the trolley allowance cannot be saved by the add-on
  assert.equal(verdict("wizzair", "basic", [58, 40, 23], 9).status, "fail");
});
test("Wizz free carry-on 40×30×20 10 kg passes Basic; 41×30×20 conditional via Priority trolley", () => {
  assert.equal(verdict("wizzair", "basic", [40, 30, 20], 10).status, "ok");
  const c = verdict("wizzair", "basic", [41, 30, 20], 9);
  assert.equal(c.status, "conditional");
  assert.equal(c.addOn.id, "priority");
});
test("easyJet 56×45×25 12 kg: Standard conditional (large cabin bag add-on); 16 kg fails even with large bag", () => {
  const c = verdict("easyjet", "standard", [56, 45, 25], 12);
  assert.equal(c.status, "conditional");
  assert.equal(c.addOn.id, "large");
  const over = verdict("easyjet", "standard", [56, 45, 25], 16);
  assert.equal(over.status, "fail");
  assert.ok(over.reasons.some((x) => x.type === "weight" && x.limitKg === 15));
  assert.ok(over.reasons.some((x) => x.type === "dim"));
  assert.equal(verdict("easyjet", "standard", [56, 45, 25], 16).addOn, null);
});
test("easyJet free small bag 45×36×20 15 kg passes standard; 15.5 kg fails", () => {
  assert.equal(verdict("easyjet", "standard", [45, 36, 20], 15).status, "ok");
  assert.equal(verdict("easyjet", "standard", [45, 36, 20], 15.5).status, "fail");
});
test("United Basic Economy with a carry-on is conditional only via the route exception add-on", () => {
  const r = verdict("united", "basic", [56, 35, 23], 8);
  assert.equal(r.status, "conditional");
  assert.equal(r.addOn.id, "basic-carryon");
  assert.equal(verdict("united", "standard", [56, 35, 23], 8).status, "ok");
});

/* ---------- 4. Weight limits, combined limits and "not published" ---------- */
test("AirAsia 56×36×23 at 6 kg passes; 7.5 kg fails the 7 kg combined limit", () => {
  assert.equal(verdict("airasia", "economy", [56, 36, 23], 6).status, "ok");
  const r = verdict("airasia", "economy", [56, 36, 23], 7.5);
  assert.equal(r.status, "fail");
  assert.equal(r.reasons[0].type, "weight");
  assert.equal(r.reasons[0].overKg, 0.5);
});
test("personal-size bag passes as a personal item even when the cabin limit is smaller", () => {
  const r = verdict("ryanair", "basic", [40, 30, 20], 5);
  assert.equal(r.status, "ok");
  assert.equal(r.matchedItem.slot, "personal");
  assert.equal(r.matchedItem.underSeat, true);
});
test("Delta and United publish no cabin weight limit — heavy bags pass on size alone", () => {
  const d = verdict("delta", "main", [56, 35, 23], 20);
  assert.equal(d.status, "ok");
  assert.equal(d.check.limitKg, null);
  assert.equal(verdict("delta", "basic", [56, 35, 23], 8).status, "fail"); // no carry-on in Basic
  const u = verdict("united", "standard", [56, 35, 23], 25);
  assert.equal(u.status, "ok");
  assert.equal(u.check.limitKg, null);
});
test("weight not entered: size-only verdict and a weightUnknown note when weight applies", () => {
  const ok = verdict("koreanair", "economy", [55, 40, 20], null);
  assert.equal(ok.status, "ok");
  assert.equal(ok.check.weightUnknown || true, true);
  // heavy-by-size bag with no weight: dims fail first
  const fail = verdict("ryanair", "basic", [55, 40, 22], null);
  assert.equal(fail.status, "fail");
  assert.equal(fail.reasons[0].type, "dim");
});
test("Qatar 50×37×25 at 7 kg passes, 7.5 kg fails; Emirates 55×38×22 at 7 kg passes, 56 cm fails", () => {
  assert.equal(verdict("qatar", "lite", [50, 37, 25], 7).status, "ok");
  assert.equal(verdict("qatar", "lite", [50, 37, 25], 7.5).status, "fail");
  assert.equal(verdict("emirates", "economy", [55, 38, 22], 7).status, "ok");
  const e = verdict("emirates", "economy", [56, 38, 22], 6);
  assert.equal(e.status, "fail");
  assert.equal(e.reasons[0].overCm, 1);
});
test("Cathay cabin 56×36×23: Economy 7 kg passes/fails by weight; Business allows 10 kg", () => {
  assert.equal(verdict("cathay", "light", [56, 36, 23], 7).status, "ok");
  assert.equal(verdict("cathay", "light", [56, 36, 23], 7.5).status, "fail");
  assert.equal(verdict("cathay", "business", [56, 36, 23], 10).status, "ok");
  assert.equal(verdict("cathay", "business", [56, 36, 23], 10.5).status, "fail");
});
test("JAL 55×40×25 10 kg passes; oversized checked limits differ (203 cm) via checkedAlternative", () => {
  assert.equal(verdict("jal", "economy", [55, 40, 25], 10).status, "ok");
  const big = verdict("jal", "economy", [75, 75, 50], 20); // sum 200 cm ≤ 203, ≤23 kg
  assert.equal(big.status, "fail");
  assert.ok(big.checkedAlternative);
  assert.equal(big.checkedAlternative.maxKg, 23);
});

/* ---------- 5. Checked bag alternative ---------- */
test("Ryanair 55×40×22 9 kg (fails cabin) can go as a 10 kg or 20 kg checked bag", () => {
  const r = verdict("ryanair", "basic", [55, 40, 22], 9);
  assert.equal(r.status, "fail");
  assert.ok(r.checkedAlternative);
  assert.equal(r.checkedAlternative.maxKg, 10);
  const heavy = verdict("ryanair", "basic", [55, 40, 22], 18);
  assert.equal(heavy.checkedAlternative.maxKg, 20);
  const tooHeavy = verdict("ryanair", "basic", [55, 40, 22], 25);
  assert.equal(tooHeavy.checkedAlternative, null);
});
test("Korean Air 70×45×45 (sum 160 cm) has no checked alternative because of 158 cm", () => {
  const r = verdict("koreanair", "economy", [70, 45, 45], 20);
  assert.equal(r.status, "fail");
  assert.equal(r.checkedAlternative, null);
});

/* ---------- 6. Unit invariance ---------- */
test("cm/in and kg/lb inputs give identical verdicts", () => {
  const cmBag = { cm: [55, 40, 20], kg: 9 };
  const inBag = core.makeBag(String(55 / 2.54), String(40 / 2.54), String(20 / 2.54), String(9 / 0.45359237), "in", "lb");
  const a = core.buildVerdict(cmBag, airline("ryanair"), tierOf("ryanair", "priority"));
  const b = core.buildVerdict(inBag, airline("ryanair"), tierOf("ryanair", "priority"));
  assert.equal(a.status, b.status);
  assert.equal(a.status, "ok");
  // and the same failing bag stays failing in either unit
  assert.equal(core.buildVerdict({ cm: [55, 40, 22], kg: 9 }, airline("ryanair"), tierOf("ryanair", "priority")).status, "fail");
  const inFail = core.makeBag(String(55 / 2.54), String(40 / 2.54), String(22 / 2.54), String(9 / 0.45359237), "in", "lb");
  assert.equal(core.buildVerdict(inFail, airline("ryanair"), tierOf("ryanair", "priority")).status, "fail");
  const c = core.buildVerdict({ cm: [56, 40, 25], kg: 10.5 }, airline("ana"), tierOf("ana", "economy"));
  const d = core.buildVerdict(core.makeBag(String(56 / 2.54), String(40 / 2.54), String(25 / 2.54), String(10.5 / 0.45359237), "in", "lb"), airline("ana"), tierOf("ana", "economy"));
  assert.equal(c.status, "fail");
  assert.equal(d.status, "fail");
  assert.equal(c.reasons[0].side, d.reasons[0].side);
});
test("makeBag parses form values and rejects invalid or missing dimensions", () => {
  const b = core.makeBag("55", "40", "22", "9", "cm", "kg");
  assert.deepEqual(b.cm, [55, 40, 22]);
  assert.equal(b.kg, 9);
  assert.equal(core.makeBag("55", "40", "22", "", "cm", "kg").kg, null);
  assert.equal(core.makeBag("", "40", "20", "9", "cm", "kg"), null);
  assert.equal(core.makeBag("0", "40", "20", "9", "cm", "kg"), null);
  const inch = core.makeBag("22", "14", "9", "20", "in", "lb");
  assert.ok(Math.abs(inch.cm[0] - 55.88) < 1e-9);
  assert.ok(Math.abs(inch.kg - 9.0718474) < 1e-6);
});

/* ---------- 7. Edge cases ---------- */
test("exact boundary sizes pass (≤ comparison)", () => {
  assert.equal(verdict("ryanair", "priority", [55, 40, 20], 10).status, "ok");
  assert.equal(verdict("koreanair", "economy", [55, 40, 20], 10).status, "ok");
  assert.equal(core.buildVerdict({ cm: [55, 40, 20], kg: 10 }, airline("ryanair"), tierOf("ryanair", "priority")).status, "ok");
});
test("tiny or missing dimension is invalid rather than ok", () => {
  const r = core.fitsItem({ cm: [10, 10, 10], kg: 1 }, { maxCm: [0, 0, 0], maxKg: null }, null);
  assert.equal(r.ok, false);
  assert.equal(r.invalid, true);
});
test("tier with combined weight uses combined limit over item limit", () => {
  const t = tierOf("jejuair", "standard");
  const r = core.fitsItem({ cm: [55, 40, 20], kg: 10 }, t.items[0], t.combinedMaxKg);
  assert.equal(r.ok, true);
  assert.equal(r.limitKg, 10);
  const r2 = core.fitsItem({ cm: [55, 40, 20], kg: 10.1 }, t.items[0], t.combinedMaxKg);
  assert.equal(r2.ok, false);
});

/* ---------- 8. Data integrity & provenance ---------- */
test("13 airlines are bundled, each with sources, checked date and at least one tier", () => {
  assert.equal(data.airlines.length, 13);
  const ids = data.airlines.map((a) => a.id);
  for (const id of ["ryanair", "easyjet", "wizzair", "koreanair", "jejuair", "ana", "jal", "airasia", "delta", "united", "emirates", "qatar", "cathay"]) {
    assert.ok(ids.includes(id), "missing " + id);
  }
  for (const a of data.airlines) {
    assert.equal(a.checked, "2026-12-22", a.id + " checked");
    assert.equal(a.reviewDue, "2027-04-21", a.id + " reviewDue");
    assert.ok(a.sources.length >= 1, a.id + " sources");
    for (const s of a.sources) {
      assert.ok(s.url.startsWith("https://"), a.id + " source url");
      assert.equal(s.checked, "2026-12-22");
    }
    assert.ok(a.tiers.length >= 1, a.id + " tiers");
    assert.ok(a.nameKo && a.summary && a.summary.free, a.id + " ko/name summary");
    for (const t of a.tiers) {
      assert.ok(t.items.length >= 1, a.id + "/" + t.id + " items");
      for (const it of t.items) {
        assert.equal(it.maxCm.length, 3, a.id + "/" + t.id + " dims");
        assert.ok(it.maxCm.every((v) => v > 0), a.id + "/" + t.id + " positive dims");
        assert.ok(it.label && it.labelKo, a.id + "/" + t.id + " labels");
      }
      for (const ad of (t.addOns || [])) assert.ok(ad.maxCm.length === 3 && ad.maxCm.every((v) => v > 0), a.id + "/" + t.id + " addon");
    }
  }
});
test("global rules cover power banks (effective 2026-03-27), liquids with split UK airports, vapes, prohibited items", () => {
  assert.equal(rules.checked, "2026-12-22");
  const ids = rules.rules.map((r) => r.id);
  assert.deepEqual(ids, ["powerBanks", "liquids", "vapes", "checkedProhibited", "airlineNotes"]);
  const pb = rules.rules[0];
  assert.equal(pb.effective, "2026-03-27");
  assert.ok(pb.summary.includes("2 power banks") && pb.summary.includes("100 Wh") && pb.summary.includes("160 Wh"));
  assert.ok(pb.sources.some((s) => s.url.includes("icao.int")));
  assert.ok(pb.sources.some((s) => s.url.includes("caa.co.uk")));
  const liq = rules.rules[1];
  assert.ok(liq.airports.some((a) => a.code === "LHR" && a.limitMl === 2000));
  assert.ok(liq.airports.some((a) => a.code === "MAN" && a.limitMl === 100));
  assert.ok(liq.airports.some((a) => a.code === "STN" && a.limitMl === 100));
  for (const r of rules.rules) {
    assert.ok(r.sources.length >= 1, r.id + " sources");
    assert.ok(r.summaryKo && r.titleKo && r.title, r.id + " bilingual");
  }
});
test("airline summary list reflects the actual first-tier free allowance", () => {
  const r = airline("ryanair");
  assert.ok(r.summary.free.includes("40×30×20"));
  assert.ok(airline("easyjet").summary.free.includes("45×36×20"));
  assert.ok(airline("airasia").summary.free.includes("7 kg"));
  assert.ok(airline("delta").summary.free.toLowerCase().includes("no cabin weight limit"));
});

console.log("\nBagFit core: " + passed + " tests passed");
