// SDAS safety information shown on the "Stay Safe" screen and the DANGER alert.

// Sri Lanka national emergency numbers
export const EMERGENCY_NUMBERS = [
  { number: '117', name: 'Disaster Management Centre (DMC)', note: '24-hour disaster hotline', icon: '🏛️' },
  { number: '119', name: 'Police emergency', note: 'Police', icon: '👮' },
  { number: '1990', name: 'Suwa Seriya ambulance', note: 'Free ambulance', icon: '🚑' },
  { number: '110', name: 'Fire & rescue', note: 'Fire brigade', icon: '🚒' }
];

// ---------------------------------------------------------------------------------------------
// SAFE PLACES (evacuation centres / high ground) near Tabbowa Dam.
// TODO (team): add the real places given by the Grama Niladhari / DMC Puttalam office.
// Each entry: { name, note, latitude, longitude }. Until this list is filled the app shows
// "Safe places not added yet" and a button that searches the map instead (no made-up places).
// Example:
//   { name: 'Example Maha Vidyalaya (school hall)', note: 'Main evacuation centre', latitude: 8.05, longitude: 79.86 },
// ---------------------------------------------------------------------------------------------
export const SAFE_PLACES = [];

// What to do at each stage (short, plain language)
export const STAGE_STEPS = {
  NORMAL: [
    'No danger now. Keep notifications on.',
    'Know where your nearest high ground or safe place is.',
    'Keep a small emergency bag ready (list below).'
  ],
  PRE_WARNING: [
    'The reservoir is high (60%+). The gate is still closed.',
    'Get your emergency bag ready and charge your phone.',
    'Keep livestock and boats away from the river.'
  ],
  CLEAR_AREA: [
    'The gate is opening 20%. Water will rise downstream.',
    'Leave the river banks and the spillway area now.',
    'Move livestock and vehicles to higher ground.'
  ],
  DANGER: [
    'The gate is opening to 50%. Move to higher ground NOW.',
    'Take your emergency bag, documents and medicines.',
    'Never walk or drive through moving water.',
    'Help children, elderly and disabled neighbours.'
  ],
  SENSOR_FAULT: [
    'The dam sensor is not giving a reading right now.',
    'Follow announcements from the DMC (117) and local officials.'
  ]
};

export const GO_BAG = [
  'Drinking water and dry food for 2 days',
  'Medicines and a first-aid kit',
  'ID cards and important papers in a plastic bag',
  'Torch, phone charger or power bank',
  'Some cash',
  'Clothes and a raincoat'
];

export const BEFORE_LEAVING = [
  'Switch off electricity at the main switch.',
  'Close the gas cylinder.',
  'Lock your house and tell a neighbour where you are going.'
];
