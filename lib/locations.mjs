import { cleanPlace } from "./place-search.mjs";

// The districts OVIRA's care team visits: Delhi plus target districts in Uttar Pradesh, Haryana
// and Uttarakhand (from the Dec 2026 target district sheet).
//
// Local reach without doorway pages: one "Areas we serve" section on the contact page, grouped by
// district with its main towns, an area finder that answers "do you help in my village?" for any
// town, village or PIN code, and the districts in the Organization schema (areaServed).
//
// Google's spam policies treat blocks of place names a page is "trying to rank for" as keyword
// stuffing, and near-identical city pages as doorway pages. So: list districts and their main
// towns only, never village lists, and never claim a clinic, doctor or address in an area. The care team visits couples at
// home; do not mention partner or tie-up clinics anywhere on the site. To add an area, add a district or town here.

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
  "note": "Our care team is based in Greater Noida West and visits couples at home across Noida, Greater Noida, Dadri and Jewar. We sit with you, explain fertility and IVF options through a short presentation, and answer your questions in person."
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
  "note": "Our care team visits couples at home across Ghaziabad, from Indirapuram, Vaishali and Raj Nagar Extension to Loni, Modinagar and Muradnagar, to explain fertility and IVF options in person and help plan the next step."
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
  "note": "Our care team visits couples at home in Hapur, Pilkhuwa and Garhmukteshwar. We explain fertility and IVF options in a short presentation, answer questions from you and your family, and help plan the next step."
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
  "note": "Our care team visits couples at home across Bulandshahr district, including Khurja, Sikandrabad, Siyana and Anupshahr, so you can understand fertility and IVF options in person without travelling to a city."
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
  "note": "Our care team visits couples at home in Meerut, Modipuram, Mawana and Sardhana. We explain how fertility treatment and IVF work, what tests may be needed and what to expect, and answer every question in person."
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
  "note": "Our care team visits couples at home in Baghpat, Baraut and Khekra to explain fertility and IVF options in person, in plain language, with time for your questions."
 },
 {
  "slug": "muzaffarnagar",
  "name": "Muzaffarnagar",
  "state": "Uttar Pradesh",
  "towns": [
   "Muzaffarnagar",
   "Khatauli",
   "Budhana",
   "Jansath"
  ],
  "note": "Our care team visits couples at home in Muzaffarnagar, Khatauli, Budhana and Jansath. We explain fertility and IVF options in person through a short presentation and answer questions from you and your family."
 },
 {
  "slug": "saharanpur",
  "name": "Saharanpur",
  "state": "Uttar Pradesh",
  "towns": [
   "Saharanpur",
   "Deoband",
   "Gangoh",
   "Nakur",
   "Behat"
  ],
  "note": "Our care team visits couples at home across Saharanpur district, including Deoband, Gangoh and Nakur, to explain fertility and IVF options in plain language and help plan the next step."
 },
 {
  "slug": "moradabad",
  "name": "Moradabad",
  "state": "Uttar Pradesh",
  "towns": [
   "Moradabad",
   "Thakurdwara",
   "Bilari",
   "Kanth"
  ],
  "note": "Our care team visits couples at home in Moradabad, Thakurdwara, Bilari and Kanth. We explain how fertility treatment and IVF work, what tests may be needed and what to expect, in person."
 },
 {
  "slug": "bareilly",
  "name": "Bareilly",
  "state": "Uttar Pradesh",
  "towns": [
   "Bareilly",
   "Aonla",
   "Baheri",
   "Faridpur",
   "Nawabganj"
  ],
  "note": "Our care team visits couples at home across Bareilly district, from Bareilly city to Aonla, Baheri and Faridpur, to explain fertility and IVF options and answer your questions in person."
 },
 {
  "slug": "aligarh",
  "name": "Aligarh",
  "state": "Uttar Pradesh",
  "towns": [
   "Aligarh",
   "Khair",
   "Atrauli",
   "Iglas",
   "Gabhana"
  ],
  "note": "Our care team visits couples at home in Aligarh, Khair, Atrauli and Iglas. We sit with you, explain fertility and IVF options through a short presentation and help you decide what to do next."
 },
 {
  "slug": "hathras",
  "name": "Hathras",
  "state": "Uttar Pradesh",
  "towns": [
   "Hathras",
   "Sikandra Rao",
   "Sadabad",
   "Sasni"
  ],
  "note": "Our care team visits couples at home in Hathras, Sikandra Rao, Sadabad and Sasni to explain fertility and IVF options in person, close to home."
 },
 {
  "slug": "etah",
  "name": "Etah",
  "state": "Uttar Pradesh",
  "towns": [
   "Etah",
   "Jalesar",
   "Aliganj"
  ],
  "note": "Our care team visits couples at home in Etah, Jalesar and Aliganj. We explain fertility and IVF options in plain language and answer every question in person."
 },
 {
  "slug": "agra",
  "name": "Agra",
  "state": "Uttar Pradesh",
  "towns": [
   "Agra",
   "Fatehabad",
   "Kiraoli",
   "Etmadpur",
   "Kheragarh",
   "Bah"
  ],
  "note": "Our care team visits couples at home across Agra district, including Fatehabad, Kiraoli, Etmadpur and Kheragarh. We explain how fertility treatment and IVF work and help you plan the next step."
 },
 {
  "slug": "shamli",
  "name": "Shamli",
  "state": "Uttar Pradesh",
  "towns": [
   "Shamli",
   "Kairana",
   "Kandhla",
   "Thana Bhawan"
  ],
  "note": "Our care team visits couples at home in Shamli, Kairana, Kandhla and Thana Bhawan. We explain fertility and IVF options in person through a short presentation and answer questions from you and your family."
 },
 {
  "slug": "mathura",
  "name": "Mathura",
  "state": "Uttar Pradesh",
  "towns": [
   "Mathura",
   "Vrindavan",
   "Kosi Kalan",
   "Chhata",
   "Goverdhan"
  ],
  "note": "Our care team visits couples at home across Mathura district, including Vrindavan, Kosi Kalan, Chhata and Goverdhan, to explain fertility and IVF options in plain language and help plan the next step."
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
  "note": "Our care team visits couples at home across all 11 districts of Delhi, from Shahdara and East Delhi to Najafgarh, Narela and Dwarka. We explain fertility and IVF options in a short presentation and help you plan the next step."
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
  "note": "Our care team visits couples at home across Gurugram, Manesar, Sohna and Pataudi. We explain fertility and IVF options in person and answer your questions."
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
  "note": "Our care team visits couples at home in Faridabad, Greater Faridabad and Ballabgarh. We explain fertility and IVF options through a short presentation and help you decide what to do next."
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
  "note": "Our care team visits couples at home in Palwal, Hodal and Hathin, so you can understand fertility and IVF options in person, close to home."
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
  "note": "Our care team visits couples at home in Sonipat, Kundli, Rai, Gohana and Ganaur. We explain fertility and IVF options through a short presentation, answer your questions in person and help plan the next step."
 },
 {
  "slug": "karnal",
  "name": "Karnal",
  "state": "Haryana",
  "towns": [
   "Karnal",
   "Gharaunda",
   "Assandh",
   "Nilokheri",
   "Indri"
  ],
  "note": "Our care team visits couples at home in Karnal, Gharaunda, Assandh, Nilokheri and Indri to explain fertility and IVF options in person and answer your questions."
 },
 {
  "slug": "rewari",
  "name": "Rewari",
  "state": "Haryana",
  "towns": [
   "Rewari",
   "Bawal",
   "Dharuhera",
   "Kosli"
  ],
  "note": "Our care team visits couples at home in Rewari, Bawal, Dharuhera and Kosli. We explain fertility and IVF options through a short presentation and help you plan the next step."
 },
 {
  "slug": "nuh",
  "name": "Nuh",
  "state": "Haryana",
  "towns": [
   "Nuh",
   "Ferozepur Jhirka",
   "Taoru",
   "Punhana"
  ],
  "note": "Our care team visits couples at home in Nuh, Ferozepur Jhirka, Taoru and Punhana to explain fertility and IVF options in person, close to home."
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
  "note": "Our care team visits couples at home in Panipat, Samalkha and Israna to explain fertility and IVF options in person, with time for your questions."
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
  "note": "Our care team visits couples at home in Rohtak, Sampla, Meham and Kalanaur. We explain how fertility treatment and IVF work and help you plan the next step, in person."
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
  "note": "Our care team visits couples at home in Bahadurgarh, Jhajjar and Beri to explain fertility and IVF options in person and answer your questions."
 },
 {
  "slug": "dehradun",
  "name": "Dehradun",
  "state": "Uttarakhand",
  "towns": [
   "Dehradun",
   "Rishikesh",
   "Doiwala",
   "Vikasnagar",
   "Mussoorie"
  ],
  "note": "Our care team visits couples at home across Dehradun district, including Rishikesh, Doiwala and Vikasnagar, to explain fertility and IVF options in person, in plain language."
 },
 {
  "slug": "haridwar",
  "name": "Haridwar",
  "state": "Uttarakhand",
  "towns": [
   "Haridwar",
   "Roorkee",
   "Laksar",
   "Bhagwanpur"
  ],
  "note": "Our care team visits couples at home in Haridwar, Roorkee, Laksar and Bhagwanpur. We explain how fertility treatment and IVF work and answer questions from you and your family, in person."
 }
];

