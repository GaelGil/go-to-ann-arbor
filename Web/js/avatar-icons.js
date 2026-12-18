// Illustrations of individual cuts and contours. No stored combinations of traits.
const faces = {
  oval: 'M10 21Q9 6 24 6Q39 6 38 21C38 32 31 42 24 42S10 32 10 21Z',
  round: 'M8 23Q8 8 24 8Q40 8 40 23C40 34 33 40 24 40S8 34 8 23Z',
  square: 'M9 20Q9 7 24 7Q39 7 39 20L38 34Q37 40 24 40T10 34Z',
  heart: 'M8 18Q8 6 24 6Q40 6 40 18Q40 29 27 41Q24 43 21 41Q8 29 8 18Z',
  long: 'M12 18Q12 4 24 4Q36 4 36 18L35 32Q33 44 24 44Q15 44 13 32Z',
  angular: 'M12 12Q24 2 36 12L40 24L34 35L26 41H22L14 35L8 24Z'
};
const cuts = {
  none: '',
  buzz: 'M11 22C8 2 40 2 37 22L34 17Q24 13 14 17Z',
  fade: 'M11 22Q10 18 10 13Q9 6 15 6L30 5Q38 5 38 12L37 22L33 16L15 16Z',
  short: 'M11 24Q6 11 12 9L11 7L19 7L21 4L25 6L32 5L31 7Q42 9 37 24L33 16Q26 17 20 15L15 16Z',
  part: 'M11 24Q5 13 10 8Q14 3 27 5L31 7Q42 7 37 24L34 17L30 12Q25 19 14 18Z',
  sweep: 'M11 23Q4 6 16 7Q28 2 39 7L36 8Q43 10 37 24L34 18Q26 20 16 12Z',
  pixie: 'M11 25Q7 21 8 16T13 8L12 5L19 6C26 0 40 7 40 16L37 24L34 15Q31 16 29 13Q26 21 18 21L21 17Q18 19 13 19Z',
  ringlets: 'M6 45Q0 42 5 36Q2 32 5 27Q1 23 5 18Q2 12 9 10Q10 3 17 5Q24 0 29 5Q38 2 40 12Q46 13 42 21Q46 24 43 28Q47 33 43 36Q48 42 41 45L34 43Q38 40 34 36Q38 32 34 29Q37 25 34 21L30 16L26 18L22 14L18 17L14 20Q11 25 14 29Q10 33 14 37Q11 40 14 44Z',
  receding: 'M11 25Q6 13 16 9L16 15Q23 9 32 15L32 9Q42 13 37 25L35 19Q34 14 29 15L19 15Q14 14 13 20Z',
  coils: 'M11 26Q5 26 6 21Q0 17 5 13Q3 7 10 7Q12 1 19 4Q23 0 28 4Q35 1 37 7Q44 6 43 13Q48 16 43 21Q43 26 37 26L34 20L30 18L27 19L22 16L19 18L15 17Z',
  curly: 'M11 25Q5 21 8 17Q3 12 10 10Q10 4 17 6Q22 0 26 5Q33 2 35 8Q42 7 40 14Q44 19 37 25L34 17Q29 21 27 16Q21 22 19 17Q14 20 13 17Z',
  straight: 'M6 44Q9 38 8 20Q7 5 24 5Q41 5 40 20Q39 38 42 44L36 43L34 24Q33 19 24 13Q14 19 14 24L12 43Z',
  fringe: 'M7 43L8 18Q8 5 24 5Q40 5 40 18L41 43L36 40L34 21H25L23 16L22 21L14 21L12 40Z',
  bob: 'M5 35Q8 32 8 19Q8 6 24 5Q40 5 40 20Q40 33 43 35L35 38L34 21L28 13Q24 19 14 21L13 38Z',
  wavy: 'M7 44C1 39 10 35 6 28C4 23 9 22 8 17Q8 5 24 5Q40 5 40 17C39 22 44 23 42 28C38 35 47 39 41 44L35 42Q39 39 35 33Q32 29 35 24Q36 21 24 12Q12 20 13 24Q16 29 13 33Q9 39 13 42Z',
  ponytail: 'M11 25Q5 4 23 6Q38 2 38 14Q35 4 43 10Q47 12 44 26Q43 32 46 35Q38 34 39 23L38 15L36 24Q34 16 23 14Q14 15 11 25Z',
  puffs: 'M10 25Q7 20 10 16C2 20 -3 8 5 5Q11 1 15 8Q24 3 33 8C37 0 49 4 47 11Q45 18 38 16Q41 20 38 25L34 19Q31 16 24 14Q16 16 14 19Z',
  bun: 'M11 25Q5 11 18 8C13 -1 35 -1 30 8Q43 11 37 25L34 17Q27 17 23 13Q20 17 14 17Z'
};

const eyes = {
  round: 'M9 13C15 -1 34 -1 39 13C32 24 17 24 9 13Z',
  almond: 'M7 14Q22 -2 41 12Q23 26 7 14Z',
  hooded: 'M7 14Q20 4 41 13Q23 24 7 14ZM10 9Q22 0 38 9',
  upturned: 'M8 17Q18 4 40 7Q23 23 8 17Z'
};
const brows = {
  soft: 'M6 15Q8 9 18 9Q31 8 42 15Q27 10 9 16Z',
  arched: 'M5 16Q18 9 29 5Q35 4 43 16Q34 9 30 9L6 19Z',
  thick: 'M6 9L26 6Q35 6 43 16Q33 12 29 13L6 17Z',
  straight: 'M6 10L30 9L43 15L29 13L6 15Z'
};

export function illustration(field, id) {
  const face = field === 'face', hair = field === 'hairStyle';
  if (face || hair) {
    const contour = face ? faces[id] : faces.oval;
    return `<svg aria-hidden="true" viewBox="0 0 48 48" class="av-sketch" fill="none" stroke-linecap="round" stroke-linejoin="round">
      <path d="${contour}" fill="currentColor" fill-opacity=".12" stroke="currentColor" stroke-width="1.6"/>
      <path stroke="currentColor" stroke-width="2" d="M18 23v1m12-1v1"/>
      <path stroke="currentColor" stroke-width="1.45" d="M20.5 32q3.5 1.8 7 0"/>
      ${hair ? `<path fill="currentColor" stroke="currentColor" d="${cuts[id]}"/>` : ''}
    </svg>`;
  }
  if (field === 'eyes' || field === 'brows') {
    return `<svg aria-hidden="true" viewBox="0 0 48 24" class="av-sketch" fill="currentColor">
      ${field === 'eyes' ? `<path fill="none" d="${eyes[id]}" stroke="currentColor" stroke-linejoin="round" stroke-width="1.8"/><circle cx="24" cy="12" r="4.6"/>`
    : `<path d="${brows[id]}"/>`}
    </svg>`;
  }
  return '';
}
