/* The season of the town: every town has its own (cityGen.js picks one from the seed, ?season=
   winter chooses). It colours the grass, the gardens and the trees; in winter there is snow on
   the ground and on the roofs, and what falls from the sky is snow instead of rain. */
class Seasons {
  static ALL = {
    spring: {
      name: "Spring",
      grass: { base: "#74b556", light: "128, 192, 96", dark: "84, 146, 66", blade: ["rgba(40, 90, 34, 0.24)", "rgba(196, 230, 140, 0.24)"] },
      flowers: { count: 90, colors: ["rgba(255, 255, 255, 0.8)", "rgba(255, 226, 90, 0.85)", "rgba(236, 150, 200, 0.75)"] },
      lawn: { lawn: "#7cbb5b", stripe: "#84c263", hedge: "#33652d", hedgeTop: "#5a9a46" },
      leaf: (t) => [70 + t * 50, 140 + t * 30, 52],
      blossom: 0.3,
    },
    summer: {
      name: "Summer",
      grass: { base: "#6fa354", light: "122, 178, 92", dark: "86, 140, 70", blade: ["rgba(40, 84, 34, 0.26)", "rgba(190, 220, 130, 0.22)"] },
      flowers: { count: 40, colors: ["rgba(255, 255, 255, 0.7)", "rgba(255, 226, 90, 0.75)", "rgba(220, 150, 230, 0.6)"] },
      lawn: { lawn: "#78b45a", stripe: "#7fbb61", hedge: "#2f5f2a", hedgeTop: "#4f8a3f" },
      leaf: (t) => [62 + t * 60, 112 + t * 22, 44],
      blossom: 0.12,
    },
    autumn: {
      name: "Autumn",
      grass: { base: "#86a04e", light: "160, 170, 80", dark: "104, 120, 58", blade: ["rgba(80, 84, 30, 0.26)", "rgba(220, 200, 110, 0.22)"] },
      flowers: { count: 160, colors: ["rgba(214, 110, 40, 0.8)", "rgba(230, 170, 50, 0.8)", "rgba(170, 60, 40, 0.7)"] }, // fallen leaves
      lawn: { lawn: "#8cad57", stripe: "#93b35e", hedge: "#4d5a28", hedgeTop: "#7a7a34" },
      leaf: (t) => (t < 0.33 ? [200, 90 + t * 120, 40] : t < 0.66 ? [222, 150 + t * 40, 52] : [160, 66, 44]),
      blossom: 0,
    },
    winter: {
      name: "Winter",
      grass: { base: "#e9eef2", light: "255, 255, 255", dark: "196, 208, 218", blade: ["rgba(150, 160, 150, 0.22)", "rgba(110, 130, 100, 0.16)"] },
      flowers: { count: 0, colors: [] },
      lawn: { lawn: "#eef2f5", stripe: "#e6ebef", hedge: "#3d5a3a", hedgeTop: "#e8eef0" },
      leaf: () => [126, 112, 98], // bare branches
      bare: true,
      blossom: 0,
      snow: true,
    },
  };

  static of(world) {
    const asked = new URLSearchParams(location.search).get("season");
    const name = Seasons.ALL[asked] ? asked : Seasons.ALL[world.season] ? world.season : "summer";
    return { key: name, ...Seasons.ALL[name] };
  }
}