export const states = ["Uttar Pradesh", "Delhi", "Haryana", "Uttarakhand"];

// The places named in the footer, each linking to its district on the contact page.
export const footerPlaces = [
 ["Greater Noida West", "gautam-buddha-nagar"], ["Noida", "gautam-buddha-nagar"], ["Ghaziabad", "ghaziabad"],
 ["Delhi", "delhi"], ["Gurugram", "gurugram"], ["Faridabad", "faridabad"], ["Meerut", "meerut"],
 ["Agra", "agra"], ["Aligarh", "aligarh"], ["Bareilly", "bareilly"], ["Moradabad", "moradabad"],
 ["Saharanpur", "saharanpur"], ["Karnal", "karnal"], ["Dehradun", "dehradun"], ["Haridwar", "haridwar"],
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
export const pinPrefixes = ["110", "121", "122", "123", "124", "131", "132", "201", "202", "203", "204", "207", "243", "244", "245",
 "247", "248", "249", "250", "251", "281", "282", "283"];

// The finder's data, kept small for the browser: one [searchKey, place, district, state] row per
// place, keys cleaned in advance, plus the district names for the "which district?" buttons.
export const finderData = {
 places: districts.flatMap(district => [districtName(district), ...district.towns]
  .map(place => [cleanPlace(place), place, districtName(district), district.state])),
 districts: districts.map(district => [districtName(district), district.state]),
 pins: pinPrefixes,
};
