// Enamel wayfinding, ticket windows and a little series of travel
// prints drawn for this station. Only one atlas, across all the bays.
import { lettering, print } from './metalwork.js';

const cream = '#fff3d6', white = '#f5fcff', blue = '#11335b', gold = '#ffbb40', red = '#db4b39';
const fill = (c, col, x, y, w, h) => { c.fillStyle = col; c.fillRect(x, y, w, h); };
function disc(c, col, x, y, r) {
  c.fillStyle = col;
  c.beginPath(); c.arc(x, y, r, 0, 2 * Math.PI); c.fill();
}
function shape(c, col, ...p) {
  c.beginPath();
  for (let i = 0; i < p.length; i += 2) c.lineTo(p[i], p[i + 1]);
  c.closePath(); c.fillStyle = col; c.fill();
}
function poster(a, i, city, slogan) {
  return a.tile(240, 328, (c, w, h) => {
    fill(c, cream, 0, 0, w, h);
    const sky = ['#ef9a58', '#37778a', '#80bfbd', '#e8b969'][i];
    const shadow = ['#23395b', '#273854', '#254846', '#422f45'][i];
    const water = ['#b25442', '#83bdc4', '#54a699', '#bf4a2c'][i];
    fill(c, sky, 10, 10, 212, 241);
    disc(c, i === 1 ? gold : cream, [164, 97, 162, 80][i], [70, 122, 72, 114][i], 43);
    if (i === 0 || i === 1) {
      for (let k = 0; k < 16; k++) {
        const x = k * 13 + 10, y = 176 - (k * 29) % 56;
        fill(c, shadow, x, y, 16, 203 - y);
        for (let v = y + 8; v < 196; v += 9) fill(c, (k + v) % 3 === 0 ? gold : sky, x + 4, v, 6, 3);
      }
      if (i === 0) {
        fill(c, shadow, 55, 86, 48, 110);
        fill(c, shadow, 68, 59, 24, 74);
        for (const x of [71, 86]) fill(c, shadow, x, 26, 3, 74);
        for (const x of [59, 98]) fill(c, sky, x, 86, 3, 87);
      } else {
        for (let k = -2; k <= 2; k++) {
          const y = k === 0 ? 58 : 102, x = 149 + k * 18;
          fill(c, shadow, x, y, 18, 192 - y);
          fill(c, sky, x + 2, y + 5, 4, 186 - y);
        }
        for (let k = 0; k < 14; k++) disc(c, cream, 17 + k * 6, 163 - 20 * Math.sin(Math.PI * k / 13), 2);
      }
    } else {
      shape(c, shadow, 10, 91, 65, 117, 122, 158, 222, 111, 222, 211, 10, 211);
      for (let k = 0; k < 13; k++) {
        const x = 23 + k * 15, y = 107 - Math.abs(k - 6) * 7 - (k * 13) % 43;
        if (i === 2) shape(c, shadow, x, y, x + 13, 170, x - 13, 170);
        else {
          disc(c, k % 2 === 0 ? '#aa3931' : '#dd631f', x, y + 32, 17);
          fill(c, shadow, x, y + 34, 3, 110);
        }
      }
      if (i === 3) {
        fill(c, shadow, 123, 53, 29, 131);
        shape(c, shadow, 119, 55, 137, 31, 156, 55);
        for (let k = 0; k < 3; k++) fill(c, gold, 127 + 8 * k, 59, 4, 21);
      }
    }
    fill(c, water, 10, 198, 212, 53);
    for (let k = 0; k < 23; k++) fill(c, k % 3 === 0 ? cream : shadow, 13 + (k * 61) % 160, 201 + (k * 17) % 47, 11 + k % 5 * 8, 2);
    print(c, city, w / 2, 277, 189, 29, shadow, 'bold 76px Georgia');
    print(c, slogan, w / 2, 304, 172, 9, shadow);
  });
}
export function stationArt() {
  const a = lettering('Ann Arbor · Station graphics', 1024, 1024);
  const name = a.tile(768, 176, (c, w, h) => {
    fill(c, blue, 0, 0, w, h);
    fill(c, red, 0, 0, w, 9);
    for (let i = 0; i < 3; i++) {
      const x = 26 + 6 * i, y = 46 + 26 * i;
      shape(c, i ? white : '#6fc1dd', x, y, x + 128 - i * 11, y - 7, x + 61, y + 15, x + 24, y + 15);
    }
    print(c, 'Ann Arbor', 450, 74, 518, 76, white);
    print(c, 'M I C H I G A N', 333, 138, 268, 18, '#acdef0');
    fill(c, '#9ad0e2', 503, 138, 206, 2);
  });
  const track = a.tile(256, 176, (c, w, h) => {
    fill(c, blue, 0, 0, w, h);
    print(c, 'Track', 81, 89, 111, 35, white);
    print(c, '1', 186, 84, 53, 105, gold);
  });
  function plate(w, text, mark) {
    return a.tile(w, 112, (c, W, h) => {
      fill(c, blue, 0, 0, W, h);
      if (mark) {
        fill(c, gold, 0, 0, 92, h);
        if (mark === 'up') shape(c, blue, 13, 50, 46, 17, 80, 50, 69, 61, 54, 46, 54, 87, 39, 87, 39, 46, 24, 61);
        else print(c, mark, 46, 53, 46, 53, blue);
      }
      const left = mark ? 109 : 24;
      print(c, text, (left + W - 24) / 2, 55, W - left - 24, 42, white);
    });
  }
  const tickets = plate(384, 'Tickets', 'i'), exit = plate(320, 'Exit', 'up'), trains = plate(320, 'Trains', 'up');
  const prints = [
    poster(a, 0, 'CHICAGO', 'T H E   W I N D Y   C I T Y'),
    poster(a, 1, 'DETROIT', 'M O T O R   C I T Y'),
    poster(a, 2, 'LAKE MICHIGAN', 'S U M M E R   B Y   R A I L'),
    poster(a, 3, 'ANN ARBOR', 'T H E   T R E E   T O W N')
  ];
  const route = a.tile(1024, 248, (c, w, h) => {
    fill(c, cream, 0, 0, w, h);
    fill(c, blue, 0, 0, w, 64);
    print(c, 'WOLVERINE', 142, 32, 230, 25, white);
    print(c, 'CHICAGO    /    DETROIT    /    PONTIAC', 773, 35, 428, 17, white);
    const list = ['Chicago', 'Hammond-Whiting', 'New Buffalo', 'Niles', 'Dowagiac', 'Kalamazoo', 'Battle Creek', 'Albion', 'Jackson', 'Ann Arbor', 'Dearborn', 'Detroit', 'Royal Oak', 'Troy', 'Pontiac'];
    fill(c, red, 46, 146, w - 92, 9);
    for (let i = 0; i < list.length; i++) {
      const x = 46 + i * (w - 92) / (list.length - 1), line = i % 2 ? 111 : 197;
      if (i === 9) disc(c, gold, x, 150, 22);
      disc(c, blue, x, 150, 12); disc(c, cream, x, 150, 6);
      print(c, list[i], x, line, Math.min(112, list[i].length * 10.6), 15, i === 9 ? red : blue);
    }
  });
  const cafe = plate(256, 'COFFEE'), wc = plate(352, 'Restrooms');
  const warning = a.tile(416, 112, (c, w, h) => {
    fill(c, '#ffce43', 0, 0, w, h);
    print(c, 'STAY BEHIND', w / 2, 31, w - 80, 28, '#22232a');
    print(c, 'YELLOW LINE', w / 2, 74, w - 42, 30, '#22232a');
  });
  return { map: a.map, name, track, tickets, exit, trains, prints, route, cafe, wc, warning };
}
