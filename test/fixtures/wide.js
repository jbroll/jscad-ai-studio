const jf = require("@jbroll/jscad-fluent");

const main = (p) => {
  p.width = { type: "slider", default: 10, min: 5, max: 40, step: 1, label: "Width" };
  return jf.cuboid({ size: [p.width, 10, 10] });
};

module.exports = { main };
