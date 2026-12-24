/* Everything the player can ride. `kind` names the module that builds and drives it (road.js, air.js, boat.js, train.js). */
export const FLEET = [
  { id: 'bicycle', name: 'Bicycle', kind: 'road' },
  { id: 'scooter', name: 'Scooter', kind: 'road' },
  { id: 'moto', name: 'Motorcycle', kind: 'road' },
  { id: 'auto', name: 'Auto rickshaw', kind: 'road' },
  { id: 'taxi', name: 'Kaali-peeli taxi', kind: 'road' },
  { id: 'cab', name: 'Cab', kind: 'road' },
  { id: 'hatch', name: 'Hatchback', kind: 'road' },
  { id: 'sedan', name: 'Sedan', kind: 'road' },
  { id: 'suv', name: 'SUV', kind: 'road' },
  { id: 'tempo', name: 'Tempo', kind: 'road' },
  { id: 'truck', name: 'Truck', kind: 'road' },
  { id: 'tanker', name: 'Water tanker', kind: 'road' },
  { id: 'best', name: 'BEST bus', kind: 'road' },
  { id: 'bestdd', name: 'BEST double-decker', kind: 'road' },
  { id: 'cart', name: 'Handcart', kind: 'road' },
  { id: 'heli', name: 'Helicopter', kind: 'air' },
  { id: 'plane', name: 'Propeller plane', kind: 'air' },
  { id: 'speedboat', name: 'Motorboat', kind: 'boat' },
  { id: 'trawler', name: 'Fishing trawler', kind: 'boat' },
  { id: 'ferry', name: 'Ferry', kind: 'boat' },
  { id: 'local', name: 'Local train', kind: 'train' },
  { id: 'aclocal', name: 'AC local', kind: 'train' },
  { id: 'metro', name: 'Metro', kind: 'train' },
];
export const byId = Object.fromEntries(FLEET.map((f) => [f.id, f]));
// what a parked vehicle of the traffic layer (TYPES[].name in life.models.js) becomes when the player borrows it
export const FROM_TRAFFIC = { taxi: 'taxi', cab: 'cab', hatch: 'hatch', sedan: 'sedan', suv: 'suv', auto: 'auto', moto: 'moto', scooter: 'scooter', tempo: 'tempo', truck: 'truck', tanker: 'tanker', best: 'best', best2: 'best', cart: 'cart' };
