// Metres in the vehicle's sprung frame (+Z forwards, +X driver's left).
// The work trucks have solid shells. Use the passenger window opening,
// with the chin above the lower edge and the forepaws just outside it.
const dump = { label:'Ride in dump truck', width:1.17, sill:2.58, z:2.12 };
const tow = { label:'Ride in tow truck', width:1.22, sill:2.08, z:3.09 };
export const DOG_CABS = {
  bus:        { label:'Drive the bus' },
  train:      { label:'Ride in train cab' },
  buggy:      { label:'Ride in buggy' },
  tug:        { label:'Ride in baggage tug' },
  dumptruck:  dump,
  snowplow:   { ...dump, label:'Ride in snowplow' },
  wrecker:    tow,
  rollback:   { ...tow, label:'Ride in flatbed' },
  semi:       { label:'Ride in semi', width:1.24, sill:2.37, z:.58 },
  excavator:  { label:'Ride in excavator', width:1.24, sill:2.04, z:.53 },
  fueltruck:  { label:'Ride in fuel truck', width:1.225, sill:1.84, z:3.5 },
  stairtruck: { label:'Ride in airstairs', width:1.18, sill:1.725, z:4.55 }
};

export function dogCab(car) {
  return car.train ? DOG_CABS.train : DOG_CABS[car.special || car.machine || car.rig];
}

// Keep the neck in the same place relative to the sill across breeds.
// Used by both the moving panes on cars and fixed windows on work cabs.
export function fitWindow(ride,breed) {
  ride.inset = .331 + .292*(breed.long-1);
  ride.paws[0].set(-ride.width-.064,ride.sill+.002,ride.at+.147*ride.size);
  ride.paws[1].set(-ride.width-.064,ride.sill+.002,ride.at-.147*ride.size);
}
