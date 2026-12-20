import { cleanPlace } from "./place-search.mjs";

// The districts OVIRA takes enquiries from: Delhi NCR plus nearby Haryana and western Uttar Pradesh.
//
// Local reach without doorway pages: one "Areas we serve" section on the contact page, grouped by
// district with its main towns, an area finder that answers "do you help in my village?" for any
// town, village or PIN code, and the districts in the Organization schema (areaServed).
//
// Google's spam policies treat blocks of place names a page is "trying to rank for" as keyword
// stuffing, and near-identical city pages as doorway pages. So: list districts and their main
// towns only, never village lists, and never claim a clinic, doctor or address in an area. Travel
// times are approximate and the page says so. To add an area, add a district or town here.

export const districts = [
 {
  "slug": "gautam-buddha-nagar",
  "name": "Gautam Buddha Nagar",
  "state": "Uttar Pradesh",
  "towns": [
   "Greater Noida West (Noida Extension)",
   "Noida",
   "Greater Noida",
   "Dadri",
   "Jewar",
   "Dankaur",
   "Bisrakh",
   "Rabupura"
  ],
  "note": "Our office is at Golden-i, Techzone 4, near Ek Murti (Gaur Chowk). Most societies in Greater Noida West are 5 to 20 minutes away by road. There is no metro line in Greater Noida West yet, so most people come by car, cab or auto. From Noida and Greater Noida, allow about 20 to 45 minutes."
 },
 {
  "slug": "ghaziabad",
  "name": "Ghaziabad",
  "state": "Uttar Pradesh",
  "towns": [
   "Ghaziabad",
   "Indirapuram",
   "Vaishali",
   "Raj Nagar Extension",
   "Crossings Republik",
   "Loni",
   "Modinagar",
   "Muradnagar"
  ],
  "note": "Crossings Republik borders Greater Noida West, about 10 to 15 minutes by road. Indirapuram, Vaishali and central Ghaziabad are usually 30 to 50 minutes away; Loni, Modinagar and Muradnagar are further."
 },
 {
  "slug": "hapur",
  "name": "Hapur",
  "state": "Uttar Pradesh",
  "towns": [
   "Hapur",
   "Pilkhuwa",
   "Garhmukteshwar",
   "Dhaulana"
  ],
  "note": "Hapur and Pilkhuwa are usually about 45 minutes to 1 hour 15 minutes from our office via NH-9. Most couples start with a phone or WhatsApp conversation."
 },
 {
  "slug": "bulandshahr",
  "name": "Bulandshahr",
  "state": "Uttar Pradesh",
  "towns": [
   "Bulandshahr",
   "Khurja",
   "Sikandrabad",
   "Siyana",
   "Jahangirabad",
   "Anupshahr",
   "Shikarpur",
   "Debai"
  ],
  "note": "Sikandrabad is usually about 45 minutes to an hour from our office; Bulandshahr and Khurja are further. Most couples from Bulandshahr district start by phone or WhatsApp, and we help them plan the fewest trips."
 },
 {
  "slug": "meerut",
  "name": "Meerut",
  "state": "Uttar Pradesh",
  "towns": [
   "Meerut",
   "Modipuram",
   "Mawana",
   "Sardhana",
   "Kithore",
   "Hastinapur"
  ],
  "note": "Via the Delhi–Meerut Expressway and NH-9, our Greater Noida West office is usually about 1 hour to 1 hour 30 minutes from Meerut by road. Many Meerut couples start with a phone or WhatsApp conversation with our care team before deciding where to have treatment."
 },
 {
  "slug": "baghpat",
  "name": "Baghpat",
  "state": "Uttar Pradesh",
  "towns": [
   "Baghpat",
   "Baraut",
   "Khekra"
  ],
  "note": "Baghpat district is usually 1 hour 15 minutes to 2 hours from our office by road, so most couples work with our care team by phone and WhatsApp."
 },
 {
  "slug": "delhi",
  "name": "Delhi (all 11 districts)",
  "state": "Delhi",
  "towns": [
   "East Delhi",
   "Shahdara",
   "North East Delhi",
   "North and North West Delhi (including Narela and Bawana)",
   "West Delhi",
   "South West Delhi (including Najafgarh and Dwarka)",
   "South and South East Delhi",
   "New Delhi and Central Delhi"
  ],
  "note": "From East Delhi (Mayur Vihar, Laxmi Nagar, Preet Vihar), our Greater Noida West office is usually 40 to 60 minutes by road via Noida. From South and West Delhi it is further, so most Delhi couples start with a phone or WhatsApp conversation, and we help them consider specialists that are practical for them to reach."
 },
 {
  "slug": "gurugram",
  "name": "Gurugram",
  "state": "Haryana",
  "towns": [
   "Gurugram (Gurgaon)",
   "Manesar",
   "Sohna",
   "Pataudi",
   "Farrukhnagar"
  ],
  "note": "Gurugram is around 1 hour 15 minutes to 2 hours from our Greater Noida West office by road, so we do not expect Gurugram couples to visit. Our support is by phone and WhatsApp, and we help you consider fertility specialists that are practical for you to reach for the frequent visits IVF needs."
 },
 {
  "slug": "faridabad",
  "name": "Faridabad",
  "state": "Haryana",
  "towns": [
   "Faridabad",
   "Greater Faridabad",
   "Ballabgarh",
   "Tigaon"
  ],
  "note": "Faridabad is usually 1 hour to 1 hour 30 minutes from our Greater Noida West office by road, depending on route and traffic. Most Faridabad couples work with our team by phone and WhatsApp, and we help them consider fertility specialists that are practical to reach."
 },
 {
  "slug": "palwal",
  "name": "Palwal",
  "state": "Haryana",
  "towns": [
   "Palwal",
   "Hodal",
   "Hathin"
  ],
  "note": "Palwal district is usually 1 hour 30 minutes to 2 hours from our office by road, so most couples work with our care team by phone and WhatsApp."
 },
 {
  "slug": "sonipat",
  "name": "Sonipat",
  "state": "Haryana",
  "towns": [
   "Sonipat",
   "Kundli",
   "Rai",
   "Gohana",
   "Ganaur",
   "Kharkhoda"
  ],
  "note": "Sonipat is around 1 hour 30 minutes to 2 hours from our Greater Noida West office by road, so we support Sonipat couples by phone and WhatsApp and help them consider fertility specialists that are practical to reach, including in North Delhi and nearby Haryana."
 },
 {
  "slug": "jhajjar",
  "name": "Jhajjar",
  "state": "Haryana",
  "towns": [
   "Bahadurgarh",
   "Jhajjar",
   "Beri"
  ],
  "note": "Bahadurgarh and Jhajjar are usually around 2 hours from our office by road, so most couples work with our care team by phone and WhatsApp."
 },
 {
  "slug": "rohtak",
  "name": "Rohtak",
  "state": "Haryana",
  "towns": [
   "Rohtak",
   "Sampla",
   "Meham",
   "Kalanaur"
  ],
  "note": "Rohtak is usually more than 2 hours from our office by road, so most couples work with our care team by phone and WhatsApp."
 },
 {
  "slug": "panipat",
  "name": "Panipat",
  "state": "Haryana",
  "towns": [
   "Panipat",
   "Samalkha",
   "Israna"
  ],
  "note": "Panipat is usually more than 2 hours from our office by road, so most couples work with our care team by phone and WhatsApp."
 }
];

