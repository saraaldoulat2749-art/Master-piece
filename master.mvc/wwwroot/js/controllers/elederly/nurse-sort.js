// Sort the eligible nurses returned by the server without changing their order.
(function (root) {
  function sort(nurses, mode, language) {
    const compare = new Intl.Collator(language === "ar" ? "ar" : "en", {
      sensitivity: "base", numeric: true
    }).compare;
    const name = nurse => String(nurse.name || "").trim();
    const years = nurse => {
      const value = String(nurse.experience ?? "")
        .replace(/[٠-٩]/g, digit => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit)))
        .replace(/[۰-۹]/g, digit => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit)));
      const match = value.match(/\d+(?:\.\d+)?/);
      return match ? Number(match[0]) : null;
    };
    const rows = [...nurses];
    if (mode === "name") return rows.sort((a, b) => compare(name(a), name(b)));
    if (mode === "experience") return rows.sort((a, b) => {
      const x = years(a), y = years(b);
      if (x === null && y !== null) return 1;
      if (y === null && x !== null) return -1;
      return (y ?? 0) - (x ?? 0) || compare(name(a), name(b));
    });
    return rows;
  }
  if (typeof module !== "undefined" && module.exports) module.exports = { sort };
  else root.CarePlusNurseSort = { sort };
})(globalThis);
