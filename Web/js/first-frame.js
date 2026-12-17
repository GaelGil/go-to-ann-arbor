// js/first-frame.js
// What can wait until the city is on screen: a file the first view doesn't need is asked for once the first frame is
// drawn (main.js calls firstFrameDrawn), so on a slow connection it doesn't hold up the start. Kept through a change
// (it's resolved once per page).
let drawn;
export const firstFrame = new Promise((resolve) => { drawn = resolve; });
export const firstFrameDrawn = () => drawn();
// (a little after it, so the first frames' own work goes first)
export const afterFirstFrame = (ms = 1500) => firstFrame.then(() => new Promise((resolve) => setTimeout(resolve, ms)));
