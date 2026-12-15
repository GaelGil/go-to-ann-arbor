// js/ground-lifts.js
// How high the city's ground layers stand over the ground itself. On the city's mesh of triangles (terrain.js) every
// layer is cut along the same triangles, so they can stand their real heights apart: the asphalt on the ground, its
// paint a few millimetres over it, the curb and the sidewalk 15 cm up and the lawns just over the sidewalk's edge.

// How far toward the camera the layers on a road are pulled (drawOver, terrain.js), in order: brick or concrete paving
// over the asphalt, a pothole's patch over both, the paint over all three, the tyres' skid marks over that, and the
// soft shadows under cars and along walls over everything, darkening what they lie on
export const ROAD_LAYER_PULL = { paving: 0.01, patch: 0.015, paint: 0.02, marks: 0.025, shade: 0.03 };

export const LIFT = { paint: 0.005, curb: 0.15, slab: 0.16, lawn: 0.18, paving: 0.188, bank: 0.165, over: 0.02 };

// Ground paths in the order used by GEO.trails (concrete, earth,
// asphalt). A mapped concrete centreline fills gaps in the survey.
// Keep its depth above grass yet below a surveyed walk or plaza.
export const TRAIL_RISE = [0.004, 0.030, 0.038];
export const TRAIL_PULL = [0.014, 0.023, 0.029];
