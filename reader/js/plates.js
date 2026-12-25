// What stands on the front of a book that has no cover of its own: one of Oh Mynaa's risograph creatures and flowers
// (static/illustrations), printed on a cream plate under a scalloped arch. Which one: by the book's id, or as chosen.

import { hash01 } from './anim.js';

export const PLATES = ["african-daisy","alpine-ibex","arctic-fox","asian-elephant","atlas-moth","belted-kingfisher","blackeyed-susan","bougainvillea","burrowing-owl","california-poppy","carnation","chrysanthemum","clouded-leopard","common-buckeye-butterfly","common-kingfisher","crested-porcupine","daylily","european-beeeater","european-goldfinch","european-rabbit","glossy-ibis","great-hornbill","great-horned-owl","hollyhock","house-sparrow","hyacinth","iceland-poppy","indian-rhinoceros","leopard","lilac","mandarin-duck","marsh-marigold","monarch-butterfly","moth-orchid","painted-bunting","painted-lady-butterfly","pangolin","passionflower","purple-coneflower","red-admiral-butterfly","red-panda","red-squirrel","rhododendron","rubythroated-hummingbird","sarus-crane","scarlet-macaw","sloth-bear","swallowtail-caterpillar","sweet-violet","tawny-owl","tiger-beetle","tiger-lily","wood-duck"];
export const plateOf = (meta, look) => (PLATES.includes(look.plate) ? look.plate : PLATES[Math.floor(hash01(meta.id, 11) * PLATES.length) % PLATES.length]);
export const plateUrl = (name) => new URL(`../assets/plates/${name}.webp`, import.meta.url).href;
// (what the picture shows, where its file is called something else)
const SHOWS = { 'alpine-ibex': 'Stag', 'swallowtail-caterpillar': 'Yellow butterfly', 'european-beeeater': 'Bee-eater', 'blackeyed-susan': 'Rudbeckia', 'rubythroated-hummingbird': 'Hummingbird', 'sweet-violet': 'Pansy' };
export const plateName = (name) => SHOWS[name] || name.charAt(0).toUpperCase() + name.slice(1).replace(/-/g, ' ');

const kept = new Map();
/** The picture, or null: the cover then gets a plain ornament. */
export function loadPlate(meta, look) {
  const name = plateOf(meta, look);
  if (!kept.has(name)) {
    const im = new Image();
    im.src = plateUrl(name);
    kept.set(name, im.decode().then(() => im).catch(() => (kept.delete(name), null)));
    if (kept.size > 24) kept.delete(kept.keys().next().value);
  }
  return kept.get(name);
}

/** The arch, w × h with its middle at the top of its straight sides' foot: five scallops, as over a jharokha. */
function arch(x, w, h) {
  const l = -w / 2;
  const s = Math.min(w * 0.5, h * 0.42); // how high the arch itself is
  const top = -h / 2;
  const spring = top + s;
  x.beginPath();
  x.moveTo(l, h / 2);
  x.lineTo(l, spring);
  const knots = [[l, spring], [l * 0.86, top + s * 0.5], [l * 0.5, top + s * 0.17], [0, top], [-l * 0.5, top + s * 0.17], [-l * 0.86, top + s * 0.5], [-l, spring]];
  for (let i = 1; i < knots.length; i++) {
    const [ax, ay] = knots[i - 1];
    const [bx, by] = knots[i];
    // each scallop bulges outward, away from the middle of the window
    const mx = (ax + bx) / 2;
    const my = (ay + by) / 2;
    const d = Math.hypot(mx, my - spring) || 1;
    const out = Math.hypot(bx - ax, by - ay) * 0.42;
    x.quadraticCurveTo(mx + (mx / d) * out, my + ((my - spring) / d) * out, bx, by);
  }
  x.lineTo(-l, h / 2);
  x.closePath();
}

/**
 * The plate in a space of w × h cm, with its middle at the origin of `x` (the die's coats, for the gold line round it).
 * → the picture itself, as large as x's canvas, for `stamped` to lay over the cloth.
 */
export function drawPlate(x, im, w, h, k) {
  const c = document.createElement('canvas');
  c.width = x.canvas.width;
  c.height = x.canvas.height;
  const p = c.getContext('2d', { willReadFrequently: true });
  p.setTransform(x.getTransform());
  arch(p, w, h);
  // the paper runs on as the picture's own does
  const one = document.createElement('canvas');
  one.width = one.height = 1;
  const o = one.getContext('2d', { willReadFrequently: true });
  o.drawImage(im, 4, 4, 8, 8, 0, 0, 1, 1);
  const [r, g, b] = o.getImageData(0, 0, 1, 1).data;
  p.fillStyle = `rgb(${r},${g},${b})`;
  p.fill();
  p.save();
  p.clip();
  p.imageSmoothingQuality = 'high';
  const s = w * 0.98;
  // (its edges fade into that paper, which is never quite one colour)
  const soft = document.createElement('canvas');
  soft.width = soft.height = 480;
  const f = soft.getContext('2d');
  f.drawImage(im, 0, 0, 480, 480);
  f.globalCompositeOperation = 'destination-in';
  for (const [x1, y1] of [[480, 0], [0, 480]]) {
    const g = f.createLinearGradient(0, 0, x1, y1);
    for (const [at, a] of [[0, 0], [0.16, 1], [0.84, 1], [1, 0]]) g.addColorStop(at, `rgb(0 0 0 / ${a})`);
    f.fillStyle = g;
    f.fillRect(0, 0, 480, 480);
  }
  p.drawImage(soft, -s / 2, Math.min(h / 2 - s, -s / 2 + h * 0.08), s, s);
  p.restore();
  // a gold line on its edge, a finer one outside it
  x.lineWidth = 0.09 * k;
  arch(x, w, h);
  x.stroke();
  x.lineWidth = 0.035 * k;
  arch(x, w + 0.42 * k, h + 0.42 * k);
  x.stroke();
  return p.getImageData(0, 0, c.width, c.height).data;
}