export const states = ["Uttar Pradesh", "Delhi", "Haryana"];

// The places named in the footer, each linking to its district on the contact page.
export const footerPlaces = [
 ["Greater Noida West", "gautam-buddha-nagar"], ["Noida", "gautam-buddha-nagar"], ["Ghaziabad", "ghaziabad"],
 ["Delhi", "delhi"], ["Gurugram", "gurugram"], ["Faridabad", "faridabad"], ["Meerut", "meerut"],
 ["Hapur", "hapur"], ["Bulandshahr", "bulandshahr"], ["Sonipat", "sonipat"],
];

const districtName = district => district.name.replace(/ \(.*\)$/, "");

// "Gautam Buddha Nagar, Ghaziabad, ... and Panipat"
const names = districts.map(districtName);
export const areaSentence = names.slice(0, -1).join(", ") + " and " + names.at(-1);

// schema.org areaServed: each district inside its state.
export const areaServedSchema = districts.map(district => ({
 "@type": "AdministrativeArea",
 name: district.state === "Delhi" ? "Delhi" : districtName(district) + " district",
 containedInPlace: { "@type": "State", name: district.state },
}));

// First three digits of the PIN codes in these districts (India Post sorting districts). Used by
// the area finder only to say "yes, that PIN is in our region"; it never names a district from it.
export const pinPrefixes = ["110", "121", "122", "124", "131", "132", "201", "203", "245", "250"];

// The finder's data, kept small for the browser: one [searchKey, place, district, state] row per
// place, keys cleaned in advance, plus the district names for the "which district?" buttons.
export const finderData = {
 places: districts.flatMap(district => [districtName(district), ...district.towns]
  .map(place => [cleanPlace(place), place, districtName(district), district.state])),
 districts: districts.map(district => [districtName(district), district.state]),
 pins: pinPrefixes,
};
