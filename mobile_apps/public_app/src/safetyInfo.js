// Safety facts that are the same in every language. The text itself is in i18n.js
// (steps, phone, bag, leaving).

// Sri Lanka national emergency numbers
export const EMERGENCY_NUMBERS = [
  { number: '117', icon: '🏛️' },
  { number: '119', icon: '👮' },
  { number: '1990', icon: '🚑' },
  { number: '110', icon: '🚒' }
];

// ---------------------------------------------------------------------------------------------
// SAFE PLACES (evacuation centres / high ground) near Tabbowa Dam.
// TODO (team): add the real places given by the Grama Niladhari / DMC Puttalam office.
// Each entry: { name, note, latitude, longitude }. Until this list is filled the app says so and
// offers a map search instead (no made-up places).
// Example:
//   { name: 'Example Maha Vidyalaya (school hall)', note: 'Main evacuation centre', latitude: 8.05, longitude: 79.86 },
// ---------------------------------------------------------------------------------------------
export const SAFE_PLACES = [];
