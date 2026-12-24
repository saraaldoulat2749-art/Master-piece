const assert = require("node:assert/strict");
const { sort } = require("../wwwroot/js/controllers/elederly/nurse-sort.js");

const nurses = [
  { name: "Sara", experience: "3" },
  { name: "Adam", experience: "١٢" },
  { name: "Maya", experience: null }
];
assert.deepEqual(sort(nurses, "name", "en").map(n => n.name), ["Adam", "Maya", "Sara"]);
assert.deepEqual(sort(nurses, "experience", "ar").map(n => n.name), ["Adam", "Sara", "Maya"]);
assert.deepEqual(sort(nurses, "match", "en").map(n => n.name), ["Sara", "Adam", "Maya"]);
assert.deepEqual(nurses.map(n => n.name), ["Sara", "Adam", "Maya"]);
console.log("PASS nurse sorting");
